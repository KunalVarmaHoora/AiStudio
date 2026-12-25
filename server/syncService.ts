import { classifyCancellation } from './classification.ts';
import type { ServerConfig } from './config.ts';
import type { QueryCache } from './cache.ts';
import { bumpCacheVersion, type AppDatabase } from './db.ts';
import {
  applyColumnMapping,
  CANONICAL_FIELDS,
  decryptSecret,
  detectFieldsFromRows,
  fetchMetabaseDatasetWithRetry,
  suggestColumnMappingWithDiagnostics,
  type AuthHeaderName,
  type ColumnMapping,
  type DetectedFieldInfo,
  type SourceType,
} from './metabase.ts';
import { parseSourceTimestamp } from './time.ts';

export interface DataSourceRow {
  id: number;
  name: string;
  source_type: SourceType;
  url: string;
  http_method: 'GET' | 'POST';
  auth_header_name: AuthHeaderName;
  encrypted_api_key: string;
  column_mapping_json: string;
  confirmed_mapping_json: string;
  mapping_flags_json: string;
  detected_fields_json: string;
  is_active: number;
  is_enabled: number;
  is_paused: number;
  sync_interval_minutes: number;
  last_synced_at: string | null;
  last_successful_sync_at: string | null;
  last_sync_status: string;
  last_sync_message: string;
  last_sync_inserted: number;
  last_sync_updated: number;
  last_sync_skipped: number;
  last_sync_flagged: number;
  next_sync_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SyncResult {
  dataSourceId: number;
  fetched: number;
  inserted: number;
  updated: number;
  skipped: number;
  flagged: number;
  duplicatesInBatch: number;
  syncedAt: string;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getActiveDataSourceRow(db: AppDatabase, id?: number): DataSourceRow {
  const row = id
    ? (db.prepare(`SELECT * FROM data_sources WHERE id = ? LIMIT 1`).get(id) as DataSourceRow | undefined)
    : (db
        .prepare(`SELECT * FROM data_sources ORDER BY is_active DESC, id ASC LIMIT 1`)
        .get() as DataSourceRow | undefined);

  if (!row) {
    throw new Error('No data source configuration found.');
  }
  return row;
}

export function listDataSourceRows(db: AppDatabase): DataSourceRow[] {
  return db
    .prepare(`SELECT * FROM data_sources ORDER BY is_active DESC, id ASC`)
    .all() as unknown as DataSourceRow[];
}

export function sanitizeDataSourceForClient(row: DataSourceRow) {
  return {
    id: row.id,
    name: row.name,
    sourceType: row.source_type,
    url: row.url,
    httpMethod: row.http_method,
    authHeaderName: row.auth_header_name,
    hasApiKey: Boolean(row.encrypted_api_key),
    columnMapping: safeJsonParse<ColumnMapping>(row.column_mapping_json, {}),
    confirmedMapping: safeJsonParse<ColumnMapping>(row.confirmed_mapping_json, {}),
    mappingFlags: safeJsonParse<string[]>(row.mapping_flags_json, []),
    detectedFields: safeJsonParse<DetectedFieldInfo[]>(row.detected_fields_json, []),
    isActive: Boolean(row.is_active),
    isEnabled: Boolean(row.is_enabled),
    isPaused: Boolean(row.is_paused),
    syncIntervalMinutes: row.sync_interval_minutes,
    lastSyncedAt: row.last_synced_at,
    lastSuccessfulSyncAt: row.last_successful_sync_at,
    lastSyncStatus: row.last_sync_status,
    lastSyncMessage: row.last_sync_message,
    lastSyncInserted: row.last_sync_inserted,
    lastSyncUpdated: row.last_sync_updated,
    lastSyncSkipped: row.last_sync_skipped,
    lastSyncFlagged: row.last_sync_flagged,
    nextSyncAt: row.next_sync_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function hasAnyValue(values: Array<string | undefined>): boolean {
  return values.some((v) => {
    const t = (v ?? '').trim();
    return t !== '' && t !== '[]' && t.toLowerCase() !== 'null';
  });
}

function parseMoney(raw: string): number {
  const cleaned = raw.replace(/[,₹$\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function buildEffectiveSourcePayload(
  raw: Record<string, string>,
  mapped: Record<string, string>,
  mapping: ColumnMapping,
  headers: string[],
) {
  const headerSet = new Set(headers);
  const isPresent = (key: string): boolean => {
    const sourceCol = mapping[key];
    if (sourceCol) return headerSet.has(sourceCol);
    const canon = CANONICAL_FIELDS.find((f) => f.key === key);
    return canon ? headerSet.has(canon.label) : false;
  };
  return { mapped, isPresent, raw };
}

function rowsConflict(
  existing: { mapped: Record<string, string>; raw: Record<string, string> },
  incoming: { mapped: Record<string, string>; raw: Record<string, string> },
): { conflicts: boolean; preferIncoming: boolean; reason: string } {
  const clsA = classifyCancellation({
    partnerSource: existing.mapped.partner_source,
    partnerNote: existing.mapped.partner_note,
    partnerComment: existing.mapped.partner_comment,
    partnerCreatedBy: existing.mapped.partner_created_by,
    partnerCreatedAt: existing.mapped.partner_created_at,
    customerSource: existing.mapped.customer_source,
    customerNote: existing.mapped.customer_note,
    customerComment: existing.mapped.customer_comment,
    customerCreatedBy: existing.mapped.customer_created_by,
    customerCreatedAt: existing.mapped.customer_created_at,
    hooraSource: existing.mapped.hoora_source,
    hooraNote: existing.mapped.hoora_note,
    hooraComment: existing.mapped.hoora_comment,
    hooraCreatedBy: existing.mapped.hoora_created_by,
    hooraCreatedAt: existing.mapped.hoora_created_at,
    flatSource: existing.mapped.flat_source,
    flatReason: existing.mapped.flat_reason,
    flatComment: existing.mapped.flat_comment,
    flatCancelledBy: existing.mapped.flat_cancelled_by,
    flatCancelledAt: existing.mapped.flat_cancelled_at,
  });
  const clsB = classifyCancellation({
    partnerSource: incoming.mapped.partner_source,
    partnerNote: incoming.mapped.partner_note,
    partnerComment: incoming.mapped.partner_comment,
    partnerCreatedBy: incoming.mapped.partner_created_by,
    partnerCreatedAt: incoming.mapped.partner_created_at,
    customerSource: incoming.mapped.customer_source,
    customerNote: incoming.mapped.customer_note,
    customerComment: incoming.mapped.customer_comment,
    customerCreatedBy: incoming.mapped.customer_created_by,
    customerCreatedAt: incoming.mapped.customer_created_at,
    hooraSource: incoming.mapped.hoora_source,
    hooraNote: incoming.mapped.hoora_note,
    hooraComment: incoming.mapped.hoora_comment,
    hooraCreatedBy: incoming.mapped.hoora_created_by,
    hooraCreatedAt: incoming.mapped.hoora_created_at,
    flatSource: incoming.mapped.flat_source,
    flatReason: incoming.mapped.flat_reason,
    flatComment: incoming.mapped.flat_comment,
    flatCancelledBy: incoming.mapped.flat_cancelled_by,
    flatCancelledAt: incoming.mapped.flat_cancelled_at,
  });

  if (
    clsA.cancellationCategory !== clsB.cancellationCategory ||
    clsA.cancellationSource !== clsB.cancellationSource
  ) {
    return {
      conflicts: true,
      preferIncoming: false,
      reason: `Duplicate BookingId had conflicting sources (${clsA.cancellationSource || 'none'} vs ${clsB.cancellationSource || 'none'})`,
    };
  }

  return { conflicts: false, preferIncoming: true, reason: '' };
}

export function upsertMappedBookings(
  db: AppDatabase,
  rawRows: Record<string, string>[],
  mapping: ColumnMapping,
  sourceType: SourceType,
  options?: {
    dataSourceId?: number;
    headers?: string[];
    detectedFields?: DetectedFieldInfo[];
  },
): SyncResult {
  const now = new Date().toISOString();
  const dataSourceId = options?.dataSourceId ?? 1;
  const headers = options?.headers ?? Object.keys(rawRows[0] ?? {});
  const headerSet = new Set(headers);

  const presentCheck = (key: string): number => {
    const sourceCol = mapping[key];
    if (sourceCol && headerSet.has(sourceCol)) return 1;
    const canon = CANONICAL_FIELDS.find((f) => f.key === key);
    if (!sourceCol && canon && headerSet.has(canon.label)) return 1;
    return 0;
  };

  const deduped = new Map<string, { mapped: Record<string, string>; raw: Record<string, string> }>();
  const pendingFlags: Array<{ bookingId: string; issueType: string; details: string; raw: Record<string, string> }> = [];
  let skipped = 0;
  let duplicatesInBatch = 0;

  for (const raw of rawRows) {
    const mapped = applyColumnMapping(raw, mapping);
    const id = (mapped.booking_id || '').trim();
    if (!id) {
      skipped++;
      pendingFlags.push({
        bookingId: '',
        issueType: 'missing_booking_id',
        details: 'Incoming source row was missing a valid Booking ID and was skipped.',
        raw,
      });
      continue;
    }

    const existingInBatch = deduped.get(id);
    if (existingInBatch) {
      duplicatesInBatch++;
      const conflict = rowsConflict(existingInBatch, { mapped, raw });
      if (conflict.conflicts) {
        pendingFlags.push({
          bookingId: id,
          issueType: 'duplicate_conflict',
          details: conflict.reason,
          raw,
        });
        continue;
      }
      if (!conflict.preferIncoming) continue;
    }
    deduped.set(id, { mapped, raw });
  }

  let inserted = 0;
  let updated = 0;

  const existingBookingStmt = db.prepare(`
    SELECT
      b.*,
      COALESCE(a.classification_override, '') AS classification_override
    FROM bookings b
    LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
    WHERE b.booking_id = ?
  `);

  const upsertStmt = db.prepare(`
    INSERT INTO bookings (
      booking_id, booking_type, created_date_raw, created_date, created_at_utc, created_at_ms,
      created_date_ist, date_parse_flag, booking_time, booking_time_utc,
      timelog_created_at, timelog_created_at_utc, medium, status,
      customer_id, customer_name, customer_number, partner_id, partner_name,
      city, quadrant_name, service_name, service_amount_raw, service_amount, rescheduled,
      partner_note, partner_comment, partner_created_by, partner_created_at, partner_source, partner_evidence,
      customer_note, customer_comment, customer_created_at, customer_created_by, customer_source,
      hoora_note, hoora_comment, hoora_created_by, hoora_created_at, hoora_source,
      has_partner, has_customer, has_hoora, is_cancelled,
      cancellation_category, cancellation_source, cancellation_reason, cancellation_comment,
      cancelled_by, cancelled_at_raw, cancelled_at_utc, cancelled_at_ms, cancelled_date_ist,
      source_note_group, classification_status, classification_reason,
      data_source_id, raw_source_json, status_reconciled_at, source_type, synced_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?, ?
    )
    ON CONFLICT(booking_id) DO UPDATE SET
      booking_type = excluded.booking_type,
      created_date_raw = excluded.created_date_raw,
      created_date = excluded.created_date,
      created_at_utc = excluded.created_at_utc,
      created_at_ms = excluded.created_at_ms,
      created_date_ist = excluded.created_date_ist,
      date_parse_flag = excluded.date_parse_flag,
      booking_time = excluded.booking_time,
      booking_time_utc = excluded.booking_time_utc,
      timelog_created_at = excluded.timelog_created_at,
      timelog_created_at_utc = excluded.timelog_created_at_utc,
      medium = excluded.medium,
      status = excluded.status,
      customer_id = excluded.customer_id,
      customer_name = excluded.customer_name,
      customer_number = excluded.customer_number,
      partner_id = excluded.partner_id,
      partner_name = excluded.partner_name,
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
      partner_evidence = excluded.partner_evidence,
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
      cancellation_category = excluded.cancellation_category,
      cancellation_source = excluded.cancellation_source,
      cancellation_reason = excluded.cancellation_reason,
      cancellation_comment = excluded.cancellation_comment,
      cancelled_by = excluded.cancelled_by,
      cancelled_at_raw = excluded.cancelled_at_raw,
      cancelled_at_utc = excluded.cancelled_at_utc,
      cancelled_at_ms = excluded.cancelled_at_ms,
      cancelled_date_ist = excluded.cancelled_date_ist,
      source_note_group = excluded.source_note_group,
      classification_status = excluded.classification_status,
      classification_reason = excluded.classification_reason,
      data_source_id = excluded.data_source_id,
      raw_source_json = excluded.raw_source_json,
      status_reconciled_at = excluded.status_reconciled_at,
      source_type = excluded.source_type,
      synced_at = excluded.synced_at,
      updated_at = excluded.updated_at
  `);

  const upsertDetectedFieldStmt = db.prepare(`
    INSERT INTO detected_source_fields (
      field_path, normalized_name, detected_type, sample_value,
      mapped_canonical_key, is_ambiguous, first_seen_at, last_seen_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(field_path) DO UPDATE SET
      normalized_name = excluded.normalized_name,
      detected_type = CASE WHEN excluded.detected_type != 'null' THEN excluded.detected_type ELSE detected_source_fields.detected_type END,
      sample_value = CASE WHEN excluded.sample_value != '' THEN excluded.sample_value ELSE detected_source_fields.sample_value END,
      mapped_canonical_key = excluded.mapped_canonical_key,
      is_ambiguous = excluded.is_ambiguous,
      last_seen_at = excluded.last_seen_at
  `);

  const insertFlagStmt = db.prepare(`
    INSERT INTO sync_flagged_records (data_source_id, booking_id, issue_type, details, raw_record_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const resolveBookingFlagsStmt = db.prepare(`
    UPDATE sync_flagged_records
    SET resolved = 1, resolved_by = 'system_sync', resolved_at = ?
    WHERE booking_id = ? AND resolved = 0 AND issue_type IN ('unmapped_source', 'conflicting_sources', 'invalid_created_at')
  `);

  const has = {
    booking_type: presentCheck('booking_type'),
    created_date_raw: presentCheck('created_date_raw'),
    booking_time: presentCheck('booking_time'),
    timelog_created_at: presentCheck('timelog_created_at'),
    medium: presentCheck('medium'),
    status: presentCheck('status'),
    customer_id: presentCheck('customer_id'),
    customer_name: presentCheck('customer_name'),
    customer_number: presentCheck('customer_number'),
    partner_id: presentCheck('partner_id'),
    partner_name: presentCheck('partner_name'),
    city: presentCheck('city'),
    quadrant_name: presentCheck('quadrant_name'),
    service_name: presentCheck('service_name'),
    service_amount_raw: presentCheck('service_amount_raw'),
    rescheduled: presentCheck('rescheduled'),
    partner_note: presentCheck('partner_note'),
    partner_comment: presentCheck('partner_comment'),
    partner_created_by: presentCheck('partner_created_by'),
    partner_created_at: presentCheck('partner_created_at'),
    partner_source: presentCheck('partner_source'),
    partner_evidence: presentCheck('partner_evidence'),
    customer_note: presentCheck('customer_note'),
    customer_comment: presentCheck('customer_comment'),
    customer_created_at: presentCheck('customer_created_at'),
    customer_created_by: presentCheck('customer_created_by'),
    customer_source: presentCheck('customer_source'),
    hoora_note: presentCheck('hoora_note'),
    hoora_comment: presentCheck('hoora_comment'),
    hoora_created_by: presentCheck('hoora_created_by'),
    hoora_created_at: presentCheck('hoora_created_at'),
    hoora_source: presentCheck('hoora_source'),
  };

  const pickVal = (
    present: number,
    incomingVal: string | undefined,
    existingVal: string | undefined,
  ): string => {
    if (present) return incomingVal ?? '';
    return existingVal ?? '';
  };

  db.exec('BEGIN IMMEDIATE;');
  try {
    if (options?.detectedFields) {
      for (const df of options.detectedFields) {
        upsertDetectedFieldStmt.run(
          df.fieldPath,
          df.normalizedName,
          df.dataType,
          df.sampleValue,
          df.mappedTo,
          df.ambiguousCandidates.length > 0 ? 1 : 0,
          now,
          now,
        );
      }
    }

    for (const [id, entry] of deduped.entries()) {
      const m = entry.mapped;
      const existing = existingBookingStmt.get(id) as Record<string, unknown> | undefined;
      const existingStr = (k: string) => (existing ? String(existing[k] ?? '') : '');

      const bookingType = pickVal(has.booking_type, m.booking_type, existingStr('booking_type'));
      const createdDateRaw = pickVal(has.created_date_raw, m.created_date_raw, existingStr('created_date_raw'));
      const bookingTime = pickVal(has.booking_time, m.booking_time, existingStr('booking_time'));
      const timelogCreatedAt = pickVal(
        has.timelog_created_at,
        m.timelog_created_at,
        existingStr('timelog_created_at'),
      );
      const medium = pickVal(has.medium, m.medium, existingStr('medium'));
      const status = pickVal(has.status, m.status, existingStr('status')).trim();
      const customerId = pickVal(has.customer_id, m.customer_id, existingStr('customer_id'));
      const customerName = pickVal(has.customer_name, m.customer_name, existingStr('customer_name'));
      const customerNumber = pickVal(has.customer_number, m.customer_number, existingStr('customer_number'));
      const partnerId = pickVal(has.partner_id, m.partner_id, existingStr('partner_id'));
      const partnerName = pickVal(has.partner_name, m.partner_name, existingStr('partner_name'));
      const city = pickVal(has.city, m.city, existingStr('city'));
      const quadrantName = pickVal(has.quadrant_name, m.quadrant_name, existingStr('quadrant_name'));
      const serviceName = pickVal(has.service_name, m.service_name, existingStr('service_name'));
      const serviceAmountRaw = pickVal(
        has.service_amount_raw,
        m.service_amount_raw,
        existingStr('service_amount_raw'),
      );
      const rescheduled = pickVal(has.rescheduled, m.rescheduled, existingStr('rescheduled'));

      const partnerNote = pickVal(has.partner_note, m.partner_note, existingStr('partner_note'));
      const partnerComment = pickVal(has.partner_comment, m.partner_comment, existingStr('partner_comment'));
      const partnerCreatedBy = pickVal(
        has.partner_created_by,
        m.partner_created_by,
        existingStr('partner_created_by'),
      );
      const partnerCreatedAt = pickVal(
        has.partner_created_at,
        m.partner_created_at,
        existingStr('partner_created_at'),
      );
      const partnerSource = pickVal(has.partner_source, m.partner_source, existingStr('partner_source'));
      const partnerEvidence = pickVal(
        has.partner_evidence,
        m.partner_evidence,
        existingStr('partner_evidence'),
      );

      const customerNote = pickVal(has.customer_note, m.customer_note, existingStr('customer_note'));
      const customerComment = pickVal(
        has.customer_comment,
        m.customer_comment,
        existingStr('customer_comment'),
      );
      const customerCreatedAt = pickVal(
        has.customer_created_at,
        m.customer_created_at,
        existingStr('customer_created_at'),
      );
      const customerCreatedBy = pickVal(
        has.customer_created_by,
        m.customer_created_by,
        existingStr('customer_created_by'),
      );
      const customerSource = pickVal(
        has.customer_source,
        m.customer_source,
        existingStr('customer_source'),
      );

      const hooraNote = pickVal(has.hoora_note, m.hoora_note, existingStr('hoora_note'));
      const hooraComment = pickVal(has.hoora_comment, m.hoora_comment, existingStr('hoora_comment'));
      const hooraCreatedBy = pickVal(
        has.hoora_created_by,
        m.hoora_created_by,
        existingStr('hoora_created_by'),
      );
      const hooraCreatedAt = pickVal(
        has.hoora_created_at,
        m.hoora_created_at,
        existingStr('hoora_created_at'),
      );
      const hooraSource = pickVal(has.hoora_source, m.hoora_source, existingStr('hoora_source'));

      const createdParsed = parseSourceTimestamp(createdDateRaw);
      const bookingTimeParsed = parseSourceTimestamp(bookingTime);
      const timelogParsed = parseSourceTimestamp(timelogCreatedAt);
      const dateParseFlag =
        createdParsed.flag === 'invalid'
          ? 'invalid_created_at'
          : createdParsed.flag === 'missing'
            ? 'missing_created_at'
            : '';

      if (dateParseFlag === 'invalid_created_at') {
        pendingFlags.push({
          bookingId: id,
          issueType: 'invalid_created_at',
          details: `Invalid Created At timestamp '${createdDateRaw}' preserved without fabricating a date.`,
          raw: entry.raw,
        });
      }

      const cls = classifyCancellation({
        partnerNote,
        partnerComment,
        partnerCreatedBy,
        partnerCreatedAt,
        partnerSource,
        partnerEvidence,
        customerNote,
        customerComment,
        customerCreatedBy,
        customerCreatedAt,
        customerSource,
        hooraNote,
        hooraComment,
        hooraCreatedBy,
        hooraCreatedAt,
        hooraSource,
        flatSource: m.flat_source,
        flatReason: m.flat_reason,
        flatComment: m.flat_comment,
        flatCancelledBy: m.flat_cancelled_by,
        flatCancelledAt: m.flat_cancelled_at,
      });

      const wasCancelled = existing ? Number(existing.is_cancelled ?? 0) === 1 : false;
      const cancelledFlag = /^cancelled$|^canceled$/i.test(status) ? 1 : 0;
      let statusReconciledAt = existingStr('status_reconciled_at');
      if (wasCancelled && cancelledFlag === 0) {
        statusReconciledAt = now;
        pendingFlags.push({
          bookingId: id,
          issueType: 'status_reconciled',
          details: `Booking status changed from Cancelled to '${status}'. Historical audit record preserved.`,
          raw: entry.raw,
        });
      }

      const hasOverride = existing && String(existing.classification_override || '').trim() !== '';
      if (cancelledFlag === 1 && cls.classificationStatus !== 'classified' && !hasOverride) {
        pendingFlags.push({
          bookingId: id,
          issueType: cls.classificationStatus === 'unmapped_conflict' ? 'conflicting_sources' : 'unmapped_source',
          details: cls.classificationReason,
          raw: entry.raw,
        });
      } else if (existing) {
        resolveBookingFlagsStmt.run(now, id);
      }

      const mergedRaw = {
        ...safeJsonParse<Record<string, string>>(existingStr('raw_source_json'), {}),
        ...entry.raw,
      };

      const hasPartner = hasAnyValue([
        partnerNote,
        partnerComment,
        partnerCreatedBy,
        partnerCreatedAt,
        partnerSource,
      ])
        ? 1
        : 0;
      const hasCustomer = hasAnyValue([
        customerNote,
        customerComment,
        customerCreatedAt,
        customerCreatedBy,
        customerSource,
      ])
        ? 1
        : 0;
      const hasHoora = hasAnyValue([
        hooraNote,
        hooraComment,
        hooraCreatedBy,
        hooraCreatedAt,
        hooraSource,
      ])
        ? 1
        : 0;

      upsertStmt.run(
        id,
        bookingType,
        createdDateRaw,
        createdParsed.istDate,
        createdParsed.utcIso,
        createdParsed.epochMs,
        createdParsed.istDate,
        dateParseFlag,
        bookingTime,
        bookingTimeParsed.utcIso,
        timelogCreatedAt,
        timelogParsed.utcIso,
        medium,
        status,
        customerId,
        customerName,
        customerNumber,
        partnerId,
        partnerName,
        city,
        quadrantName,
        serviceName,
        serviceAmountRaw,
        parseMoney(serviceAmountRaw),
        rescheduled,
        partnerNote,
        partnerComment,
        partnerCreatedBy,
        partnerCreatedAt,
        partnerSource,
        partnerEvidence,
        customerNote,
        customerComment,
        customerCreatedAt,
        customerCreatedBy,
        customerSource,
        hooraNote,
        hooraComment,
        hooraCreatedBy,
        hooraCreatedAt,
        hooraSource,
        hasPartner,
        hasCustomer,
        hasHoora,
        cancelledFlag,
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
        dataSourceId,
        JSON.stringify(mergedRaw),
        statusReconciledAt,
        sourceType,
        now,
        now,
      );

      if (existing) updated++;
      else inserted++;
    }

    for (const flag of pendingFlags) {
      insertFlagStmt.run(
        dataSourceId,
        flag.bookingId,
        flag.issueType,
        flag.details,
        JSON.stringify(flag.raw),
        now,
      );
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return {
    dataSourceId,
    fetched: rawRows.length,
    inserted,
    updated,
    skipped,
    flagged: pendingFlags.length,
    duplicatesInBatch,
    syncedAt: now,
  };
}

export async function runMetabaseSync(
  db: AppDatabase,
  config: ServerConfig,
  cache: QueryCache,
  dataSourceId?: number,
): Promise<SyncResult> {
  const ds = getActiveDataSourceRow(db, dataSourceId);
  if (!ds.url.trim()) {
    throw new Error('No data source URL is configured.');
  }

  const nowStart = new Date().toISOString();
  db.prepare(`
    UPDATE data_sources
    SET last_sync_status = 'syncing', updated_at = ?
    WHERE id = ?
  `).run(nowStart, ds.id);

  try {
    const apiKey = ds.encrypted_api_key ? decryptSecret(ds.encrypted_api_key, config.encryptionKey) : '';
    const fetched = await fetchMetabaseDatasetWithRetry({
      sourceType: ds.source_type,
      url: ds.url,
      httpMethod: ds.http_method,
      authHeaderName: ds.auth_header_name,
      apiKey,
      allowPrivateHost: config.allowPrivateMetabaseHost,
    });

    const intervalMs = Math.max(1, ds.sync_interval_minutes || 30) * 60_000;
    const nextSync = ds.is_enabled && !ds.is_paused ? new Date(Date.now() + intervalMs).toISOString() : null;

    // Safely handle empty responses without deleting any stored historical records
    if (fetched.rows.length === 0) {
      const doneAt = new Date().toISOString();
      db.prepare(`
        UPDATE data_sources
        SET
          last_synced_at = ?,
          last_successful_sync_at = ?,
          last_sync_status = 'success',
          last_sync_message = 'Endpoint returned 0 rows; existing historical records preserved.',
          last_sync_inserted = 0,
          last_sync_updated = 0,
          last_sync_skipped = 0,
          last_sync_flagged = 0,
          next_sync_at = ?,
          updated_at = ?
        WHERE id = ?
      `).run(doneAt, doneAt, nextSync, doneAt, ds.id);

      return {
        dataSourceId: ds.id,
        fetched: 0,
        inserted: 0,
        updated: 0,
        skipped: 0,
        flagged: 0,
        duplicatesInBatch: 0,
        syncedAt: doneAt,
      };
    }

    const savedMapping = safeJsonParse<ColumnMapping>(ds.column_mapping_json, {});
    const confirmedMapping = safeJsonParse<ColumnMapping>(ds.confirmed_mapping_json, {});
    const lockedMappings: ColumnMapping = { ...savedMapping, ...confirmedMapping };

    const suggestion = suggestColumnMappingWithDiagnostics(fetched.headers, lockedMappings);
    const effectiveMapping: ColumnMapping = { ...suggestion.mapping, ...lockedMappings };

    if (!effectiveMapping.booking_id || !fetched.headers.includes(effectiveMapping.booking_id)) {
      throw new Error('Column mapping is missing a valid Booking ID source column.');
    }

    const detectedFields = detectFieldsFromRows(
      fetched.headers,
      fetched.typedRows,
      effectiveMapping,
      suggestion.ambiguousByHeader,
    );

    const result = upsertMappedBookings(db, fetched.rows, effectiveMapping, ds.source_type, {
      dataSourceId: ds.id,
      headers: fetched.headers,
      detectedFields,
    });

    db.prepare(`
      UPDATE data_sources
      SET
        column_mapping_json = ?,
        mapping_flags_json = ?,
        detected_fields_json = ?,
        last_synced_at = ?,
        last_successful_sync_at = ?,
        last_sync_status = 'success',
        last_sync_message = ?,
        last_sync_inserted = ?,
        last_sync_updated = ?,
        last_sync_skipped = ?,
        last_sync_flagged = ?,
        next_sync_at = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      JSON.stringify(effectiveMapping),
      JSON.stringify(suggestion.flags),
      JSON.stringify(detectedFields),
      result.syncedAt,
      result.syncedAt,
      `Synced ${result.inserted} new, ${result.updated} updated (${result.skipped} skipped, ${result.duplicatesInBatch} duplicate IDs collapsed, ${result.flagged} flagged).`,
      result.inserted,
      result.updated,
      result.skipped,
      result.flagged,
      nextSync,
      result.syncedAt,
      ds.id,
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
      UPDATE data_sources
      SET
        last_synced_at = ?,
        last_sync_status = 'error',
        last_sync_message = ?,
        next_sync_at = ?,
        updated_at = ?
      WHERE id = ?
    `).run(nowErr, message, nextSync, nowErr, ds.id);

    throw err;
  }
}

// Backwards-compatible alias for any callers expecting single-source getter
export const getDataSourceConfigRow = getActiveDataSourceRow;
