import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { ServerConfig } from './config.ts';
import type { AppDatabase } from './db.ts';

export type UserRole = 'admin' | 'user';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  sessionTokenHash?: string;
}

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
  const existingAdmin = db.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).get() as
    | { id: number }
    | undefined;

  if (existingAdmin) {
    db.prepare(`
      UPDATE users
      SET email = ?, name = ?, password_hash = ?, updated_at = ?
      WHERE id = ?
    `).run(normalizedEmail, name.trim() || 'Admin', hash, now, existingAdmin.id);
    return { id: existingAdmin.id, email: normalizedEmail, name: name.trim() || 'Admin', role: 'admin' };
  }

  const result = db.prepare(`
    INSERT INTO users (email, name, role, password_hash, created_at, updated_at)
    VALUES (?, ?, 'admin', ?, ?, ?)
  `).run(normalizedEmail, name.trim() || 'Admin', hash, now, now);

  return {
    id: Number(result.lastInsertRowid),
    email: normalizedEmail,
    name: name.trim() || 'Admin',
    role: 'admin',
  };
}

export function upsertNormalUser(
  db: AppDatabase,
  email: string,
  name: string,
  password: string,
): AuthUser {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new Error('A valid user email is required.');
  }
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }

  const now = new Date().toISOString();
  const hash = hashPassword(password);
  const existing = db.prepare(`SELECT id, role FROM users WHERE email = ? LIMIT 1`).get(normalizedEmail) as
    | { id: number; role: UserRole }
    | undefined;

  if (existing) {
    if (existing.role === 'admin') {
      throw new Error('Cannot downgrade the single Admin account to a normal user.');
    }
    db.prepare(`
      UPDATE users
      SET name = ?, password_hash = ?, updated_at = ?
      WHERE id = ?
    `).run(name.trim() || normalizedEmail.split('@')[0], hash, now, existing.id);
    return {
      id: existing.id,
      email: normalizedEmail,
      name: name.trim() || normalizedEmail.split('@')[0],
      role: 'user',
    };
  }

  const result = db.prepare(`
    INSERT INTO users (email, name, role, password_hash, created_at, updated_at)
    VALUES (?, ?, 'user', ?, ?, ?)
  `).run(normalizedEmail, name.trim() || normalizedEmail.split('@')[0], hash, now, now);

  return {
    id: Number(result.lastInsertRowid),
    email: normalizedEmail,
    name: name.trim() || normalizedEmail.split('@')[0],
    role: 'user',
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
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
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
      SELECT u.id, u.email, u.name, u.role, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?
      LIMIT 1
    `).get(tokenHash, nowIso) as
      | { id: number; email: string; name: string; role: UserRole; expires_at: string }
      | undefined;

    if (!row) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }

    req.user = {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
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
