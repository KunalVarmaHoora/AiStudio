import type { ServerConfig } from './config.ts';
import { bumpCacheVersion, type AppDatabase } from './db.ts';
import type { QueryCache } from './cache.ts';
import {
  applyColumnMapping,
  decryptSecret,
  fetchMetabaseDataset,
  suggestColumnMapping,
  type AuthHeaderName,
  type ColumnMapping,
  type SourceType,
} from './metabase.ts';

export interface DataSourceConfigRow {
  id: number;
  source_type: SourceType;
  url: string;
  http_method: 'GET' | 'POST';
  auth_header_name: AuthHeaderName;
  encrypted_api_key: string;
  column_mapping_json: string;
  is_enabled: number;
  is_paused: number;
  sync_interval_minutes: number;
  last_synced_at: string | null;
  last_sync_status: string;
  last_sync_message: string;
  last_sync_inserted: number;
  last_sync_updated: number;
  last_sync_skipped: number;
  next_sync_at: string | null;
  updated_at: string;
}

export interface SyncResult {
  fetched: number;
  inserted: number;
  updated: number;
  skipped: number;
  duplicatesInBatch: number;
  syncedAt: string;
}

export function getDataSourceConfigRow(db: AppDatabase): DataSourceConfigRow {
  const row = db.prepare(`SELECT * FROM data_source_config WHERE id = 1`).get() as
    | DataSourceConfigRow
    | undefined;
  if (!row) {
    throw new Error('Data source configuration record missing.');
  }
  return row;
}

export function sanitizeDataSourceForClient(row: DataSourceConfigRow) {
  let columnMapping: ColumnMapping = {};
  try {
    const parsed = JSON.parse(row.column_mapping_json || '{}') as ColumnMapping;
    if (parsed && typeof parsed === 'object') columnMapping = parsed;
  } catch {
    columnMapping = {};
  }

  return {
    sourceType: row.source_type,
    url: row.url,
    httpMethod: row.http_method,
    authHeaderName: row.auth_header_name,
    hasApiKey: Boolean(row.encrypted_api_key),
    columnMapping,
    isEnabled: Boolean(row.is_enabled),
    isPaused: Boolean(row.is_paused),
    syncIntervalMinutes: row.sync_interval_minutes,
    lastSyncedAt: row.last_synced_at,
    lastSyncStatus: row.last_sync_status,
    lastSyncMessage: row.last_sync_message,
    lastSyncInserted: row.last_sync_inserted,
    lastSyncUpdated: row.last_sync_updated,
    lastSyncSkipped: row.last_sync_skipped,
    nextSyncAt: row.next_sync_at,
    updatedAt: row.updated_at,
  };
}

function hasAnyValue(values: string[]): boolean {
  return values.some((v) => v.trim() !== '' && v.trim() !== '[]');
}

function extractIsoDate(raw: string): string {
  const trimmed = raw.trim();
  const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  if (isoMatch) return isoMatch[1];
  const dmyMatch = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(trimmed);
  if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  return '';
}

function parseMoney(raw: string): number {
  const cleaned = raw.replace(/[,₹$\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function upsertMappedBookings(
  db: AppDatabase,
  rawRows: Record<string, string>[],
  mapping: ColumnMapping,
  sourceType: SourceType,
): SyncResult {
  const now = new Date().toISOString();
  const deduped = new Map<string, Record<string, string>>();
  let skipped = 0;
  let duplicatesInBatch = 0;

  for (const raw of rawRows) {
    const mapped = applyColumnMapping(raw, mapping);
    const id = (mapped.booking_id || '').trim();
    if (!id) {
      skipped++;
      continue;
    }
    if (deduped.has(id)) {
      duplicatesInBatch++;
    }
    deduped.set(id, mapped);
  }

  let inserted = 0;
  let updated = 0;

  const existsStmt = db.prepare(`SELECT 1 FROM bookings WHERE booking_id = ?`);
  // Upsert strictly updates booking fields — booking_audits table is NEVER modified during sync
  const upsertStmt = db.prepare(`
    INSERT INTO bookings (
      booking_id, booking_type, created_date_raw, created_date, booking_time,
      timelog_created_at, medium, status, customer_id, city, quadrant_name,
      service_name, service_amount_raw, service_amount, rescheduled,
      partner_note, partner_comment, partner_created_by, partner_created_at, partner_source,
      customer_note, customer_comment, customer_created_at, customer_created_by, customer_source,
      hoora_note, hoora_comment, hoora_created_by, hoora_created_at, hoora_source,
      has_partner, has_customer, has_hoora, is_cancelled, source_type, synced_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?
    )
    ON CONFLICT(booking_id) DO UPDATE SET
      booking_type = excluded.booking_type,
      created_date_raw = excluded.created_date_raw,
      created_date = excluded.created_date,
      booking_time = excluded.booking_time,
      timelog_created_at = excluded.timelog_created_at,
      medium = excluded.medium,
      status = excluded.status,
      customer_id = excluded.customer_id,
      city = excluded.city,
      quadrant_name = excluded.quadrant_name,
      service_name = excluded.service_name,
      service_amount_raw = excluded.service_amount_raw,
      service_amount = excluded.service_amount,
      rescheduled = excluded.rescheduled,
      partner_note = excluded.partner_note,
      partner_comment = excluded.partner_comment,
      partner_created_by = excluded.partner_created_by,
      partner_created_at = excluded.partner_created_at,
      partner_source = excluded.partner_source,
      customer_note = excluded.customer_note,
      customer_comment = excluded.customer_comment,
      customer_created_at = excluded.customer_created_at,
      customer_created_by = excluded.customer_created_by,
      customer_source = excluded.customer_source,
      hoora_note = excluded.hoora_note,
      hoora_comment = excluded.hoora_comment,
      hoora_created_by = excluded.hoora_created_by,
      hoora_created_at = excluded.hoora_created_at,
      hoora_source = excluded.hoora_source,
      has_partner = excluded.has_partner,
      has_customer = excluded.has_customer,
      has_hoora = excluded.has_hoora,
      is_cancelled = excluded.is_cancelled,
      source_type = excluded.source_type,
      synced_at = excluded.synced_at,
      updated_at = excluded.updated_at
  `);

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const [id, m] of deduped.entries()) {
      const existed = Boolean(existsStmt.get(id));
      const partnerFields = [
        m.partner_note,
        m.partner_comment,
        m.partner_created_by,
        m.partner_created_at,
        m.partner_source,
      ];
      const customerFields = [
        m.customer_note,
        m.customer_comment,
        m.customer_created_at,
        m.customer_created_by,
        m.customer_source,
      ];
      const hooraFields = [
        m.hoora_note,
        m.hoora_comment,
        m.hoora_created_by,
        m.hoora_created_at,
        m.hoora_source,
      ];
      const status = (m.status || '').trim();
      const cancelledFlag = /^cancelled$|^canceled$/i.test(status) ? 1 : 0;

      upsertStmt.run(
        id,
        m.booking_type || '',
        m.created_date_raw || '',
        extractIsoDate(m.created_date_raw || ''),
        m.booking_time || '',
        m.timelog_created_at || '',
        m.medium || '',
        status,
        m.customer_id || '',
        m.city || '',
        m.quadrant_name || '',
        m.service_name || '',
        m.service_amount_raw || '',
        parseMoney(m.service_amount_raw || ''),
        m.rescheduled || '',
        m.partner_note || '',
        m.partner_comment || '',
        m.partner_created_by || '',
        m.partner_created_at || '',
        m.partner_source || '',
        m.customer_note || '',
        m.customer_comment || '',
        m.customer_created_at || '',
        m.customer_created_by || '',
        m.customer_source || '',
        m.hoora_note || '',
        m.hoora_comment || '',
        m.hoora_created_by || '',
        m.hoora_created_at || '',
        m.hoora_source || '',
        hasAnyValue(partnerFields) ? 1 : 0,
        hasAnyValue(customerFields) ? 1 : 0,
        hasAnyValue(hooraFields) ? 1 : 0,
        cancelledFlag,
        sourceType,
        now,
        now,
      );

      if (existed) updated++;
      else inserted++;
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return {
    fetched: rawRows.length,
    inserted,
    updated,
    skipped,
    duplicatesInBatch,
    syncedAt: now,
  };
}

export async function runMetabaseSync(
  db: AppDatabase,
  config: ServerConfig,
  cache: QueryCache,
): Promise<SyncResult> {
  const ds = getDataSourceConfigRow(db);
  if (!ds.url.trim()) {
    throw new Error('No Metabase data source URL is configured.');
  }

  const nowStart = new Date().toISOString();
  db.prepare(`
    UPDATE data_source_config
    SET last_sync_status = 'syncing', updated_at = ?
    WHERE id = 1
  `).run(nowStart);

  try {
    const apiKey = ds.encrypted_api_key ? decryptSecret(ds.encrypted_api_key, config.encryptionKey) : '';
    const fetched = await fetchMetabaseDataset({
      sourceType: ds.source_type,
      url: ds.url,
      httpMethod: ds.http_method,
      authHeaderName: ds.auth_header_name,
      apiKey,
      allowPrivateHost: config.allowPrivateMetabaseHost,
    });

    let mapping: ColumnMapping = {};
    try {
      mapping = JSON.parse(ds.column_mapping_json || '{}') as ColumnMapping;
    } catch {
      mapping = {};
    }
    if (!mapping.booking_id) {
      mapping = suggestColumnMapping(fetched.headers);
    }

    if (!mapping.booking_id || !fetched.headers.includes(mapping.booking_id)) {
      throw new Error('Column mapping is missing a valid BookingId source column.');
    }

    const result = upsertMappedBookings(db, fetched.rows, mapping, ds.source_type);
    const intervalMs = Math.max(1, ds.sync_interval_minutes || 30) * 60_000;
    const nextSync = ds.is_enabled && !ds.is_paused ? new Date(Date.now() + intervalMs).toISOString() : null;

    db.prepare(`
      UPDATE data_source_config
      SET
        last_synced_at = ?,
        last_sync_status = 'success',
        last_sync_message = ?,
        last_sync_inserted = ?,
        last_sync_updated = ?,
        last_sync_skipped = ?,
        next_sync_at = ?,
        updated_at = ?
      WHERE id = 1
    `).run(
      result.syncedAt,
      `Synced ${result.inserted} new, ${result.updated} updated (${result.skipped} skipped, ${result.duplicatesInBatch} duplicate IDs collapsed).`,
      result.inserted,
      result.updated,
      result.skipped,
      nextSync,
      result.syncedAt,
    );

    bumpCacheVersion(db);
    cache.clear();
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Synchronization failed.';
    const intervalMs = Math.max(1, ds.sync_interval_minutes || 30) * 60_000;
    const nextSync = ds.is_enabled && !ds.is_paused ? new Date(Date.now() + intervalMs).toISOString() : null;
    const nowErr = new Date().toISOString();

    db.prepare(`
      UPDATE data_source_config
      SET
        last_sync_status = 'error',
        last_sync_message = ?,
        next_sync_at = ?,
        updated_at = ?
      WHERE id = 1
    `).run(message, nextSync, nowErr);

    throw err;
  }
}
