import { Router } from 'express';
import {
  clearSessionCookie,
  createAuthMiddleware,
  createSession,
  hasAdminAccount,
  revokeSession,
  setSessionCookie,
  upsertSingleAdmin,
  verifyPassword,
  type AuthenticatedRequest,
  type UserRole,
} from '../auth.ts';
import type { ServerConfig } from '../config.ts';
import type { AppDatabase } from '../db.ts';

interface RateBucket {
  count: number;
  resetAt: number;
}

const LOGIN_WINDOW_MS = 15 * 60_000;
const LOGIN_MAX_FAILURES = 15;

export function createAuthRouter(db: AppDatabase, config: ServerConfig): Router {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db);
  const failures = new Map<string, RateBucket>();

  const checkRateLimit = (key: string): { limited: boolean; retryAfterSec: number } => {
    const now = Date.now();
    const bucket = failures.get(key);
    if (!bucket || now > bucket.resetAt) {
      return { limited: false, retryAfterSec: 0 };
    }
    if (bucket.count >= LOGIN_MAX_FAILURES) {
      return { limited: true, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
    }
    return { limited: false, retryAfterSec: 0 };
  };

  const recordFailure = (key: string): void => {
    const now = Date.now();
    const existing = failures.get(key);
    if (!existing || now > existing.resetAt) {
      failures.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    } else {
      existing.count += 1;
    }
  };

  router.get('/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const envAdminConfigured = Boolean(
        (config.adminEmail || config.adminUsername) && config.adminPassword,
      );
      res.json({
        hasAdmin: hasAdminAccount(db),
        envAdminConfigured,
      });
    } catch (err) {
      res.status(503).json({
        error:
          err instanceof Error
            ? `Database unavailable: ${err.message}`
            : 'Authentication database is currently unavailable.',
      });
    }
  });

  // One-time bootstrap endpoint locked permanently once an Admin exists or env creds are set
  router.post('/setup-admin', (req, res) => {
    try {
      const envAdminConfigured = Boolean(
        (config.adminEmail || config.adminUsername) && config.adminPassword,
      );
      if (envAdminConfigured) {
        res.status(409).json({ error: 'Admin account is already managed via environment variables.' });
        return;
      }
      if (hasAdminAccount(db)) {
        res.status(409).json({ error: 'Admin account has already been configured.' });
        return;
      }
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Unable to verify Admin setup state.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      email?: string;
      identifier?: string;
      username?: string;
      name?: string;
      fullName?: string;
      password?: string;
      confirmPassword?: string;
    };

    const rawName =
      typeof body.fullName === 'string'
        ? body.fullName.trim()
        : typeof body.name === 'string'
          ? body.name.trim()
          : '';
    const rawIdentifier =
      typeof body.identifier === 'string'
        ? body.identifier.trim()
        : typeof body.email === 'string'
          ? body.email.trim()
          : typeof body.username === 'string'
            ? body.username.trim()
            : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const confirmPassword =
      typeof body.confirmPassword === 'string' ? body.confirmPassword : undefined;

    if (!rawName) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }
    if (!rawIdentifier) {
      res.status(400).json({ error: 'Email or username is required.' });
      return;
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      res.status(400).json({ error: 'Password and confirmation password do not match.' });
      return;
    }

    try {
      const user = upsertSingleAdmin(
        db,
        rawIdentifier,
        rawName,
        password,
        typeof body.username === 'string' ? body.username : undefined,
      );
      const session = createSession(db, user.id, config.sessionTtlHours);
      setSessionCookie(req, res, session.token, config.sessionTtlHours);
      res.status(201).json({ user, token: session.token, expiresAt: session.expiresAt });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create admin account.' });
    }
  });

  router.post('/login', (req, res) => {
    const body = (req.body ?? {}) as { email?: string; identifier?: string; password?: string };
    const rawIdentifier =
      typeof body.identifier === 'string'
        ? body.identifier
        : typeof body.email === 'string'
          ? body.email
          : '';
    const identifier = rawIdentifier.trim().toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!identifier || !password) {
      res.status(400).json({ error: 'Email or username and password are required.' });
      return;
    }

    const rateKey = `${req.ip || 'local'}:${identifier}`;
    const limitState = checkRateLimit(rateKey);
    if (limitState.limited) {
      res.setHeader('Retry-After', String(limitState.retryAfterSec));
      res.status(429).json({
        error: `Too many failed sign-in attempts. Try again in ${Math.ceil(limitState.retryAfterSec / 60)} minutes.`,
      });
      return;
    }

    const userRow = db
      .prepare(`
        SELECT id, email, username, name, role, password_hash, is_active
        FROM users
        WHERE LOWER(email) = ? OR (username != '' AND LOWER(username) = ?)
        LIMIT 1
      `)
      .get(identifier, identifier) as
      | {
          id: number;
          email: string;
          username: string;
          name: string;
          role: UserRole;
          password_hash: string;
          is_active: number;
        }
      | undefined;

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      recordFailure(rateKey);
      res.status(401).json({ error: 'Invalid credentials. Check your email/username and password.' });
      return;
    }

    if (!userRow.is_active) {
      res.status(403).json({ error: 'Your account has been deactivated. Contact an administrator.' });
      return;
    }

    failures.delete(rateKey);
    const now = new Date().toISOString();
    db.prepare(`UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?`).run(now, now, userRow.id);

    const session = createSession(db, userRow.id, config.sessionTtlHours);
    setSessionCookie(req, res, session.token, config.sessionTtlHours);
    res.json({
      user: {
        id: userRow.id,
        email: userRow.email,
        username: userRow.username || '',
        name: userRow.name,
        role: userRow.role,
        isActive: Boolean(userRow.is_active),
      },
      token: session.token,
      expiresAt: session.expiresAt,
    });
  });

  router.post('/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.sessionTokenHash) {
      revokeSession(db, req.sessionTokenHash);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ user: req.user });
  });

  return router;
}
