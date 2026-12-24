import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type AppDatabase = DatabaseSync;

export function openDatabase(dbPath: string): AppDatabase {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  migrateSchema(db);
  return db;
}

function migrateSchema(db: AppDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Enforce strictly at most ONE Admin account at the database level
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_admin
      ON users(role)
      WHERE role = 'admin';

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS bookings (
      booking_id TEXT PRIMARY KEY,
      booking_type TEXT NOT NULL DEFAULT '',
      created_date_raw TEXT NOT NULL DEFAULT '',
      created_date TEXT NOT NULL DEFAULT '',
      booking_time TEXT NOT NULL DEFAULT '',
      timelog_created_at TEXT NOT NULL DEFAULT '',
      medium TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      customer_id TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      quadrant_name TEXT NOT NULL DEFAULT '',
      service_name TEXT NOT NULL DEFAULT '',
      service_amount_raw TEXT NOT NULL DEFAULT '',
      service_amount REAL NOT NULL DEFAULT 0,
      rescheduled TEXT NOT NULL DEFAULT '',
      partner_note TEXT NOT NULL DEFAULT '',
      partner_comment TEXT NOT NULL DEFAULT '',
      partner_created_by TEXT NOT NULL DEFAULT '',
      partner_created_at TEXT NOT NULL DEFAULT '',
      partner_source TEXT NOT NULL DEFAULT '',
      customer_note TEXT NOT NULL DEFAULT '',
      customer_comment TEXT NOT NULL DEFAULT '',
      customer_created_at TEXT NOT NULL DEFAULT '',
      customer_created_by TEXT NOT NULL DEFAULT '',
      customer_source TEXT NOT NULL DEFAULT '',
      hoora_note TEXT NOT NULL DEFAULT '',
      hoora_comment TEXT NOT NULL DEFAULT '',
      hoora_created_by TEXT NOT NULL DEFAULT '',
      hoora_created_at TEXT NOT NULL DEFAULT '',
      hoora_source TEXT NOT NULL DEFAULT '',
      has_partner INTEGER NOT NULL DEFAULT 0,
      has_customer INTEGER NOT NULL DEFAULT 0,
      has_hoora INTEGER NOT NULL DEFAULT 0,
      is_cancelled INTEGER NOT NULL DEFAULT 0,
      source_type TEXT NOT NULL DEFAULT '',
      synced_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_created_date ON bookings(created_date);
    CREATE INDEX IF NOT EXISTS idx_bookings_city ON bookings(city);
    CREATE INDEX IF NOT EXISTS idx_bookings_type ON bookings(booking_type);
    CREATE INDEX IF NOT EXISTS idx_bookings_medium ON bookings(medium);
    CREATE INDEX IF NOT EXISTS idx_bookings_flags ON bookings(has_partner, has_customer, has_hoora, is_cancelled);

    -- Separate audit table guarantees Metabase sync never overwrites audit decisions
    CREATE TABLE IF NOT EXISTS booking_audits (
      booking_id TEXT PRIMARY KEY,
      audit_status TEXT NOT NULL DEFAULT 'Not reviewed',
      remarks TEXT NOT NULL DEFAULT '',
      custom_values_json TEXT NOT NULL DEFAULT '{}',
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (booking_id) REFERENCES bookings(booking_id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_booking_audits_status ON booking_audits(audit_status);

    CREATE TABLE IF NOT EXISTS custom_columns (
      key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      opts_json TEXT NOT NULL DEFAULT '[]',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS data_source_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      source_type TEXT NOT NULL DEFAULT 'csv' CHECK (source_type IN ('csv', 'json', 'api')),
      url TEXT NOT NULL DEFAULT '',
      http_method TEXT NOT NULL DEFAULT 'GET' CHECK (http_method IN ('GET', 'POST')),
      auth_header_name TEXT NOT NULL DEFAULT 'x-api-key',
      encrypted_api_key TEXT NOT NULL DEFAULT '',
      column_mapping_json TEXT NOT NULL DEFAULT '{}',
      is_enabled INTEGER NOT NULL DEFAULT 0,
      is_paused INTEGER NOT NULL DEFAULT 0,
      sync_interval_minutes INTEGER NOT NULL DEFAULT 30,
      last_synced_at TEXT,
      last_sync_status TEXT NOT NULL DEFAULT 'idle',
      last_sync_message TEXT NOT NULL DEFAULT '',
      last_sync_inserted INTEGER NOT NULL DEFAULT 0,
      last_sync_updated INTEGER NOT NULL DEFAULT 0,
      last_sync_skipped INTEGER NOT NULL DEFAULT 0,
      next_sync_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const now = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO data_source_config (id, updated_at)
    VALUES (1, ?)
  `).run(now);

  db.prepare(`
    INSERT OR IGNORE INTO app_meta (key, value)
    VALUES ('cache_version', '1')
  `).run();
}

export function getCacheVersion(db: AppDatabase): string {
  const row = db.prepare(`SELECT value FROM app_meta WHERE key = 'cache_version'`).get() as
    | { value: string }
    | undefined;
  return row?.value ?? '1';
}

export function bumpCacheVersion(db: AppDatabase): void {
  const next = String(Date.now());
  db.prepare(`
    INSERT INTO app_meta (key, value) VALUES ('cache_version', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(next);
}
