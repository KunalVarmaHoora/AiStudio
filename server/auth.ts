import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { ServerConfig } from './config.ts';
import type { AppDatabase } from './db.ts';

export type UserRole = 'admin' | 'user';

export interface AuthUser {
  id: number;
  email: string;
  username: string;
  name: string;
  role: UserRole;
  isActive: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  sessionTokenHash?: string;
}

export const SESSION_COOKIE_NAME = 'hoora_session';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(
  db: AppDatabase,
  userId: number,
  ttlHours: number,
): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expires = new Date(now.getTime() + ttlHours * 3_600_000);

  db.prepare(`DELETE FROM sessions WHERE expires_at <= ?`).run(now.toISOString());
  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash, userId, expires.toISOString(), now.toISOString());

  return { token, expiresAt: expires.toISOString() };
}

export function revokeSession(db: AppDatabase, tokenHash: string): void {
  db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
}

export function revokeUserSessions(db: AppDatabase, userId: number): void {
  db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(userId);
}

export function hasAdminAccount(db: AppDatabase): boolean {
  const row = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get() as
    | { id: number }
    | undefined;
  return Boolean(row);
}

export function upsertSingleAdmin(
  db: AppDatabase,
  email: string,
  name: string,
  password: string,
): AuthUser {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new Error('A valid admin email is required.');
  }
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }

  const now = new Date().toISOString();
  const hash = hashPassword(password);
  const existingAdmin = db.prepare(`SELECT id, username FROM users WHERE role = 'admin' LIMIT 1`).get() as
    | { id: number; username: string }
    | undefined;

  if (existingAdmin) {
    db.prepare(`
      UPDATE users
      SET email = ?, name = ?, password_hash = ?, is_active = 1, updated_at = ?
      WHERE id = ?
    `).run(normalizedEmail, name.trim() || 'Admin', hash, now, existingAdmin.id);
    return {
      id: existingAdmin.id,
      email: normalizedEmail,
      username: existingAdmin.username || '',
      name: name.trim() || 'Admin',
      role: 'admin',
      isActive: true,
    };
  }

  const result = db.prepare(`
    INSERT INTO users (email, username, name, role, password_hash, is_active, created_at, updated_at)
    VALUES (?, '', ?, 'admin', ?, 1, ?, ?)
  `).run(normalizedEmail, name.trim() || 'Admin', hash, now, now);

  return {
    id: Number(result.lastInsertRowid),
    email: normalizedEmail,
    username: '',
    name: name.trim() || 'Admin',
    role: 'admin',
    isActive: true,
  };
}

export function upsertNormalUser(
  db: AppDatabase,
  email: string,
  name: string,
  password: string,
  options?: { username?: string; isActive?: boolean; createdBy?: string },
): AuthUser {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedUsername = (options?.username ?? '').trim().toLowerCase();
  const effectiveEmail = normalizedEmail || (normalizedUsername ? `${normalizedUsername}@local.hoora` : '');

  if (!effectiveEmail || (!effectiveEmail.includes('@') && !normalizedUsername)) {
    throw new Error('A valid user email or username is required.');
  }
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }

  const isActive = options?.isActive ?? true;
  const now = new Date().toISOString();
  const hash = hashPassword(password);
  const existing = db
    .prepare(`SELECT id, role FROM users WHERE email = ? LIMIT 1`)
    .get(effectiveEmail) as { id: number; role: UserRole } | undefined;

  if (existing) {
    if (existing.role === 'admin') {
      throw new Error('Cannot downgrade the single Admin account to an Audit User.');
    }
    db.prepare(`
      UPDATE users
      SET name = ?, username = ?, password_hash = ?, is_active = ?, updated_at = ?
      WHERE id = ?
    `).run(
      name.trim() || effectiveEmail.split('@')[0],
      normalizedUsername,
      hash,
      isActive ? 1 : 0,
      now,
      existing.id,
    );
    if (!isActive) revokeUserSessions(db, existing.id);
    return {
      id: existing.id,
      email: effectiveEmail,
      username: normalizedUsername,
      name: name.trim() || effectiveEmail.split('@')[0],
      role: 'user',
      isActive,
    };
  }

  if (normalizedUsername) {
    const dupUsername = db
      .prepare(`SELECT id FROM users WHERE LOWER(username) = ? LIMIT 1`)
      .get(normalizedUsername);
    if (dupUsername) {
      throw new Error('A user with this username already exists.');
    }
  }

  const result = db.prepare(`
    INSERT INTO users (email, username, name, role, password_hash, is_active, created_by, created_at, updated_at)
    VALUES (?, ?, ?, 'user', ?, ?, ?, ?, ?)
  `).run(
    effectiveEmail,
    normalizedUsername,
    name.trim() || effectiveEmail.split('@')[0],
    hash,
    isActive ? 1 : 0,
    options?.createdBy ?? '',
    now,
    now,
  );

  return {
    id: Number(result.lastInsertRowid),
    email: effectiveEmail,
    username: normalizedUsername,
    name: name.trim() || effectiveEmail.split('@')[0],
    role: 'user',
    isActive,
  };
}

export function bootstrapAccountsFromEnv(db: AppDatabase, config: ServerConfig): void {
  if (config.adminEmail && config.adminPassword) {
    if (config.adminPassword.length >= 8) {
      upsertSingleAdmin(db, config.adminEmail, config.adminName, config.adminPassword);
    }
  }

  if (config.normalUsersJson.trim()) {
    try {
      const parsed = JSON.parse(config.normalUsersJson) as Array<{
        email?: string;
        username?: string;
        name?: string;
        password?: string;
      }>;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item.email === 'string' && typeof item.password === 'string') {
            upsertNormalUser(
              db,
              item.email,
              typeof item.name === 'string' ? item.name : item.email.split('@')[0],
              item.password,
              { username: typeof item.username === 'string' ? item.username : '' },
            );
          }
        }
      }
    } catch {
      console.warn('Skipping NORMAL_USERS_JSON provisioning: invalid JSON format.');
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    if (token) return token;
  }

  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    const cookies = cookieHeader.split(';');
    for (const part of cookies) {
      const eqIdx = part.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = part.slice(0, eqIdx).trim();
      if (name === SESSION_COOKIE_NAME) {
        const rawVal = part.slice(eqIdx + 1).trim();
        if (rawVal) return decodeURIComponent(rawVal);
      }
    }
  }

  return null;
}

export function setSessionCookie(
  req: Request,
  res: Response,
  token: string,
  ttlHours: number,
): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const maxAgeSeconds = Math.max(60, Math.floor(ttlHours * 3600));
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function createAuthMiddleware(db: AppDatabase) {
  const requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const tokenHash = hashSessionToken(token);
    const nowIso = new Date().toISOString();
    const row = db.prepare(`
      SELECT u.id, u.email, u.username, u.name, u.role, u.is_active, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?
      LIMIT 1
    `).get(tokenHash, nowIso) as
      | {
          id: number;
          email: string;
          username: string;
          name: string;
          role: UserRole;
          is_active: number;
          expires_at: string;
        }
      | undefined;

    if (!row) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }

    if (!row.is_active) {
      revokeSession(db, tokenHash);
      clearSessionCookie(req, res);
      res.status(403).json({ error: 'Your account has been deactivated. Contact an administrator.' });
      return;
    }

    req.user = {
      id: row.id,
      email: row.email,
      username: row.username || '',
      name: row.name,
      role: row.role,
      isActive: Boolean(row.is_active),
    };
    req.sessionTokenHash = tokenHash;
    next();
  };

  const requireAdmin = (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.user.role !== 'admin') {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    next();
  };

  return { requireAuth, requireAdmin };
}
