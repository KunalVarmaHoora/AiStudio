import { Router } from 'express';
import {
  createAuthMiddleware,
  hashPassword,
  revokeUserSessions,
  type AuthenticatedRequest,
  type UserRole,
} from '../auth.ts';
import type { AppDatabase } from '../db.ts';

interface UserRow {
  id: number;
  email: string;
  username: string;
  name: string;
  role: UserRole;
  is_active: number;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

function sanitizeUser(row: UserRow) {
  return {
    id: row.id,
    email: row.email,
    username: row.username || '',
    name: row.name,
    role: row.role,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at,
  };
}

export function createUserRouter(db: AppDatabase): Router {
  const router = Router();
  const { requireAuth, requireAdmin } = createAuthMiddleware(db);

  // Strictly Admin-only across all user management endpoints
  router.use(requireAuth, requireAdmin);

  router.get('/', (_req, res) => {
    const rows = db
      .prepare(`
        SELECT id, email, username, name, role, is_active, created_at, updated_at, last_login_at
        FROM users
        ORDER BY CASE WHEN role = 'admin' THEN 0 ELSE 1 END, created_at DESC
      `)
      .all() as unknown as UserRow[];

    res.json({ users: rows.map(sanitizeUser) });
  });

  router.post('/', (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as {
      name?: string;
      email?: string;
      username?: string;
      password?: string;
      role?: string;
      isActive?: boolean;
    };

    if (body.role && body.role !== 'user') {
      res.status(403).json({ error: 'Only Audit User accounts can be created. Additional Admin accounts are not allowed.' });
      return;
    }

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const rawUsername = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const isActive = body.isActive !== undefined ? Boolean(body.isActive) : true;

    if (!name) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }
    if (!rawEmail && !rawUsername) {
      res.status(400).json({ error: 'Email or username is required.' });
      return;
    }
    if (rawEmail && !rawEmail.includes('@')) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (rawUsername && !/^[a-z0-9._-]{3,40}$/.test(rawUsername)) {
      res.status(400).json({ error: 'Username must be 3–40 characters (letters, numbers, ., _, -).' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Initial password must be at least 8 characters long.' });
      return;
    }

    const effectiveEmail = rawEmail || `${rawUsername}@users.hoora.local`;

    const existingEmail = db
      .prepare(`SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1`)
      .get(effectiveEmail);
    if (existingEmail) {
      res.status(409).json({ error: 'A user with this email already exists.' });
      return;
    }

    if (rawUsername) {
      const existingUsername = db
        .prepare(`SELECT id FROM users WHERE LOWER(username) = ? OR LOWER(email) = ? LIMIT 1`)
        .get(rawUsername, rawUsername);
      if (existingUsername) {
        res.status(409).json({ error: 'A user with this username already exists.' });
        return;
      }
    }

    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);
    const result = db.prepare(`
      INSERT INTO users (
        email, username, name, role, password_hash, is_active, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, 'user', ?, ?, ?, ?, ?)
    `).run(
      effectiveEmail,
      rawUsername,
      name,
      passwordHash,
      isActive ? 1 : 0,
      req.user?.email ?? '',
      now,
      now,
    );

    const created = db
      .prepare(`
        SELECT id, email, username, name, role, is_active, created_at, updated_at, last_login_at
        FROM users WHERE id = ?
      `)
      .get(Number(result.lastInsertRowid)) as unknown as UserRow;

    res.status(201).json({ user: sanitizeUser(created) });
  });

  router.patch('/:id', (req, res) => {
    const userId = Number.parseInt(String(req.params.id || ''), 10);
    if (!Number.isFinite(userId)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }

    const existing = db
      .prepare(`SELECT * FROM users WHERE id = ? LIMIT 1`)
      .get(userId) as unknown as UserRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const body = (req.body ?? {}) as {
      name?: string;
      email?: string;
      username?: string;
      role?: string;
      isActive?: boolean;
    };

    if (body.role !== undefined && body.role !== existing.role) {
      res.status(403).json({ error: 'User authentication roles cannot be escalated or changed.' });
      return;
    }

    if (existing.role === 'admin' && body.isActive === false) {
      res.status(400).json({ error: 'The primary Admin account cannot be deactivated.' });
      return;
    }

    const nextName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : existing.name;
    const nextEmail =
      typeof body.email === 'string' && body.email.trim()
        ? body.email.trim().toLowerCase()
        : existing.email;
    const nextUsername =
      typeof body.username === 'string' ? body.username.trim().toLowerCase() : existing.username;
    const nextActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.is_active;

    if (!nextEmail.includes('@')) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (nextUsername && !/^[a-z0-9._-]{3,40}$/.test(nextUsername)) {
      res.status(400).json({ error: 'Username must be 3–40 characters (letters, numbers, ., _, -).' });
      return;
    }

    const dupEmail = db
      .prepare(`SELECT id FROM users WHERE LOWER(email) = ? AND id != ? LIMIT 1`)
      .get(nextEmail, userId);
    if (dupEmail) {
      res.status(409).json({ error: 'Another user already uses this email address.' });
      return;
    }

    if (nextUsername) {
      const dupUsername = db
        .prepare(`SELECT id FROM users WHERE LOWER(username) = ? AND id != ? LIMIT 1`)
        .get(nextUsername, userId);
      if (dupUsername) {
        res.status(409).json({ error: 'Another user already uses this username.' });
        return;
      }
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE users
      SET name = ?, email = ?, username = ?, is_active = ?, updated_at = ?
      WHERE id = ?
    `).run(nextName, nextEmail, nextUsername, nextActive, now, userId);

    if (!nextActive) {
      revokeUserSessions(db, userId);
    }

    const updated = db
      .prepare(`
        SELECT id, email, username, name, role, is_active, created_at, updated_at, last_login_at
        FROM users WHERE id = ?
      `)
      .get(userId) as unknown as UserRow;

    res.json({ user: sanitizeUser(updated) });
  });

  router.post('/:id/reset-password', (req, res) => {
    const userId = Number.parseInt(String(req.params.id || ''), 10);
    if (!Number.isFinite(userId)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }

    const existing = db.prepare(`SELECT id FROM users WHERE id = ? LIMIT 1`).get(userId);
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const body = (req.body ?? {}) as { password?: string };
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }

    const now = new Date().toISOString();
    const hash = hashPassword(password);
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`).run(hash, now, userId);
    revokeUserSessions(db, userId);

    res.json({ ok: true });
  });

  return router;
}

