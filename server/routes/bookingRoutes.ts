import { Router } from 'express';
import { createAuthMiddleware, type AuthenticatedRequest } from '../auth.ts';
import type { QueryCache } from '../cache.ts';
import { appendAuditHistory, bumpCacheVersion, getCacheVersion, type AppDatabase } from '../db.ts';
import { normalizeFieldName, PROTECTED_SOURCE_LABELS } from '../metabase.ts';
import { formatIstDisplay, istDateRangeToUtcBounds } from '../time.ts';

type CategoryName = 'Partner' | 'Customer' | 'Hoora' | 'Unmapped';
type ViewName = 'Dashboard' | CategoryName;
type CustomColType = 'text' | 'long_text' | 'number' | 'date' | 'dropdown' | 'boolean';
type CustomColScope = 'all' | 'Partner' | 'Customer' | 'Hoora';

const VALID_VIEWS = new Set<ViewName>(['Dashboard', 'Partner', 'Customer', 'Hoora', 'Unmapped']);
const VALID_CATEGORIES = new Set<CategoryName>(['Partner', 'Customer', 'Hoora', 'Unmapped']);
const VALID_STATUSES = new Set(['Not reviewed', 'Correct', 'Incorrect', 'Needs review']);
const VALID_COL_TYPES = new Set<CustomColType>([
  'text',
  'long_text',
  'number',
  'date',
  'dropdown',
  'boolean',
]);
const VALID_COL_SCOPES = new Set<CustomColScope>(['all', 'Partner', 'Customer', 'Hoora']);

const SYSTEM_PROTECTED_COLUMN_NAMES = new Set([
  'audit status',
  'audit remarks',
  'status remarks',
  'general remarks',
  'remarks',
  'audit updated by',
  'audit updated at',
  'category',
  'cancellation category',
  'cancellation source',
  'cancellation reason',
  'cancellation comment',
  'cancelled by',
  'cancelled at',
  'note group',
  ...PROTECTED_SOURCE_LABELS,
]);

const EFFECTIVE_CATEGORY_SQL = `COALESCE(NULLIF(a.classification_override, ''), b.cancellation_category)`;

interface FilterParams {
  view: ViewName;
  city: string;
  service: string;
  bookingType: string;
  medium: string;
  bookingStatus: string;
  status: string;
  cancellationSource: string;
  from: string;
  to: string;
  cancelledFrom: string;
  cancelledTo: string;
  q: string;
}

function parseFilterParams(query: Record<string, unknown>): FilterParams {
  const rawView = String(query.view ?? 'Dashboard');
  const view: ViewName = VALID_VIEWS.has(rawView as ViewName) ? (rawView as ViewName) : 'Dashboard';
  return {
    view,
    city: String(query.city ?? '').trim(),
    service: String(query.service ?? '').trim(),
    bookingType: String(query.bookingType ?? '').trim(),
    medium: String(query.medium ?? '').trim(),
    bookingStatus: String(query.bookingStatus ?? '').trim(),
    status: String(query.status ?? query.auditStatus ?? '').trim(),
    cancellationSource: String(query.cancellationSource ?? '').trim(),
    from: String(query.from ?? '').trim(),
    to: String(query.to ?? '').trim(),
    cancelledFrom: String(query.cancelledFrom ?? '').trim(),
    cancelledTo: String(query.cancelledTo ?? '').trim(),
    q: String(query.q ?? '').trim(),
  };
}

function buildWhereClause(
  params: FilterParams,
  options?: { overrideCategory?: CategoryName; skipView?: boolean; includeNonCancelled?: boolean },
): { sql: string; values: Array<string | number> } {
  const clauses: string[] = [];
  const values: Array<string | number> = [];

  if (!params.bookingStatus && !options?.includeNonCancelled) {
    clauses.push('b.is_cancelled = 1');
  } else if (params.bookingStatus) {
    clauses.push('b.status = ?');
    values.push(params.bookingStatus);
  }

  if (!options?.skipView) {
    const category = options?.overrideCategory ?? (params.view !== 'Dashboard' ? params.view : null);
    if (category) {
      clauses.push(`${EFFECTIVE_CATEGORY_SQL} = ?`);
      values.push(category);
    }
  } else if (options?.overrideCategory) {
    clauses.push(`${EFFECTIVE_CATEGORY_SQL} = ?`);
    values.push(options.overrideCategory);
  }

  if (params.city) {
    clauses.push('b.city = ?');
    values.push(params.city);
  }
  if (params.service) {
    clauses.push('b.service_name = ?');
    values.push(params.service);
  }
  if (params.bookingType) {
    clauses.push('b.booking_type = ?');
    values.push(params.bookingType);
  }
  if (params.medium) {
    clauses.push('b.medium = ?');
    values.push(params.medium);
  }
  if (params.cancellationSource) {
    clauses.push('b.cancellation_source = ?');
    values.push(params.cancellationSource);
  }
  if (params.status) {
    clauses.push("COALESCE(a.audit_status, 'Not reviewed') = ?");
    values.push(params.status);
  }

  const createdBounds = istDateRangeToUtcBounds(params.from, params.to);
  if (createdBounds.fromMs !== null) {
    clauses.push('b.created_at_ms >= ?');
    values.push(createdBounds.fromMs);
  }
  if (createdBounds.toMs !== null) {
    clauses.push('b.created_at_ms <= ?');
    values.push(createdBounds.toMs);
  }

  const cancelledBounds = istDateRangeToUtcBounds(params.cancelledFrom, params.cancelledTo);
  if (cancelledBounds.fromMs !== null) {
    clauses.push('b.cancelled_at_ms >= ?');
    values.push(cancelledBounds.fromMs);
  }
  if (cancelledBounds.toMs !== null) {
    clauses.push('b.cancelled_at_ms <= ?');
    values.push(cancelledBounds.toMs);
  }

  if (params.q) {
    const pattern = `%${params.q.toLowerCase()}%`;
    clauses.push(`(
      LOWER(b.booking_id) LIKE ? OR
      LOWER(b.service_name) LIKE ? OR
      LOWER(b.city) LIKE ? OR
      LOWER(b.customer_id) LIKE ? OR
      LOWER(b.customer_name) LIKE ? OR
      LOWER(b.partner_name) LIKE ? OR
      LOWER(b.cancellation_source) LIKE ? OR
      LOWER(b.cancellation_reason) LIKE ? OR
      LOWER(b.cancellation_comment) LIKE ? OR
      LOWER(b.cancelled_by) LIKE ? OR
      LOWER(b.partner_note) LIKE ? OR
      LOWER(b.customer_note) LIKE ? OR
      LOWER(b.hoora_note) LIKE ? OR
      LOWER(COALESCE(a.audit_remarks, '')) LIKE ? OR
      LOWER(COALESCE(a.status_remarks, '')) LIKE ? OR
      LOWER(COALESCE(a.general_remarks, '')) LIKE ? OR
      LOWER(COALESCE(a.remarks, '')) LIKE ?
    )`);
    for (let i = 0; i < 17; i++) values.push(pattern);
  }

  return {
    sql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    values,
  };
}

interface CustomColRow {
  key: string;
  name: string;
  column_type: CustomColType;
  opts_json: string;
  scope: CustomColScope;
  sort_order: number;
  created_by: string;
  created_at: string;
}

function getCustomColumns(db: AppDatabase) {
  const rows = db
    .prepare(`
      SELECT key, name, column_type, opts_json, scope, sort_order, created_by, created_at
      FROM custom_columns
      ORDER BY sort_order ASC, rowid ASC
    `)
    .all() as unknown as CustomColRow[];

  return rows.map((r) => {
    let opts: string[] = [];
    try {
      const parsed = JSON.parse(r.opts_json || '[]');
      if (Array.isArray(parsed)) {
        opts = parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      opts = [];
    }
    return {
      key: r.key,
      name: r.name,
      columnType: VALID_COL_TYPES.has(r.column_type) ? r.column_type : (opts.length > 0 ? 'dropdown' : 'text'),
      opts,
      scope: VALID_COL_SCOPES.has(r.scope) ? r.scope : 'all',
      createdBy: r.created_by || '',
      createdAt: r.created_at || '',
    };
  });
}

function sanitizeCustomValues(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      clean[k] = String(v);
    }
  }
  return clean;
}

function mapBookingRow(r: Record<string, unknown>) {
  let customValues: Record<string, string> = {};
  try {
    customValues = sanitizeCustomValues(JSON.parse(String(r.custom_values_json || '{}')));
  } catch {
    customValues = {};
  }

  let extraFields: Record<string, string> = {};
  try {
    const rawObj = JSON.parse(String(r.raw_source_json || '{}')) as Record<string, unknown>;
    if (rawObj && typeof rawObj === 'object' && !Array.isArray(rawObj)) {
      for (const [k, v] of Object.entries(rawObj)) {
        if (v !== null && v !== undefined && String(v) !== '') {
          extraFields[k] = String(v);
        }
      }
    }
  } catch {
    extraFields = {};
  }

  const createdAtUtc = String(r.created_at_utc ?? '');
  const bookingTimeUtc = String(r.booking_time_utc ?? '');
  const timelogUtc = String(r.timelog_created_at_utc ?? '');
  const cancelledAtUtc = String(r.cancelled_at_utc ?? '');
  const syncedAt = String(r.synced_at ?? '');
  const auditUpdatedAt = String(r.audit_updated_at ?? '');

  const auditRemarks = String(r.audit_remarks ?? '');
  const statusRemarks = String(r.status_remarks ?? '');
  const generalRemarks = String(r.general_remarks ?? '');
  const legacyRemarks = String(r.remarks ?? '');

  const override = String(r.classification_override ?? '');
  const baseCategory = String(r.cancellation_category ?? 'Unmapped');
  const effectiveCategory = (override || baseCategory) as CategoryName;

  return {
    bookingId: String(r.booking_id ?? ''),
    bookingType: String(r.booking_type ?? ''),
    createdDate: String(r.created_date_raw ?? ''),
    createdAtUtc,
    createdAtIst: createdAtUtc ? formatIstDisplay(createdAtUtc) : String(r.created_date_raw ?? ''),
    createdDateIst: String(r.created_date_ist ?? ''),
    dateParseFlag: String(r.date_parse_flag ?? ''),
    bookingTime: String(r.booking_time ?? ''),
    bookingTimeIst: bookingTimeUtc ? formatIstDisplay(bookingTimeUtc) : String(r.booking_time ?? ''),
    timelogCreatedAt: String(r.timelog_created_at ?? ''),
    timelogCreatedAtIst: timelogUtc ? formatIstDisplay(timelogUtc) : String(r.timelog_created_at ?? ''),
    medium: String(r.medium ?? ''),
    status: String(r.status ?? ''),
    isCancelled: Boolean(r.is_cancelled),
    customerId: String(r.customer_id ?? ''),
    customerName: String(r.customer_name ?? ''),
    customerNumber: String(r.customer_number ?? ''),
    partnerId: String(r.partner_id ?? ''),
    partnerName: String(r.partner_name ?? ''),
    city: String(r.city ?? ''),
    quadrantName: String(r.quadrant_name ?? ''),
    serviceName: String(r.service_name ?? ''),
    serviceAmount: String(r.service_amount_raw ?? ''),
    serviceAmountNum: Number(r.service_amount ?? 0),
    rescheduled: String(r.rescheduled ?? ''),
    cancellationCategory: baseCategory as CategoryName,
    effectiveCategory,
    classificationOverride: (override || '') as '' | 'Partner' | 'Customer' | 'Hoora',
    classificationOverrideReason: String(r.classification_override_reason ?? ''),
    classificationStatus: override ? 'admin_override' : String(r.classification_status ?? 'unmapped_missing'),
    classificationReason: String(r.classification_reason ?? ''),
    cancellationSource: String(r.cancellation_source ?? ''),
    cancellationReason: String(r.cancellation_reason ?? ''),
    cancellationComment: String(r.cancellation_comment ?? ''),
    cancelledBy: String(r.cancelled_by ?? ''),
    cancelledAt: String(r.cancelled_at_raw ?? ''),
    cancelledAtIst: cancelledAtUtc ? formatIstDisplay(cancelledAtUtc) : String(r.cancelled_at_raw ?? ''),
    sourceNoteGroup: String(r.source_note_group ?? 'none'),
    partnerNote: String(r.partner_note ?? ''),
    partnerComment: String(r.partner_comment ?? ''),
    partnerCreatedBy: String(r.partner_created_by ?? ''),
    partnerCreatedAt: String(r.partner_created_at ?? ''),
    partnerSource: String(r.partner_source ?? ''),
    partnerEvidence: String(r.partner_evidence ?? ''),
    customerNote: String(r.customer_note ?? ''),
    customerComment: String(r.customer_comment ?? ''),
    customerCreatedAt: String(r.customer_created_at ?? ''),
    customerCreatedBy: String(r.customer_created_by ?? ''),
    customerSource: String(r.customer_source ?? ''),
    hooraNote: String(r.hoora_note ?? ''),
    hooraComment: String(r.hoora_comment ?? ''),
    hooraCreatedBy: String(r.hoora_created_by ?? ''),
    hooraCreatedAt: String(r.hoora_created_at ?? ''),
    hooraSource: String(r.hoora_source ?? ''),
    extraFields,
    syncedAt,
    syncedAtIst: syncedAt ? formatIstDisplay(syncedAt) : '',
    auditStatus: String(r.audit_status ?? 'Not reviewed'),
    remarks: auditRemarks || generalRemarks || legacyRemarks,
    auditRemarks: auditRemarks || legacyRemarks,
    statusRemarks,
    generalRemarks,
    customValues,
    auditUpdatedBy: String(r.audit_updated_by ?? ''),
    auditUpdatedByName: String(r.audit_updated_by_name ?? ''),
    auditUpdatedAt,
    auditUpdatedAtIst: auditUpdatedAt ? formatIstDisplay(auditUpdatedAt) : '',
    auditVersion: Number(r.audit_version ?? 1),
  };
}

function escapeCsvCell(raw: unknown): string {
  const s = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function createBookingRouter(db: AppDatabase, cache: QueryCache): Router {
  const router = Router();
  const { requireAuth, requireAdmin } = createAuthMiddleware(db);

  router.use(requireAuth);

  router.get('/columns', (_req, res) => {
    res.json({ columns: getCustomColumns(db) });
  });

  // Both Admin and Audit Users can create custom audit columns
  router.post('/columns', (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as {
      name?: string;
      columnType?: string;
      opts?: unknown;
      scope?: string;
    };

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 80) {
      res.status(400).json({ error: 'Column name is required (max 80 characters).' });
      return;
    }

    const opts = Array.isArray(body.opts)
      ? body.opts.map((o) => String(o).trim()).filter(Boolean)
      : [];

    const rawType = typeof body.columnType === 'string' ? body.columnType.trim() : '';
    const columnType: CustomColType = VALID_COL_TYPES.has(rawType as CustomColType)
      ? (rawType as CustomColType)
      : opts.length > 0
        ? 'dropdown'
        : 'text';

    if (columnType === 'dropdown' && opts.length === 0) {
      res.status(400).json({ error: 'Dropdown columns require at least one option.' });
      return;
    }

    const rawScope = typeof body.scope === 'string' ? body.scope.trim() : 'all';
    const scope: CustomColScope = VALID_COL_SCOPES.has(rawScope as CustomColScope)
      ? (rawScope as CustomColScope)
      : 'all';

    const normName = normalizeFieldName(name);
    if (SYSTEM_PROTECTED_COLUMN_NAMES.has(normName)) {
      res.status(400).json({
        error: `'${name}' conflicts with a protected source or system audit column name.`,
      });
      return;
    }

    const existingCols = getCustomColumns(db);
    const duplicate = existingCols.find(
      (c) =>
        normalizeFieldName(c.name) === normName &&
        (c.scope === scope || c.scope === 'all' || scope === 'all'),
    );
    if (duplicate) {
      res.status(409).json({
        error: `A custom column named '${duplicate.name}' already exists in this scope.`,
      });
      return;
    }

    const key = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const maxOrderRow = db.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS m FROM custom_columns`).get() as {
      m: number;
    };
    const now = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(`
        INSERT INTO custom_columns (
          key, name, column_type, opts_json, scope, sort_order, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        key,
        name,
        columnType,
        JSON.stringify(columnType === 'dropdown' ? opts : []),
        scope,
        (maxOrderRow?.m ?? 0) + 1,
        req.user?.email ?? '',
        now,
        now,
      );

      appendAuditHistory(db, {
        bookingId: '',
        userId: req.user?.id ?? null,
        userName: req.user?.name || req.user?.email || '',
        userEmail: req.user?.email ?? '',
        changedField: `custom_column:${name}`,
        previousValue: '',
        newValue: `${columnType} (${scope})`,
        actionType: 'custom_column_create',
        createdAt: now,
      });

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    bumpCacheVersion(db);
    cache.clear();
    res.status(201).json({
      column: {
        key,
        name,
        columnType,
        opts: columnType === 'dropdown' ? opts : [],
        scope,
        createdBy: req.user?.email ?? '',
        createdAt: now,
      },
    });
  });

  // Only Admin can edit or delete custom columns
  router.patch('/columns/:key', requireAdmin, (req: AuthenticatedRequest, res) => {
    const key = String(req.params.key || '').trim();
    const existing = db
      .prepare(`SELECT * FROM custom_columns WHERE key = ?`)
      .get(key) as CustomColRow | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Custom column not found.' });
      return;
    }

    const body = (req.body ?? {}) as {
      name?: string;
      columnType?: string;
      opts?: unknown;
      scope?: string;
    };

    const nextName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : existing.name;
    if (nextName.length > 80) {
      res.status(400).json({ error: 'Column name must be 80 characters or fewer.' });
      return;
    }

    const normName = normalizeFieldName(nextName);
    if (SYSTEM_PROTECTED_COLUMN_NAMES.has(normName)) {
      res.status(400).json({ error: `'${nextName}' conflicts with a protected column name.` });
      return;
    }

    const nextType: CustomColType =
      typeof body.columnType === 'string' && VALID_COL_TYPES.has(body.columnType as CustomColType)
        ? (body.columnType as CustomColType)
        : existing.column_type;

    const nextOpts =
      body.opts !== undefined
        ? Array.isArray(body.opts)
          ? body.opts.map((o) => String(o).trim()).filter(Boolean)
          : []
        : (JSON.parse(existing.opts_json || '[]') as string[]);

    if (nextType === 'dropdown' && nextOpts.length === 0) {
      res.status(400).json({ error: 'Dropdown columns require at least one option.' });
      return;
    }

    const nextScope: CustomColScope =
      typeof body.scope === 'string' && VALID_COL_SCOPES.has(body.scope as CustomColScope)
        ? (body.scope as CustomColScope)
        : existing.scope;

    const duplicate = getCustomColumns(db).find(
      (c) =>
        c.key !== key &&
        normalizeFieldName(c.name) === normName &&
        (c.scope === nextScope || c.scope === 'all' || nextScope === 'all'),
    );
    if (duplicate) {
      res.status(409).json({ error: `Another column named '${duplicate.name}' exists in this scope.` });
      return;
    }

    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(`
        UPDATE custom_columns
        SET name = ?, column_type = ?, opts_json = ?, scope = ?, updated_at = ?
        WHERE key = ?
      `).run(nextName, nextType, JSON.stringify(nextType === 'dropdown' ? nextOpts : []), nextScope, now, key);

      appendAuditHistory(db, {
        bookingId: '',
        userId: req.user?.id ?? null,
        userName: req.user?.name || req.user?.email || '',
        userEmail: req.user?.email ?? '',
        changedField: `custom_column:${nextName}`,
        previousValue: `${existing.name} (${existing.column_type})`,
        newValue: `${nextName} (${nextType})`,
        actionType: 'custom_column_update',
        createdAt: now,
      });
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    bumpCacheVersion(db);
    cache.clear();
    res.json({
      column: {
        key,
        name: nextName,
        columnType: nextType,
        opts: nextType === 'dropdown' ? nextOpts : [],
        scope: nextScope,
        createdBy: existing.created_by,
        createdAt: existing.created_at,
      },
    });
  });

  router.delete('/columns/:key', requireAdmin, (req: AuthenticatedRequest, res) => {
    const key = String(req.params.key || '').trim();
    const existing = db
      .prepare(`SELECT key, name FROM custom_columns WHERE key = ?`)
      .get(key) as { key: string; name: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Custom column not found.' });
      return;
    }

    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(`DELETE FROM custom_columns WHERE key = ?`).run(key);
      appendAuditHistory(db, {
        bookingId: '',
        userId: req.user?.id ?? null,
        userName: req.user?.name || req.user?.email || '',
        userEmail: req.user?.email ?? '',
        changedField: `custom_column:${existing.name}`,
        previousValue: existing.name,
        newValue: '[DELETED]',
        actionType: 'custom_column_delete',
        createdAt: now,
      });
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    bumpCacheVersion(db);
    cache.clear();
    res.json({ ok: true, key });
  });

  // Admin-only CSV export across ALL filtered records
  router.get('/bookings/export', requireAdmin, (req, res) => {
    const params = parseFilterParams(req.query as Record<string, unknown>);
    const where = buildWhereClause(params);
    const customCols = getCustomColumns(db);

    const rows = db
      .prepare(`
        SELECT
          b.*,
          COALESCE(a.audit_status, 'Not reviewed') AS audit_status,
          COALESCE(a.remarks, '') AS remarks,
          COALESCE(a.audit_remarks, '') AS audit_remarks,
          COALESCE(a.status_remarks, '') AS status_remarks,
          COALESCE(a.general_remarks, '') AS general_remarks,
          COALESCE(a.custom_values_json, '{}') AS custom_values_json,
          COALESCE(a.classification_override, '') AS classification_override,
          COALESCE(a.classification_override_reason, '') AS classification_override_reason,
          COALESCE(a.updated_by, '') AS audit_updated_by,
          COALESCE(a.updated_by_name, '') AS audit_updated_by_name,
          COALESCE(a.updated_at, '') AS audit_updated_at,
          COALESCE(a.version, 1) AS audit_version
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${where.sql}
        ORDER BY (b.created_at_ms IS NULL) ASC, b.created_at_ms DESC, b.booking_id ASC
      `)
      .all(...where.values) as unknown as Array<Record<string, unknown>>;

    const seenIds = new Set<string>();
    const mappedRows = rows
      .map(mapBookingRow)
      .filter((item) => {
        if (!item.bookingId || seenIds.has(item.bookingId)) return false;
        seenIds.add(item.bookingId);
        return true;
      });

    const headers = [
      'Booking ID',
      'Category',
      'Cancellation Source',
      'Cancellation Reason',
      'Cancellation Comment',
      'Cancelled By',
      'Cancelled At (IST)',
      'Note Group',
      'Booking Type',
      'Created At (IST)',
      'Service Date & Time (IST)',
      'Original Created At (IST)',
      'Booking Medium',
      'Booking Status',
      'Customer ID',
      'Customer Name',
      'Customer Number',
      'Partner ID',
      'Partner Name',
      'City',
      'Quadrant',
      'Service Name',
      'Service Amount',
      'Audit Status',
      'Audit Remarks',
      'Status Remarks',
      'General Remarks',
      'Audit Updated By',
      'Audit Updated At (IST)',
      ...customCols.map((c) => c.name),
    ];

    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const r of mappedRows) {
      const cells: unknown[] = [
        r.bookingId,
        r.effectiveCategory,
        r.cancellationSource,
        r.cancellationReason,
        r.cancellationComment,
        r.cancelledBy,
        r.cancelledAtIst,
        r.sourceNoteGroup,
        r.bookingType,
        r.createdAtIst,
        r.bookingTimeIst,
        r.timelogCreatedAtIst,
        r.medium,
        r.status,
        r.customerId,
        r.customerName,
        r.customerNumber,
        r.partnerId,
        r.partnerName,
        r.city,
        r.quadrantName,
        r.serviceName,
        r.serviceAmount,
        r.auditStatus,
        r.auditRemarks,
        r.statusRemarks,
        r.generalRemarks,
        r.auditUpdatedByName || r.auditUpdatedBy,
        r.auditUpdatedAtIst,
        ...customCols.map((c) => r.customValues[c.key] ?? ''),
      ];
      lines.push(cells.map(escapeCsvCell).join(','));
    }

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const filename = `hoora-cancellations-${params.view.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csvContent);
  });

  router.get('/bookings', (req: AuthenticatedRequest, res) => {
    const params = parseFilterParams(req.query as Record<string, unknown>);
    if (params.view === 'Unmapped' && req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Only Admin can inspect unmapped records.' });
      return;
    }

    const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(String(req.query.pageSize ?? '25'), 10) || 25));
    const offset = (page - 1) * pageSize;

    const cacheKey = `bookings:${getCacheVersion(db)}:${JSON.stringify({ ...params, page, pageSize })}`;
    const cached = cache.get<Record<string, unknown>>(cacheKey);
    if (cached) {
      res.json({ ...cached, cacheHit: true });
      return;
    }

    const where = buildWhereClause(params);
    const countRow = db
      .prepare(`
        SELECT COUNT(DISTINCT b.booking_id) AS total
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${where.sql}
      `)
      .get(...where.values) as { total: number };

    const total = Number(countRow?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const safeOffset = (safePage - 1) * pageSize;

    const dataRows = db
      .prepare(`
        SELECT
          b.*,
          COALESCE(a.audit_status, 'Not reviewed') AS audit_status,
          COALESCE(a.remarks, '') AS remarks,
          COALESCE(a.audit_remarks, '') AS audit_remarks,
          COALESCE(a.status_remarks, '') AS status_remarks,
          COALESCE(a.general_remarks, '') AS general_remarks,
          COALESCE(a.custom_values_json, '{}') AS custom_values_json,
          COALESCE(a.classification_override, '') AS classification_override,
          COALESCE(a.classification_override_reason, '') AS classification_override_reason,
          COALESCE(a.updated_by, '') AS audit_updated_by,
          COALESCE(a.updated_by_name, '') AS audit_updated_by_name,
          COALESCE(a.updated_at, '') AS audit_updated_at,
          COALESCE(a.version, 1) AS audit_version
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${where.sql}
        ORDER BY (b.created_at_ms IS NULL) ASC, b.created_at_ms DESC, b.booking_id ASC
        LIMIT ? OFFSET ?
      `)
      .all(...where.values, pageSize, safeOffset) as unknown as Array<Record<string, unknown>>;

    const items = dataRows.map(mapBookingRow);

    const filterOptions = {
      cities: (
        db.prepare(`SELECT DISTINCT city FROM bookings WHERE city != '' ORDER BY city ASC`).all() as Array<{
          city: string;
        }>
      ).map((x) => x.city),
      services: (
        db
          .prepare(`SELECT DISTINCT service_name FROM bookings WHERE service_name != '' ORDER BY service_name ASC`)
          .all() as Array<{ service_name: string }>
      ).map((x) => x.service_name),
      bookingTypes: (
        db
          .prepare(`SELECT DISTINCT booking_type FROM bookings WHERE booking_type != '' ORDER BY booking_type ASC`)
          .all() as Array<{ booking_type: string }>
      ).map((x) => x.booking_type),
      mediums: (
        db.prepare(`SELECT DISTINCT medium FROM bookings WHERE medium != '' ORDER BY medium ASC`).all() as Array<{
          medium: string;
        }>
      ).map((x) => x.medium),
      bookingStatuses: (
        db.prepare(`SELECT DISTINCT status FROM bookings WHERE status != '' ORDER BY status ASC`).all() as Array<{
          status: string;
        }>
      ).map((x) => x.status),
      cancellationSources: (
        db
          .prepare(
            `SELECT DISTINCT cancellation_source FROM bookings WHERE cancellation_source != '' ORDER BY cancellation_source ASC`,
          )
          .all() as Array<{ cancellation_source: string }>
      ).map((x) => x.cancellation_source),
      statuses: ['Not reviewed', 'Correct', 'Incorrect', 'Needs review'],
    };

    const payload = {
      items,
      total,
      page: safePage,
      pageSize,
      totalPages,
      filterOptions,
    };

    cache.set(cacheKey, payload);
    res.json({ ...payload, cacheHit: false });
  });

  router.get('/summary', (req: AuthenticatedRequest, res) => {
    const params = parseFilterParams(req.query as Record<string, unknown>);
    if (params.view === 'Unmapped' && req.user?.role !== 'admin') {
      res.status(403).json({ error: 'Only Admin can inspect unmapped summary.' });
      return;
    }

    const isAdmin = req.user?.role === 'admin';
    const cacheKey = `summary:${getCacheVersion(db)}:${isAdmin ? 'admin' : 'user'}:${JSON.stringify(params)}`;
    const cached = cache.get<Record<string, unknown>>(cacheKey);
    if (cached) {
      res.json({ ...cached, cacheHit: true });
      return;
    }

    // Reconciled category counts across the active filters (skipView=true)
    const baseWhere = buildWhereClause(params, { skipView: true });
    const categoryWhere = buildWhereClause(params);

    const kpiRow = db
      .prepare(`
        SELECT
          COUNT(DISTINCT b.booking_id) AS cancelledBookings,
          COALESCE(SUM(b.service_amount), 0) AS cancelledValue,
          SUM(CASE WHEN COALESCE(a.audit_status, 'Not reviewed') IN ('Correct', 'Incorrect') THEN 1 ELSE 0 END) AS auditCompleted
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${categoryWhere.sql}
      `)
      .get(...categoryWhere.values) as {
      cancelledBookings: number;
      cancelledValue: number;
      auditCompleted: number;
    };

    const allTotalWhere = buildWhereClause(params, { skipView: true, includeNonCancelled: true });
    const totalAllRow = db
      .prepare(`
        SELECT COUNT(DISTINCT b.booking_id) AS totalBookings
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${allTotalWhere.sql}
      `)
      .get(...allTotalWhere.values) as { totalBookings: number };

    const reconciliationRow = db
      .prepare(`
        SELECT
          COUNT(DISTINCT b.booking_id) AS totalUniqueCancelled,
          COUNT(DISTINCT CASE WHEN ${EFFECTIVE_CATEGORY_SQL} = 'Partner' THEN b.booking_id END) AS partnerCount,
          COUNT(DISTINCT CASE WHEN ${EFFECTIVE_CATEGORY_SQL} = 'Customer' THEN b.booking_id END) AS customerCount,
          COUNT(DISTINCT CASE WHEN ${EFFECTIVE_CATEGORY_SQL} = 'Hoora' THEN b.booking_id END) AS hooraCount,
          COUNT(DISTINCT CASE WHEN ${EFFECTIVE_CATEGORY_SQL} = 'Unmapped' THEN b.booking_id END) AS unmappedCount
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${baseWhere.sql}
      `)
      .get(...baseWhere.values) as {
      totalUniqueCancelled: number;
      partnerCount: number;
      customerCount: number;
      hooraCount: number;
      unmappedCount: number;
    };

    const partnerCount = Number(reconciliationRow?.partnerCount ?? 0);
    const customerCount = Number(reconciliationRow?.customerCount ?? 0);
    const hooraCount = Number(reconciliationRow?.hooraCount ?? 0);
    const unmappedCount = Number(reconciliationRow?.unmappedCount ?? 0);
    const totalUniqueCancelled = Number(reconciliationRow?.totalUniqueCancelled ?? 0);
    const sumOfCategories = partnerCount + customerCount + hooraCount + unmappedCount;

    const byDate = db
      .prepare(`
        SELECT
          CASE WHEN b.created_date_ist != '' THEN b.created_date_ist ELSE 'Unspecified' END AS label,
          COUNT(DISTINCT b.booking_id) AS count
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${categoryWhere.sql}
        GROUP BY label
        ORDER BY count DESC, label DESC
        LIMIT 5
      `)
      .all(...categoryWhere.values) as unknown as Array<{ label: string; count: number }>;

    const byCity = db
      .prepare(`
        SELECT
          CASE WHEN b.city != '' THEN b.city ELSE 'Unspecified' END AS label,
          COUNT(DISTINCT b.booking_id) AS count
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${categoryWhere.sql}
        GROUP BY label
        ORDER BY count DESC, label ASC
        LIMIT 5
      `)
      .all(...categoryWhere.values) as unknown as Array<{ label: string; count: number }>;

    const byService = db
      .prepare(`
        SELECT
          CASE WHEN b.service_name != '' THEN b.service_name ELSE 'Unspecified' END AS label,
          COUNT(DISTINCT b.booking_id) AS count
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${categoryWhere.sql}
        GROUP BY label
        ORDER BY count DESC, label ASC
        LIMIT 5
      `)
      .all(...categoryWhere.values) as unknown as Array<{ label: string; count: number }>;

    const totalBookings = Number(totalAllRow?.totalBookings ?? 0);
    const cancelledBookings = Number(kpiRow?.cancelledBookings ?? 0);
    const cancelledValue = Number(kpiRow?.cancelledValue ?? 0);
    const auditCompleted = Number(kpiRow?.auditCompleted ?? 0);

    const payload = {
      navCounts: {
        Dashboard: totalUniqueCancelled,
        Partner: partnerCount,
        Customer: customerCount,
        Hoora: hooraCount,
        Unmapped: isAdmin ? unmappedCount : 0,
      },
      kpis: {
        totalBookings,
        cancelledBookings,
        cancelledValue,
        auditCompleted,
        pendingAudit: Math.max(0, cancelledBookings - auditCompleted),
        cancellationShare: totalBookings > 0 ? (100 * totalUniqueCancelled) / totalBookings : null,
        partnerCount,
        customerCount,
        hooraCount,
        unmappedCount: isAdmin ? unmappedCount : 0,
      },
      reconciliation: {
        totalUniqueCancelled,
        partnerCount,
        customerCount,
        hooraCount,
        unmappedCount: isAdmin ? unmappedCount : 0,
        sumOfCategories,
        reconciled: sumOfCategories === totalUniqueCancelled,
        overlapCount: Math.max(0, sumOfCategories - totalUniqueCancelled),
      },
      charts: {
        byDate,
        byCity,
        byService,
      },
    };

    cache.set(cacheKey, payload);
    res.json({ ...payload, cacheHit: false });
  });

  // Both Admin and Audit Users can update audit status, remarks, and custom column values
  router.patch('/bookings/:bookingId/audit', (req: AuthenticatedRequest, res) => {
    const bookingId = String(req.params.bookingId || '').trim();
    const bookingExists = db.prepare(`SELECT booking_id FROM bookings WHERE booking_id = ?`).get(bookingId);
    if (!bookingExists) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const existing = db
      .prepare(`
        SELECT audit_status, remarks, audit_remarks, status_remarks, general_remarks, custom_values_json, version, updated_at
        FROM booking_audits
        WHERE booking_id = ?
      `)
      .get(bookingId) as
      | {
          audit_status: string;
          remarks: string;
          audit_remarks: string;
          status_remarks: string;
          general_remarks: string;
          custom_values_json: string;
          version: number;
          updated_at: string;
        }
      | undefined;

    const body = (req.body ?? {}) as {
      auditStatus?: string;
      remarks?: string;
      auditRemarks?: string;
      statusRemarks?: string;
      generalRemarks?: string;
      customValues?: Record<string, unknown>;
      expectedVersion?: number;
    };

    const currentVersion = existing?.version ?? 1;
    if (
      body.expectedVersion !== undefined &&
      existing &&
      Number.isInteger(body.expectedVersion) &&
      body.expectedVersion < currentVersion
    ) {
      res.status(409).json({
        error: 'This booking was updated by another user. Refreshing latest audit values.',
        currentVersion,
        latest: {
          auditStatus: existing.audit_status,
          auditRemarks: existing.audit_remarks || existing.remarks,
          statusRemarks: existing.status_remarks,
          generalRemarks: existing.general_remarks,
          customValues: sanitizeCustomValues(JSON.parse(existing.custom_values_json || '{}')),
        },
      });
      return;
    }

    if (body.auditStatus !== undefined && !VALID_STATUSES.has(body.auditStatus)) {
      res.status(400).json({ error: `Invalid audit status '${body.auditStatus}'.` });
      return;
    }

    const prevStatus = existing?.audit_status ?? 'Not reviewed';
    const prevAuditRemarks = existing ? existing.audit_remarks || existing.remarks : '';
    const prevStatusRemarks = existing?.status_remarks ?? '';
    const prevGeneralRemarks = existing?.general_remarks ?? '';

    const nextStatus = body.auditStatus !== undefined ? body.auditStatus : prevStatus;
    const nextAuditRemarks =
      typeof body.auditRemarks === 'string'
        ? body.auditRemarks
        : typeof body.remarks === 'string'
          ? body.remarks
          : prevAuditRemarks;
    const nextStatusRemarks =
      typeof body.statusRemarks === 'string' ? body.statusRemarks : prevStatusRemarks;
    const nextGeneralRemarks =
      typeof body.generalRemarks === 'string' ? body.generalRemarks : prevGeneralRemarks;

    let currentCustom: Record<string, string> = {};
    try {
      currentCustom = sanitizeCustomValues(JSON.parse(existing?.custom_values_json || '{}'));
    } catch {
      currentCustom = {};
    }

    const customCols = getCustomColumns(db);
    const colMap = new Map(customCols.map((c) => [c.key, c]));
    const changedCustomEntries: Array<{ colKey: string; colName: string; prev: string; next: string }> = [];

    if (body.customValues && typeof body.customValues === 'object' && !Array.isArray(body.customValues)) {
      const incoming = sanitizeCustomValues(body.customValues);
      for (const [colKey, nextValRaw] of Object.entries(incoming)) {
        const colDef = colMap.get(colKey);
        if (!colDef) {
          res.status(400).json({ error: `Unknown custom column '${colKey}'.` });
          return;
        }
        const trimmedVal = nextValRaw.trim();
        if (trimmedVal !== '') {
          if (colDef.columnType === 'number' && !Number.isFinite(Number(trimmedVal))) {
            res.status(400).json({ error: `'${colDef.name}' must be a valid number.` });
            return;
          }
          if (colDef.columnType === 'boolean' && !['true', 'false'].includes(trimmedVal.toLowerCase())) {
            res.status(400).json({ error: `'${colDef.name}' must be true or false.` });
            return;
          }
          if (colDef.columnType === 'dropdown' && !colDef.opts.includes(trimmedVal)) {
            res.status(400).json({ error: `'${trimmedVal}' is not a valid option for '${colDef.name}'.` });
            return;
          }
        }
        const prevVal = currentCustom[colKey] ?? '';
        const normalizedVal =
          colDef.columnType === 'boolean' && trimmedVal !== '' ? trimmedVal.toLowerCase() : nextValRaw;
        if (prevVal !== normalizedVal) {
          changedCustomEntries.push({ colKey, colName: colDef.name, prev: prevVal, next: normalizedVal });
          currentCustom[colKey] = normalizedVal;
        }
      }
    }

    const now = new Date().toISOString();
    const userId = req.user?.id ?? null;
    const userEmail = req.user?.email ?? '';
    const userName = req.user?.name || userEmail;
    const nextVersion = currentVersion + 1;

    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(`
        INSERT INTO booking_audits (
          booking_id, audit_status, remarks, audit_remarks, status_remarks, general_remarks,
          custom_values_json, updated_by, updated_by_id, updated_by_name, updated_at, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(booking_id) DO UPDATE SET
          audit_status = excluded.audit_status,
          remarks = excluded.remarks,
          audit_remarks = excluded.audit_remarks,
          status_remarks = excluded.status_remarks,
          general_remarks = excluded.general_remarks,
          custom_values_json = excluded.custom_values_json,
          updated_by = excluded.updated_by,
          updated_by_id = excluded.updated_by_id,
          updated_by_name = excluded.updated_by_name,
          updated_at = excluded.updated_at,
          version = excluded.version
      `).run(
        bookingId,
        nextStatus,
        nextAuditRemarks,
        nextAuditRemarks,
        nextStatusRemarks,
        nextGeneralRemarks,
        JSON.stringify(currentCustom),
        userEmail,
        userId,
        userName,
        now,
        nextVersion,
      );

      const upsertCustomVal = db.prepare(`
        INSERT INTO custom_column_values (booking_id, column_key, value, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(booking_id, column_key) DO UPDATE SET
          value = excluded.value,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at
      `);

      for (const ch of changedCustomEntries) {
        upsertCustomVal.run(bookingId, ch.colKey, ch.next, userEmail, now);
        appendAuditHistory(db, {
          bookingId,
          userId,
          userName,
          userEmail,
          changedField: `custom:${ch.colName}`,
          previousValue: ch.prev,
          newValue: ch.next,
          actionType: 'custom_value_update',
          createdAt: now,
        });
      }

      if (nextStatus !== prevStatus) {
        appendAuditHistory(db, {
          bookingId,
          userId,
          userName,
          userEmail,
          changedField: 'auditStatus',
          previousValue: prevStatus,
          newValue: nextStatus,
          actionType: 'audit_status_update',
          createdAt: now,
        });
      }
      if (nextAuditRemarks !== prevAuditRemarks) {
        appendAuditHistory(db, {
          bookingId,
          userId,
          userName,
          userEmail,
          changedField: 'auditRemarks',
          previousValue: prevAuditRemarks,
          newValue: nextAuditRemarks,
          actionType: 'audit_remarks_update',
          createdAt: now,
        });
      }
      if (nextStatusRemarks !== prevStatusRemarks) {
        appendAuditHistory(db, {
          bookingId,
          userId,
          userName,
          userEmail,
          changedField: 'statusRemarks',
          previousValue: prevStatusRemarks,
          newValue: nextStatusRemarks,
          actionType: 'status_remarks_update',
          createdAt: now,
        });
      }
      if (nextGeneralRemarks !== prevGeneralRemarks) {
        appendAuditHistory(db, {
          bookingId,
          userId,
          userName,
          userEmail,
          changedField: 'generalRemarks',
          previousValue: prevGeneralRemarks,
          newValue: nextGeneralRemarks,
          actionType: 'general_remarks_update',
          createdAt: now,
        });
      }

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    bumpCacheVersion(db);
    cache.clear();

    res.json({
      bookingId,
      auditStatus: nextStatus,
      remarks: nextAuditRemarks,
      auditRemarks: nextAuditRemarks,
      statusRemarks: nextStatusRemarks,
      generalRemarks: nextGeneralRemarks,
      customValues: currentCustom,
      updatedBy: userEmail,
      updatedByName: userName,
      updatedAt: now,
      updatedAtIst: formatIstDisplay(now),
      auditVersion: nextVersion,
    });
  });

  // Admin-only classification verification / override for Unmapped or misclassified records
  router.patch('/bookings/:bookingId/classification', requireAdmin, (req: AuthenticatedRequest, res) => {
    const bookingId = String(req.params.bookingId || '').trim();
    const booking = db
      .prepare(`SELECT booking_id, cancellation_category FROM bookings WHERE booking_id = ?`)
      .get(bookingId) as { booking_id: string; cancellation_category: CategoryName } | undefined;

    if (!booking) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const body = (req.body ?? {}) as { category?: string; reason?: string };
    const category = typeof body.category === 'string' ? body.category.trim() : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

    if (category !== '' && !new Set(['Partner', 'Customer', 'Hoora']).has(category)) {
      res.status(400).json({ error: 'Category must be Partner, Customer, Hoora, or empty to clear override.' });
      return;
    }

    const existing = db
      .prepare(`SELECT classification_override FROM booking_audits WHERE booking_id = ?`)
      .get(bookingId) as { classification_override: string } | undefined;
    const prevCategory = existing?.classification_override || booking.cancellation_category;

    const now = new Date().toISOString();
    const userId = req.user?.id ?? null;
    const userEmail = req.user?.email ?? '';
    const userName = req.user?.name || userEmail;

    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(`
        INSERT INTO booking_audits (
          booking_id, classification_override, classification_override_reason,
          classification_override_by, classification_override_at,
          updated_by, updated_by_id, updated_by_name, updated_at, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 2)
        ON CONFLICT(booking_id) DO UPDATE SET
          classification_override = excluded.classification_override,
          classification_override_reason = excluded.classification_override_reason,
          classification_override_by = excluded.classification_override_by,
          classification_override_at = excluded.classification_override_at,
          updated_by = excluded.updated_by,
          updated_by_id = excluded.updated_by_id,
          updated_by_name = excluded.updated_by_name,
          updated_at = excluded.updated_at,
          version = booking_audits.version + 1
      `).run(bookingId, category, reason, userEmail, now, userEmail, userId, userName, now);

      if (category) {
        db.prepare(`
          UPDATE sync_flagged_records
          SET resolved = 1, resolved_by = ?, resolved_at = ?
          WHERE booking_id = ? AND resolved = 0 AND issue_type IN ('unmapped_source', 'conflicting_sources')
        `).run(userEmail, now, bookingId);
      }

      appendAuditHistory(db, {
        bookingId,
        userId,
        userName,
        userEmail,
        changedField: 'cancellationCategory',
        previousValue: prevCategory,
        newValue: category || booking.cancellation_category,
        actionType: 'classification_override',
        createdAt: now,
      });

      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    bumpCacheVersion(db);
    cache.clear();
    res.json({
      bookingId,
      classificationOverride: category,
      effectiveCategory: category || booking.cancellation_category,
      reason,
      updatedBy: userEmail,
      updatedAt: now,
    });
  });

  router.get('/bookings/:bookingId/history', (req, res) => {
    const bookingId = String(req.params.bookingId || '').trim();
    const rows = db
      .prepare(`
        SELECT id, booking_id, user_id, user_name, user_email, changed_field, previous_value, new_value, action_type, created_at
        FROM audit_history
        WHERE booking_id = ?
        ORDER BY created_at DESC, id DESC
        LIMIT 100
      `)
      .all(bookingId) as unknown as Array<Record<string, unknown>>;

    res.json({
      history: rows.map((r) => ({
        id: Number(r.id),
        bookingId: String(r.booking_id ?? ''),
        userId: r.user_id !== null && r.user_id !== undefined ? Number(r.user_id) : null,
        userName: String(r.user_name ?? ''),
        userEmail: String(r.user_email ?? ''),
        changedField: String(r.changed_field ?? ''),
        previousValue: String(r.previous_value ?? ''),
        newValue: String(r.new_value ?? ''),
        actionType: String(r.action_type ?? ''),
        createdAt: String(r.created_at ?? ''),
        createdAtIst: formatIstDisplay(String(r.created_at ?? '')),
      })),
    });
  });

  router.get('/audit-history', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(`
        SELECT id, booking_id, user_id, user_name, user_email, changed_field, previous_value, new_value, action_type, created_at
        FROM audit_history
        ORDER BY created_at DESC, id DESC
        LIMIT 200
      `)
      .all() as unknown as Array<Record<string, unknown>>;

    res.json({
      history: rows.map((r) => ({
        id: Number(r.id),
        bookingId: String(r.booking_id ?? ''),
        userId: r.user_id !== null && r.user_id !== undefined ? Number(r.user_id) : null,
        userName: String(r.user_name ?? ''),
        userEmail: String(r.user_email ?? ''),
        changedField: String(r.changed_field ?? ''),
        previousValue: String(r.previous_value ?? ''),
        newValue: String(r.new_value ?? ''),
        actionType: String(r.action_type ?? ''),
        createdAt: String(r.created_at ?? ''),
        createdAtIst: formatIstDisplay(String(r.created_at ?? '')),
      })),
    });
  });

  return router;
}
