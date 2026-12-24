import { Router } from 'express';
import { createAuthMiddleware, type AuthenticatedRequest } from '../auth.ts';
import type { QueryCache } from '../cache.ts';
import { bumpCacheVersion, getCacheVersion, type AppDatabase } from '../db.ts';

type ViewName = 'Partner' | 'Customer' | 'Hoora';

const VALID_VIEWS = new Set<ViewName>(['Partner', 'Customer', 'Hoora']);
const VALID_STATUSES = new Set(['Not reviewed', 'Correct', 'Incorrect', 'Needs review']);

interface FilterParams {
  view: ViewName;
  city: string;
  bookingType: string;
  medium: string;
  status: string;
  from: string;
  to: string;
  q: string;
}

function parseFilterParams(query: Record<string, unknown>): FilterParams {
  const rawView = String(query.view ?? 'Partner');
  const view: ViewName = VALID_VIEWS.has(rawView as ViewName) ? (rawView as ViewName) : 'Partner';
  return {
    view,
    city: String(query.city ?? '').trim(),
    bookingType: String(query.bookingType ?? '').trim(),
    medium: String(query.medium ?? '').trim(),
    status: String(query.status ?? '').trim(),
    from: String(query.from ?? '').trim(),
    to: String(query.to ?? '').trim(),
    q: String(query.q ?? '').trim(),
  };
}

function buildWhereClause(
  params: FilterParams,
  options?: { overrideView?: ViewName; skipView?: boolean },
): { sql: string; values: Array<string | number> } {
  const clauses: string[] = [];
  const values: Array<string | number> = [];

  if (!options?.skipView) {
    const view = options?.overrideView ?? params.view;
    if (view === 'Partner') clauses.push('b.has_partner = 1');
    else if (view === 'Customer') clauses.push('b.has_customer = 1');
    else clauses.push('b.has_hoora = 1');
  }

  if (params.city) {
    clauses.push('b.city = ?');
    values.push(params.city);
  }
  if (params.bookingType) {
    clauses.push('b.booking_type = ?');
    values.push(params.bookingType);
  }
  if (params.medium) {
    clauses.push('b.medium = ?');
    values.push(params.medium);
  }
  if (params.status) {
    clauses.push("COALESCE(a.audit_status, 'Not reviewed') = ?");
    values.push(params.status);
  }
  if (params.from) {
    clauses.push('b.created_date >= ?');
    values.push(params.from);
  }
  if (params.to) {
    clauses.push('b.created_date <= ?');
    values.push(params.to);
  }
  if (params.q) {
    const pattern = `%${params.q.toLowerCase()}%`;
    clauses.push(`(
      LOWER(b.booking_id) LIKE ? OR
      LOWER(b.service_name) LIKE ? OR
      LOWER(b.city) LIKE ? OR
      LOWER(b.customer_id) LIKE ? OR
      LOWER(b.partner_note) LIKE ? OR
      LOWER(b.partner_comment) LIKE ? OR
      LOWER(b.customer_note) LIKE ? OR
      LOWER(b.customer_comment) LIKE ? OR
      LOWER(b.hoora_note) LIKE ? OR
      LOWER(b.hoora_comment) LIKE ? OR
      LOWER(COALESCE(a.remarks, '')) LIKE ?
    )`);
    for (let i = 0; i < 11; i++) values.push(pattern);
  }

  return {
    sql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    values,
  };
}

interface CustomColRow {
  key: string;
  name: string;
  opts_json: string;
  sort_order: number;
}

function getCustomColumns(db: AppDatabase) {
  const rows = db
    .prepare(`SELECT key, name, opts_json, sort_order FROM custom_columns ORDER BY sort_order ASC, rowid ASC`)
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
    return { key: r.key, name: r.name, opts };
  });
}

function sanitizeCustomValues(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string') clean[k] = v;
  }
  return clean;
}

export function createBookingRouter(db: AppDatabase, cache: QueryCache): Router {
  const router = Router();
  const { requireAuth, requireAdmin } = createAuthMiddleware(db);

  router.use(requireAuth);

  router.get('/columns', (_req, res) => {
    res.json({ columns: getCustomColumns(db) });
  });

  router.post('/columns', requireAdmin, (req: AuthenticatedRequest, res) => {
    const body = (req.body ?? {}) as { name?: string; opts?: unknown };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 80) {
      res.status(400).json({ error: 'Column name is required (max 80 characters).' });
      return;
    }

    const opts = Array.isArray(body.opts)
      ? body.opts.map((o) => String(o).trim()).filter(Boolean)
      : [];
    const key = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const maxOrderRow = db.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS m FROM custom_columns`).get() as {
      m: number;
    };
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO custom_columns (key, name, opts_json, sort_order, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(key, name, JSON.stringify(opts), (maxOrderRow?.m ?? 0) + 1, req.user?.email ?? '', now);

    bumpCacheVersion(db);
    cache.clear();
    res.status(201).json({ column: { key, name, opts } });
  });

  router.delete('/columns/:key', requireAdmin, (req, res) => {
    const key = String(req.params.key || '').trim();
    const existing = db.prepare(`SELECT key FROM custom_columns WHERE key = ?`).get(key);
    if (!existing) {
      res.status(404).json({ error: 'Custom column not found.' });
      return;
    }
    db.prepare(`DELETE FROM custom_columns WHERE key = ?`).run(key);
    bumpCacheVersion(db);
    cache.clear();
    res.json({ ok: true, key });
  });

  router.get('/bookings', (req, res) => {
    const params = parseFilterParams(req.query as Record<string, unknown>);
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
        SELECT COUNT(*) AS total
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${where.sql}
      `)
      .get(...where.values) as { total: number };

    const total = Number(countRow?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const dataRows = db
      .prepare(`
        SELECT
          b.*,
          COALESCE(a.audit_status, 'Not reviewed') AS audit_status,
          COALESCE(a.remarks, '') AS remarks,
          COALESCE(a.custom_values_json, '{}') AS custom_values_json,
          COALESCE(a.updated_by, '') AS audit_updated_by,
          COALESCE(a.updated_at, '') AS audit_updated_at
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${where.sql}
        ORDER BY b.created_date DESC, b.created_date_raw DESC, b.booking_id ASC
        LIMIT ? OFFSET ?
      `)
      .all(...where.values, pageSize, offset) as unknown as Array<Record<string, unknown>>;

    const items = dataRows.map((r) => {
      let customValues: Record<string, string> = {};
      try {
        customValues = sanitizeCustomValues(JSON.parse(String(r.custom_values_json || '{}')));
      } catch {
        customValues = {};
      }

      return {
        bookingId: String(r.booking_id ?? ''),
        bookingType: String(r.booking_type ?? ''),
        createdDate: String(r.created_date_raw ?? ''),
        bookingTime: String(r.booking_time ?? ''),
        timelogCreatedAt: String(r.timelog_created_at ?? ''),
        medium: String(r.medium ?? ''),
        status: String(r.status ?? ''),
        customerId: String(r.customer_id ?? ''),
        city: String(r.city ?? ''),
        quadrantName: String(r.quadrant_name ?? ''),
        serviceName: String(r.service_name ?? ''),
        serviceAmount: String(r.service_amount_raw ?? ''),
        rescheduled: String(r.rescheduled ?? ''),
        partnerNote: String(r.partner_note ?? ''),
        partnerComment: String(r.partner_comment ?? ''),
        partnerCreatedBy: String(r.partner_created_by ?? ''),
        partnerCreatedAt: String(r.partner_created_at ?? ''),
        partnerSource: String(r.partner_source ?? ''),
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
        auditStatus: String(r.audit_status ?? 'Not reviewed'),
        remarks: String(r.remarks ?? ''),
        customValues,
        auditUpdatedBy: String(r.audit_updated_by ?? ''),
        auditUpdatedAt: String(r.audit_updated_at ?? ''),
      };
    });

    const filterOptions = {
      cities: (
        db.prepare(`SELECT DISTINCT city FROM bookings WHERE city != '' ORDER BY city ASC`).all() as Array<{
          city: string;
        }>
      ).map((x) => x.city),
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
      statuses: ['Not reviewed', 'Correct', 'Incorrect', 'Needs review'],
    };

    const payload = {
      items,
      total,
      page,
      pageSize,
      totalPages,
      filterOptions,
    };

    cache.set(cacheKey, payload);
    res.json({ ...payload, cacheHit: false });
  });

  router.get('/summary', (req, res) => {
    const params = parseFilterParams(req.query as Record<string, unknown>);
    const cacheKey = `summary:${getCacheVersion(db)}:${JSON.stringify(params)}`;
    const cached = cache.get<Record<string, unknown>>(cacheKey);
    if (cached) {
      res.json({ ...cached, cacheHit: true });
      return;
    }

    const where = buildWhereClause(params);
    const kpiRow = db
      .prepare(`
        SELECT
          COUNT(*) AS totalBookings,
          SUM(CASE WHEN b.is_cancelled = 1 THEN 1 ELSE 0 END) AS cancelledBookings,
          COALESCE(SUM(CASE WHEN b.is_cancelled = 1 THEN b.service_amount ELSE 0 END), 0) AS cancelledValue,
          SUM(CASE WHEN b.is_cancelled = 1 AND COALESCE(a.audit_status, 'Not reviewed') IN ('Correct', 'Incorrect') THEN 1 ELSE 0 END) AS auditCompleted
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${where.sql}
      `)
      .get(...where.values) as {
      totalBookings: number;
      cancelledBookings: number;
      cancelledValue: number;
      auditCompleted: number;
    };

    const navRow = db
      .prepare(`
        SELECT
          SUM(has_partner) AS Partner,
          SUM(has_customer) AS Customer,
          SUM(has_hoora) AS Hoora
        FROM bookings
      `)
      .get() as { Partner: number | null; Customer: number | null; Hoora: number | null };

    const countCancelledForView = (targetView: ViewName): number => {
      const vw = buildWhereClause(params, { overrideView: targetView });
      const extra = vw.sql ? `${vw.sql} AND b.is_cancelled = 1` : 'WHERE b.is_cancelled = 1';
      const row = db
        .prepare(`
          SELECT COUNT(DISTINCT b.booking_id) AS cnt
          FROM bookings b
          LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
          ${extra}
        `)
        .get(...vw.values) as { cnt: number };
      return Number(row?.cnt ?? 0);
    };

    const cancelledWhereSql = where.sql ? `${where.sql} AND b.is_cancelled = 1` : 'WHERE b.is_cancelled = 1';

    const byDate = db
      .prepare(`
        SELECT CASE WHEN b.created_date != '' THEN b.created_date ELSE 'Unspecified' END AS label, COUNT(*) AS count
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${cancelledWhereSql}
        GROUP BY label
        ORDER BY count DESC, label ASC
        LIMIT 5
      `)
      .all(...where.values) as unknown as Array<{ label: string; count: number }>;

    const byCity = db
      .prepare(`
        SELECT CASE WHEN b.city != '' THEN b.city ELSE 'Unspecified' END AS label, COUNT(*) AS count
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${cancelledWhereSql}
        GROUP BY label
        ORDER BY count DESC, label ASC
        LIMIT 5
      `)
      .all(...where.values) as unknown as Array<{ label: string; count: number }>;

    const byService = db
      .prepare(`
        SELECT CASE WHEN b.service_name != '' THEN b.service_name ELSE 'Unspecified' END AS label, COUNT(*) AS count
        FROM bookings b
        LEFT JOIN booking_audits a ON a.booking_id = b.booking_id
        ${cancelledWhereSql}
        GROUP BY label
        ORDER BY count DESC, label ASC
        LIMIT 5
      `)
      .all(...where.values) as unknown as Array<{ label: string; count: number }>;

    const totalBookings = Number(kpiRow?.totalBookings ?? 0);
    const cancelledBookings = Number(kpiRow?.cancelledBookings ?? 0);
    const cancelledValue = Number(kpiRow?.cancelledValue ?? 0);
    const auditCompleted = Number(kpiRow?.auditCompleted ?? 0);

    const payload = {
      navCounts: {
        Partner: Number(navRow?.Partner ?? 0),
        Customer: Number(navRow?.Customer ?? 0),
        Hoora: Number(navRow?.Hoora ?? 0),
      },
      kpis: {
        totalBookings,
        cancelledBookings,
        cancelledValue,
        auditCompleted,
        pendingAudit: cancelledBookings - auditCompleted,
        cancellationShare: totalBookings > 0 ? (100 * cancelledBookings) / totalBookings : null,
        partnerNotes: countCancelledForView('Partner'),
        customerNotes: countCancelledForView('Customer'),
        hooraNotes: countCancelledForView('Hoora'),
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

  router.patch('/bookings/:bookingId/audit', requireAdmin, (req: AuthenticatedRequest, res) => {
    const bookingId = String(req.params.bookingId || '').trim();
    const bookingExists = db.prepare(`SELECT booking_id FROM bookings WHERE booking_id = ?`).get(bookingId);
    if (!bookingExists) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const existing = db
      .prepare(`SELECT audit_status, remarks, custom_values_json FROM booking_audits WHERE booking_id = ?`)
      .get(bookingId) as
      | { audit_status: string; remarks: string; custom_values_json: string }
      | undefined;

    const body = (req.body ?? {}) as {
      auditStatus?: string;
      remarks?: string;
      customValues?: Record<string, unknown>;
    };

    const nextStatus =
      typeof body.auditStatus === 'string' && VALID_STATUSES.has(body.auditStatus)
        ? body.auditStatus
        : existing?.audit_status ?? 'Not reviewed';

    const nextRemarks = typeof body.remarks === 'string' ? body.remarks : existing?.remarks ?? '';

    let currentCustom: Record<string, string> = {};
    try {
      currentCustom = sanitizeCustomValues(JSON.parse(existing?.custom_values_json || '{}'));
    } catch {
      currentCustom = {};
    }

    if (body.customValues && typeof body.customValues === 'object' && !Array.isArray(body.customValues)) {
      const incoming = sanitizeCustomValues(body.customValues);
      currentCustom = { ...currentCustom, ...incoming };
    }

    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO booking_audits (booking_id, audit_status, remarks, custom_values_json, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(booking_id) DO UPDATE SET
        audit_status = excluded.audit_status,
        remarks = excluded.remarks,
        custom_values_json = excluded.custom_values_json,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
    `).run(bookingId, nextStatus, nextRemarks, JSON.stringify(currentCustom), req.user?.email ?? '', now);

    bumpCacheVersion(db);
    cache.clear();

    res.json({
      bookingId,
      auditStatus: nextStatus,
      remarks: nextRemarks,
      customValues: currentCustom,
      updatedBy: req.user?.email ?? '',
      updatedAt: now,
    });
  });

  return router;
}
