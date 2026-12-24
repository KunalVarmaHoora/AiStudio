import { Router } from 'express';
import {
  createAuthMiddleware,
  createSession,
  hasAdminAccount,
  revokeSession,
  upsertSingleAdmin,
  verifyPassword,
  type AuthenticatedRequest,
  type UserRole,
} from '../auth.ts';
import type { ServerConfig } from '../config.ts';
import type { AppDatabase } from '../db.ts';

export function createAuthRouter(db: AppDatabase, config: ServerConfig): Router {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db);

  router.get('/status', (_req, res) => {
    res.json({
      hasAdmin: hasAdminAccount(db),
      envAdminConfigured: Boolean(config.adminEmail && config.adminPassword),
    });
  });

  // One-time bootstrap endpoint locked permanently once an Admin exists or env creds are set
  router.post('/setup-admin', (req, res) => {
    if (config.adminEmail && config.adminPassword) {
      res.status(409).json({ error: 'Admin account is already managed via environment variables.' });
      return;
    }
    if (hasAdminAccount(db)) {
      res.status(409).json({ error: 'Admin account has already been configured.' });
      return;
    }

    const body = (req.body ?? {}) as { email?: string; name?: string; password?: string };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const name = typeof body.name === 'string' ? body.name.trim() : 'Admin';
    const password = typeof body.password === 'string' ? body.password : '';

    try {
      const user = upsertSingleAdmin(db, email, name || 'Admin', password);
      const session = createSession(db, user.id, config.sessionTtlHours);
      res.status(201).json({ user, token: session.token, expiresAt: session.expiresAt });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create admin account.' });
    }
  });

  router.post('/login', (req, res) => {
    const body = (req.body ?? {}) as { email?: string; password?: string };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const userRow = db
      .prepare(`SELECT id, email, name, role, password_hash FROM users WHERE email = ? LIMIT 1`)
      .get(email) as
      | { id: number; email: string; name: string; role: UserRole; password_hash: string }
      | undefined;

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const session = createSession(db, userRow.id, config.sessionTtlHours);
    res.json({
      user: {
        id: userRow.id,
        email: userRow.email,
        name: userRow.name,
        role: userRow.role,
      },
      token: session.token,
      expiresAt: session.expiresAt,
    });
  });

  router.post('/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.sessionTokenHash) {
      revokeSession(db, req.sessionTokenHash);
    }
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  return router;
}
