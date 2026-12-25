import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { classifyCancellation } from './classification.ts';
import { parseSourceTimestamp } from './time.ts';

export type AppDatabase = DatabaseSync;

export const INITIAL_METABASE_URL =
  'https://metabase.admin.hoora.in/public/question/0b52057a-4baa-4b42-b874-43d782be09c7.json';

export interface OpenDatabaseOptions {
  initialMetabaseUrl?: string;
  syncIntervalMinutes?: number;
  silent?: boolean;
}

function hasColumn(db: AppDatabase, tableName: string, columnName: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === columnName);
}

function ensureColumn(db: AppDatabase, tableName: string, columnName: string, definition: string): void {
  if (!hasColumn(db, tableName, columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition};`);
  }
}

export function openDatabase(dbPath: string, options?: OpenDatabaseOptions): AppDatabase {
  const resolvedPath = path.resolve(dbPath);
  const dir = path.dirname(resolvedPath);
  const existed = fs.existsSync(resolvedPath);

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  let db: DatabaseSync;
  try {
    db = new DatabaseSync(resolvedPath);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('PRAGMA busy_timeout = 5000;');
    db.prepare(`SELECT 1 FROM sqlite_master LIMIT 1`).get();
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to open SQLite database at "${resolvedPath}": ${reason}`);
  }

  migrateSchema(db, options);
  if (!options?.silent && process.env.NODE_ENV !== 'test') {
    console.log(
      `[DB] ${existed ? 'Connected to existing' : 'Initialized new'} SQLite database at: ${resolvedPath}`,
    );
  }
  return db;
}

function migrateSchema(db: AppDatabase, options?: OpenDatabaseOptions): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_by TEXT NOT NULL DEFAULT '',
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
      created_at_utc TEXT NOT NULL DEFAULT '',
      created_at_ms INTEGER,
      created_date_ist TEXT NOT NULL DEFAULT '',
      date_parse_flag TEXT NOT NULL DEFAULT '',
      booking_time TEXT NOT NULL DEFAULT '',
      booking_time_utc TEXT NOT NULL DEFAULT '',
      timelog_created_at TEXT NOT NULL DEFAULT '',
      timelog_created_at_utc TEXT NOT NULL DEFAULT '',
      medium TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      customer_id TEXT NOT NULL DEFAULT '',
      customer_name TEXT NOT NULL DEFAULT '',
      customer_number TEXT NOT NULL DEFAULT '',
      partner_id TEXT NOT NULL DEFAULT '',
      partner_name TEXT NOT NULL DEFAULT '',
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
      partner_evidence TEXT NOT NULL DEFAULT '',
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
      cancellation_category TEXT NOT NULL DEFAULT 'Unmapped',
      cancellation_source TEXT NOT NULL DEFAULT '',
      cancellation_reason TEXT NOT NULL DEFAULT '',
      cancellation_comment TEXT NOT NULL DEFAULT '',
      cancelled_by TEXT NOT NULL DEFAULT '',
      cancelled_at_raw TEXT NOT NULL DEFAULT '',
      cancelled_at_utc TEXT NOT NULL DEFAULT '',
      cancelled_at_ms INTEGER,
      cancelled_date_ist TEXT NOT NULL DEFAULT '',
      source_note_group TEXT NOT NULL DEFAULT 'none',
      classification_status TEXT NOT NULL DEFAULT 'unmapped_missing',
      classification_reason TEXT NOT NULL DEFAULT '',
      data_source_id INTEGER,
      raw_source_json TEXT NOT NULL DEFAULT '{}',
      status_reconciled_at TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT '',
      synced_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Separate audit table guarantees Metabase sync never overwrites audit decisions
    CREATE TABLE IF NOT EXISTS booking_audits (
      booking_id TEXT PRIMARY KEY,
      audit_status TEXT NOT NULL DEFAULT 'Not reviewed',
      remarks TEXT NOT NULL DEFAULT '',
      audit_remarks TEXT NOT NULL DEFAULT '',
      status_remarks TEXT NOT NULL DEFAULT '',
      general_remarks TEXT NOT NULL DEFAULT '',
      custom_values_json TEXT NOT NULL DEFAULT '{}',
      classification_override TEXT NOT NULL DEFAULT '',
      classification_override_reason TEXT NOT NULL DEFAULT '',
      classification_override_by TEXT NOT NULL DEFAULT '',
      classification_override_at TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      updated_by_id INTEGER,
      updated_by_name TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (booking_id) REFERENCES bookings(booking_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS custom_columns (
      key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      column_type TEXT NOT NULL DEFAULT 'text',
      opts_json TEXT NOT NULL DEFAULT '[]',
      scope TEXT NOT NULL DEFAULT 'all',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS custom_column_values (
      booking_id TEXT NOT NULL,
      column_key TEXT NOT NULL,
      value TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (booking_id, column_key),
      FOREIGN KEY (booking_id) REFERENCES bookings(booking_id) ON DELETE CASCADE,
      FOREIGN KEY (column_key) REFERENCES custom_columns(key) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id TEXT NOT NULL DEFAULT '',
      user_id INTEGER,
      user_name TEXT NOT NULL DEFAULT '',
      user_email TEXT NOT NULL DEFAULT '',
      changed_field TEXT NOT NULL,
      previous_value TEXT NOT NULL DEFAULT '',
      new_value TEXT NOT NULL DEFAULT '',
      action_type TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS data_sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'json' CHECK (source_type IN ('csv', 'json', 'api')),
      url TEXT NOT NULL DEFAULT '',
      http_method TEXT NOT NULL DEFAULT 'GET' CHECK (http_method IN ('GET', 'POST')),
      auth_header_name TEXT NOT NULL DEFAULT 'x-api-key',
      encrypted_api_key TEXT NOT NULL DEFAULT '',
      column_mapping_json TEXT NOT NULL DEFAULT '{}',
      confirmed_mapping_json TEXT NOT NULL DEFAULT '{}',
      mapping_flags_json TEXT NOT NULL DEFAULT '[]',
      detected_fields_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 0,
      is_enabled INTEGER NOT NULL DEFAULT 0,
      is_paused INTEGER NOT NULL DEFAULT 0,
      sync_interval_minutes INTEGER NOT NULL DEFAULT 30,
      last_synced_at TEXT,
      last_successful_sync_at TEXT,
      last_sync_status TEXT NOT NULL DEFAULT 'idle',
      last_sync_message TEXT NOT NULL DEFAULT '',
      last_sync_inserted INTEGER NOT NULL DEFAULT 0,
      last_sync_updated INTEGER NOT NULL DEFAULT 0,
      last_sync_skipped INTEGER NOT NULL DEFAULT 0,
      last_sync_flagged INTEGER NOT NULL DEFAULT 0,
      next_sync_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Legacy single-row config retained for safe migration if an existing DB already has it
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

    CREATE TABLE IF NOT EXISTS detected_source_fields (
      field_path TEXT PRIMARY KEY,
      normalized_name TEXT NOT NULL,
      detected_type TEXT NOT NULL DEFAULT 'string',
      sample_value TEXT NOT NULL DEFAULT '',
      mapped_canonical_key TEXT NOT NULL DEFAULT '',
      is_ambiguous INTEGER NOT NULL DEFAULT 0,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_flagged_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      data_source_id INTEGER,
      booking_id TEXT NOT NULL DEFAULT '',
      issue_type TEXT NOT NULL,
      details TEXT NOT NULL,
      raw_record_json TEXT NOT NULL DEFAULT '{}',
      resolved INTEGER NOT NULL DEFAULT 0,
      resolved_by TEXT NOT NULL DEFAULT '',
      resolved_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Safe column additions for upgrades of existing databases (no table drops)
  ensureColumn(db, 'users', 'username', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'users', 'is_active', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(db, 'users', 'last_login_at', 'TEXT');
  ensureColumn(db, 'users', 'created_by', "TEXT NOT NULL DEFAULT ''");

  ensureColumn(db, 'bookings', 'created_at_utc', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'created_at_ms', 'INTEGER');
  ensureColumn(db, 'bookings', 'created_date_ist', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'date_parse_flag', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'booking_time_utc', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'timelog_created_at_utc', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'customer_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'customer_number', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'partner_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'partner_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'partner_evidence', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'cancellation_category', "TEXT NOT NULL DEFAULT 'Unmapped'");
  ensureColumn(db, 'bookings', 'cancellation_source', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'cancellation_reason', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'cancellation_comment', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'cancelled_by', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'cancelled_at_raw', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'cancelled_at_utc', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'cancelled_at_ms', 'INTEGER');
  ensureColumn(db, 'bookings', 'cancelled_date_ist', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'source_note_group', "TEXT NOT NULL DEFAULT 'none'");
  ensureColumn(db, 'bookings', 'classification_status', "TEXT NOT NULL DEFAULT 'unmapped_missing'");
  ensureColumn(db, 'bookings', 'classification_reason', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'bookings', 'data_source_id', 'INTEGER');
  ensureColumn(db, 'bookings', 'raw_source_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn(db, 'bookings', 'status_reconciled_at', "TEXT NOT NULL DEFAULT ''");

  ensureColumn(db, 'booking_audits', 'audit_remarks', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'booking_audits', 'status_remarks', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'booking_audits', 'general_remarks', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'booking_audits', 'classification_override', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'booking_audits', 'classification_override_reason', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'booking_audits', 'classification_override_by', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'booking_audits', 'classification_override_at', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'booking_audits', 'updated_by_id', 'INTEGER');
  ensureColumn(db, 'booking_audits', 'updated_by_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'booking_audits', 'version', 'INTEGER NOT NULL DEFAULT 1');

  ensureColumn(db, 'custom_columns', 'column_type', "TEXT NOT NULL DEFAULT 'text'");
  ensureColumn(db, 'custom_columns', 'scope', "TEXT NOT NULL DEFAULT 'all'");
  ensureColumn(db, 'custom_columns', 'updated_at', "TEXT NOT NULL DEFAULT ''");

  // Create indexes after columns exist
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique
      ON users(LOWER(username))
      WHERE username != '';

    CREATE INDEX IF NOT EXISTS idx_bookings_created_date ON bookings(created_date);
    CREATE INDEX IF NOT EXISTS idx_bookings_created_at_ms ON bookings(created_at_ms DESC, booking_id ASC);
    CREATE INDEX IF NOT EXISTS idx_bookings_created_date_ist ON bookings(created_date_ist);
    CREATE INDEX IF NOT EXISTS idx_bookings_cancelled_date_ist ON bookings(cancelled_date_ist);
    CREATE INDEX IF NOT EXISTS idx_bookings_city ON bookings(city);
    CREATE INDEX IF NOT EXISTS idx_bookings_service ON bookings(service_name);
    CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
    CREATE INDEX IF NOT EXISTS idx_bookings_type ON bookings(booking_type);
    CREATE INDEX IF NOT EXISTS idx_bookings_medium ON bookings(medium);
    CREATE INDEX IF NOT EXISTS idx_bookings_category ON bookings(cancellation_category, is_cancelled);
    CREATE INDEX IF NOT EXISTS idx_bookings_cancellation_source ON bookings(cancellation_source);
    CREATE INDEX IF NOT EXISTS idx_bookings_classification_status ON bookings(classification_status);
    CREATE INDEX IF NOT EXISTS idx_bookings_flags ON bookings(has_partner, has_customer, has_hoora, is_cancelled);

    CREATE INDEX IF NOT EXISTS idx_booking_audits_status ON booking_audits(audit_status);
    CREATE INDEX IF NOT EXISTS idx_custom_column_values_col ON custom_column_values(column_key);
    CREATE INDEX IF NOT EXISTS idx_audit_history_booking ON audit_history(booking_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_history_created ON audit_history(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sync_flagged_resolved ON sync_flagged_records(resolved, created_at DESC);
  `);

  backfillExistingRecords(db);
  seedOrMigrateDataSources(db, options);

  db.prepare(`
    INSERT OR IGNORE INTO app_meta (key, value)
    VALUES ('cache_version', '1')
  `).run();
}

function backfillExistingRecords(db: AppDatabase): void {
  const now = new Date().toISOString();

  // Backfill legacy remarks into audit_remarks if audit_remarks is empty
  db.exec(`
    UPDATE booking_audits
    SET audit_remarks = remarks
    WHERE remarks != '' AND audit_remarks = '' AND general_remarks = '';
  `);

  // Backfill custom_column_values from custom_values_json for existing audits
  const auditsWithCustom = db
    .prepare(`SELECT booking_id, custom_values_json, updated_by, updated_at FROM booking_audits WHERE custom_values_json != '{}' AND custom_values_json != ''`)
    .all() as Array<{ booking_id: string; custom_values_json: string; updated_by: string; updated_at: string }>;

  if (auditsWithCustom.length > 0) {
    const validCols = new Set(
      (db.prepare(`SELECT key FROM custom_columns`).all() as Array<{ key: string }>).map((c) => c.key),
    );
    const insertCustomVal = db.prepare(`
      INSERT OR IGNORE INTO custom_column_values (booking_id, column_key, value, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const row of auditsWithCustom) {
      try {
        const parsed = JSON.parse(row.custom_values_json) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (validCols.has(k) && v !== undefined && v !== null && String(v) !== '') {
              insertCustomVal.run(row.booking_id, k, String(v), row.updated_by || '', row.updated_at || now);
            }
          }
        }
      } catch {
        // Ignore malformed legacy JSON
      }
    }
  }

  // Backfill bookings timestamps & centralized classification for pre-upgrade rows
  const legacyBookings = db
    .prepare(`
      SELECT
        booking_id, created_date_raw, booking_time, timelog_created_at,
        partner_note, partner_comment, partner_created_by, partner_created_at, partner_source, partner_evidence,
        customer_note, customer_comment, customer_created_by, customer_created_at, customer_source,
        hoora_note, hoora_comment, hoora_created_by, hoora_created_at, hoora_source
      FROM bookings
      WHERE created_at_ms IS NULL AND created_date_raw != ''
         OR (classification_status = 'unmapped_missing' AND (partner_source != '' OR customer_source != '' OR hoora_source != ''))
    `)
    .all() as Array<Record<string, string>>;

  if (legacyBookings.length > 0) {
    const updateLegacy = db.prepare(`
      UPDATE bookings
      SET
        created_at_utc = ?,
        created_at_ms = ?,
        created_date_ist = ?,
        date_parse_flag = ?,
        booking_time_utc = ?,
        timelog_created_at_utc = ?,
        cancellation_category = ?,
        cancellation_source = ?,
        cancellation_reason = ?,
        cancellation_comment = ?,
        cancelled_by = ?,
        cancelled_at_raw = ?,
        cancelled_at_utc = ?,
        cancelled_at_ms = ?,
        cancelled_date_ist = ?,
        source_note_group = ?,
        classification_status = ?,
        classification_reason = ?
      WHERE booking_id = ?
    `);

    db.exec('BEGIN IMMEDIATE;');
    try {
      for (const b of legacyBookings) {
        const createdParsed = parseSourceTimestamp(b.created_date_raw);
        const bookingTimeParsed = parseSourceTimestamp(b.booking_time);
        const timelogParsed = parseSourceTimestamp(b.timelog_created_at);
        const cls = classifyCancellation({
          partnerNote: b.partner_note,
          partnerComment: b.partner_comment,
          partnerCreatedBy: b.partner_created_by,
          partnerCreatedAt: b.partner_created_at,
          partnerSource: b.partner_source,
          partnerEvidence: b.partner_evidence,
          customerNote: b.customer_note,
          customerComment: b.customer_comment,
          customerCreatedBy: b.customer_created_by,
          customerCreatedAt: b.customer_created_at,
          customerSource: b.customer_source,
          hooraNote: b.hoora_note,
          hooraComment: b.hoora_comment,
          hooraCreatedBy: b.hoora_created_by,
          hooraCreatedAt: b.hoora_created_at,
          hooraSource: b.hoora_source,
        });

        updateLegacy.run(
          createdParsed.utcIso,
          createdParsed.epochMs,
          createdParsed.istDate,
          createdParsed.flag === 'invalid'
            ? 'invalid_created_at'
            : createdParsed.flag === 'missing'
              ? 'missing_created_at'
              : '',
          bookingTimeParsed.utcIso,
          timelogParsed.utcIso,
          cls.cancellationCategory,
          cls.cancellationSource,
          cls.cancellationReason,
          cls.cancellationComment,
          cls.cancelledBy,
          cls.cancelledAtRaw,
          cls.cancelledAtUtc,
          cls.cancelledAtMs,
          cls.cancelledDateIst,
          cls.sourceNoteGroup,
          cls.classificationStatus,
          cls.classificationReason,
          b.booking_id,
        );
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
}

function seedOrMigrateDataSources(db: AppDatabase, options?: OpenDatabaseOptions): void {
  const now = new Date().toISOString();
  const initialUrl = options?.initialMetabaseUrl?.trim() || INITIAL_METABASE_URL;
  const syncInterval = Math.max(1, options?.syncIntervalMinutes ?? 30);
  db.prepare(`INSERT OR IGNORE INTO data_source_config (id, updated_at) VALUES (1, ?)`).run(now);

  const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM data_sources`).get() as { cnt: number };
  if (countRow.cnt > 0) return;

  const legacy = db.prepare(`SELECT * FROM data_source_config WHERE id = 1`).get() as
    | Record<string, unknown>
    | undefined;

  if (legacy && String(legacy.url || '').trim()) {
    db.prepare(`
      INSERT INTO data_sources (
        name, source_type, url, http_method, auth_header_name, encrypted_api_key,
        column_mapping_json, confirmed_mapping_json, is_active, is_enabled, is_paused,
        sync_interval_minutes, last_synced_at, last_successful_sync_at, last_sync_status,
        last_sync_message, last_sync_inserted, last_sync_updated, last_sync_skipped,
        next_sync_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'Primary Metabase Source',
      String(legacy.source_type || 'json'),
      String(legacy.url || ''),
      String(legacy.http_method || 'GET'),
      String(legacy.auth_header_name || 'x-api-key'),
      String(legacy.encrypted_api_key || ''),
      String(legacy.column_mapping_json || '{}'),
      String(legacy.column_mapping_json || '{}'),
      Number(legacy.is_enabled ?? 1),
      Number(legacy.is_paused ?? 0),
      Number(legacy.sync_interval_minutes ?? syncInterval),
      legacy.last_synced_at ? String(legacy.last_synced_at) : null,
      legacy.last_sync_status === 'success' && legacy.last_synced_at
        ? String(legacy.last_synced_at)
        : null,
      String(legacy.last_sync_status || 'idle'),
      String(legacy.last_sync_message || ''),
      Number(legacy.last_sync_inserted ?? 0),
      Number(legacy.last_sync_updated ?? 0),
      Number(legacy.last_sync_skipped ?? 0),
      legacy.next_sync_at ? String(legacy.next_sync_at) : null,
      now,
      now,
    );
    return;
  }

  // Initial default Metabase JSON endpoint from Section 2
  db.prepare(`
    INSERT INTO data_sources (
      name, source_type, url, http_method, auth_header_name, encrypted_api_key,
      column_mapping_json, confirmed_mapping_json, is_active, is_enabled, is_paused,
      sync_interval_minutes, last_sync_status, last_sync_message, next_sync_at, created_at, updated_at
    ) VALUES (?, 'json', ?, 'GET', 'x-api-key', '', '{}', '{}', 1, 1, 0, ?, 'idle', 'Initial Metabase data source ready for sync.', ?, ?, ?)
  `).run('Hoora Metabase Cancellations', initialUrl, syncInterval, now, now, now);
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

export function appendAuditHistory(
  db: AppDatabase,
  entry: {
    bookingId?: string;
    userId?: number | null;
    userName: string;
    userEmail?: string;
    changedField: string;
    previousValue?: string;
    newValue?: string;
    actionType: string;
    createdAt?: string;
  },
): void {
  db.prepare(`
    INSERT INTO audit_history (
      booking_id, user_id, user_name, user_email,
      changed_field, previous_value, new_value, action_type, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    entry.bookingId ?? '',
    entry.userId ?? null,
    entry.userName,
    entry.userEmail ?? '',
    entry.changedField,
    entry.previousValue ?? '',
    entry.newValue ?? '',
    entry.actionType,
    entry.createdAt ?? new Date().toISOString(),
  );
}
