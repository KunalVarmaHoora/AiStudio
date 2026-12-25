import { formatAmountString } from '../data/auditData';
import type {
  AuditFilters,
  AuditHistoryEntry,
  AuditView,
  BookingRecord,
  BookingsResponse,
  CancellationCategory,
  CustomColumn,
  CustomColumnScope,
  CustomColumnType,
  PageView,
  SummaryResponse,
} from '../types/audit';

const STORAGE_BOOKINGS = 'hoora_audit_bookings_v1';
const STORAGE_COLS = 'hoora_audit_custom_cols_v1';
const STORAGE_HISTORY = 'hoora_audit_history_v1';
const IST_OFFSET_MS = 330 * 60_000;

const SOURCE_DICTIONARY: Record<string, AuditView> = {
  'partner app': 'Partner',
  'customer app': 'Customer',
  'customer website': 'Customer',
  'customer web': 'Customer',
  'admin panel': 'Hoora',
  'admin panel auto cancel cron': 'Hoora',
  'auto cancel cron': 'Hoora',
  'admin auto cancel': 'Hoora',
  'admin cron': 'Hoora',
  'hoora admin panel': 'Hoora',
  'hoora admin': 'Hoora',
  'hoora ops': 'Hoora',
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIstDate(epochMs: number): string {
  const ist = new Date(epochMs + IST_OFFSET_MS);
  return `${ist.getUTCFullYear()}-${pad2(ist.getUTCMonth() + 1)}-${pad2(ist.getUTCDate())}`;
}

function formatIst(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) return typeof value === 'string' ? value : '';
  const ist = new Date(ms + IST_OFFSET_MS);
  return `${pad2(ist.getUTCDate())}/${pad2(ist.getUTCMonth() + 1)}/${ist.getUTCFullYear()}, ${pad2(ist.getUTCHours())}:${pad2(ist.getUTCMinutes())}:${pad2(ist.getUTCSeconds())} IST`;
}

function parseTimestamp(rawInput: string | number | null | undefined): {
  utcIso: string;
  epochMs: number | null;
  istDate: string;
  istDisplay: string;
  flag: '' | 'missing' | 'invalid';
} {
  if (rawInput === null || rawInput === undefined) {
    return { utcIso: '', epochMs: null, istDate: '', istDisplay: '', flag: 'missing' };
  }
  const raw = String(rawInput).trim();
  if (!raw) {
    return { utcIso: '', epochMs: null, istDate: '', istDisplay: '', flag: 'missing' };
  }
  if (/^\d{10,13}$/.test(raw)) {
    const num = Number(raw);
    const ms = raw.length === 10 ? num * 1000 : num;
    if (Number.isFinite(ms) && ms > 0) {
      return { utcIso: new Date(ms).toISOString(), epochMs: ms, istDate: toIstDate(ms), istDisplay: formatIst(ms), flag: '' };
    }
  }
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (ymd) {
    const ms = Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    return { utcIso: new Date(ms).toISOString(), epochMs: ms, istDate: raw, istDisplay: formatIst(ms), flag: '' };
  }
  const dmy = /^(\d{2})[/-](\d{2})[/-](\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw);
  if (dmy) {
    const ms =
      Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]), Number(dmy[4] ?? 0), Number(dmy[5] ?? 0), Number(dmy[6] ?? 0)) -
      IST_OFFSET_MS;
    return { utcIso: new Date(ms).toISOString(), epochMs: ms, istDate: toIstDate(ms), istDisplay: formatIst(ms), flag: '' };
  }
  const isoCandidate = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(raw)
    ? /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)
      ? raw.replace(' ', 'T')
      : `${raw.replace(' ', 'T')}Z`
    : raw;
  const ms = Date.parse(isoCandidate);
  if (!Number.isFinite(ms)) {
    return { utcIso: '', epochMs: null, istDate: '', istDisplay: '', flag: 'invalid' };
  }
  return { utcIso: new Date(ms).toISOString(), epochMs: ms, istDate: toIstDate(ms), istDisplay: formatIst(ms), flag: '' };
}

function normKey(key: string): string {
  return key.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function normSource(raw: string): string {
  return raw.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}

function cleanCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v).trim();
  if (!s || s === '[]' || s.toLowerCase() === 'null') return '';
  return s;
}

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, value: unknown): void {
  localStorage.setItem(key, JSON.stringify(value));
}

export function loadBookings(): BookingRecord[] {
  return readJsonStorage<BookingRecord[]>(STORAGE_BOOKINGS, []);
}

export function saveBookings(rows: BookingRecord[]): void {
  writeJsonStorage(STORAGE_BOOKINGS, rows);
}

export function loadCustomColumns(): CustomColumn[] {
  return readJsonStorage<CustomColumn[]>(STORAGE_COLS, []);
}

export function saveCustomColumns(cols: CustomColumn[]): void {
  writeJsonStorage(STORAGE_COLS, cols);
}

export function loadHistory(): AuditHistoryEntry[] {
  return readJsonStorage<AuditHistoryEntry[]>(STORAGE_HISTORY, []);
}

export function getBookingHistory(bookingId: string): AuditHistoryEntry[] {
  return loadHistory()
    .filter((h) => h.bookingId === bookingId)
    .sort((a, b) => b.id - a.id);
}

function appendHistoryEntries(entries: Array<Omit<AuditHistoryEntry, 'id' | 'createdAtIst'>>): void {
  if (entries.length === 0) return;
  const current = loadHistory();
  let nextId = current.length > 0 ? Math.max(...current.map((h) => h.id)) + 1 : 1;
  for (const e of entries) {
    current.push({
      ...e,
      id: nextId++,
      createdAtIst: formatIst(e.createdAt),
    });
  }
  writeJsonStorage(STORAGE_HISTORY, current.slice(-5000));
}

export function parseCsvMatrix(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  return rows;
}

function parseDatasetObjects(rawText: string, formatHint: 'csv' | 'json'): Record<string, string>[] {
  const trimmed = rawText.trim();
  if (!trimmed) throw new Error('The uploaded file is empty.');

  if (formatHint === 'json' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) {
      return parsed
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
        .map((obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)])));
    }
    if (parsed && typeof parsed === 'object') {
      const p = parsed as Record<string, unknown>;
      const dataObj = (p.data && typeof p.data === 'object' ? p.data : null) as Record<string, unknown> | null;
      if (dataObj && Array.isArray(dataObj.cols) && Array.isArray(dataObj.rows)) {
        const headers = dataObj.cols.map((c) => {
          const co = c as Record<string, unknown>;
          return String(co.display_name || co.name || '');
        });
        return (dataObj.rows as unknown[][]).map((arr) =>
          Object.fromEntries(headers.map((h, idx) => [h, arr[idx] === null || arr[idx] === undefined ? '' : typeof arr[idx] === 'object' ? JSON.stringify(arr[idx]) : String(arr[idx])])),
        );
      }
      const list = Array.isArray(p.rows) ? p.rows : Array.isArray(p.results) ? p.results : null;
      if (list) {
        return list
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
          .map((obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)])));
      }
    }
    throw new Error('Unsupported JSON structure. Provide an array of rows or a Metabase JSON export.');
  }

  const matrix = parseCsvMatrix(rawText);
  if (matrix.length < 2) throw new Error('CSV must include a header row and at least one data row.');
  const headers = matrix[0].map((h) => h.trim());
  return matrix.slice(1).map((cells) => Object.fromEntries(headers.map((h, idx) => [h, cells[idx] ?? ''])));
}

function pick(normMap: Map<string, string>, aliases: string[]): string {
  for (const a of aliases) {
    const val = normMap.get(normKey(a));
    if (val !== undefined && val !== '') return val.trim();
  }
  return '';
}

function classifyFromRow(fields: {
  partnerSource: string;
  partnerNote: string;
  partnerComment: string;
  partnerCreatedBy: string;
  partnerCreatedAt: string;
  customerSource: string;
  customerNote: string;
  customerComment: string;
  customerCreatedBy: string;
  customerCreatedAt: string;
  hooraSource: string;
  hooraNote: string;
  hooraComment: string;
  hooraCreatedBy: string;
  hooraCreatedAt: string;
  flatSource: string;
  flatReason: string;
  flatComment: string;
  flatCancelledBy: string;
  flatCancelledAt: string;
}): {
  cancellationCategory: CancellationCategory;
  classificationStatus: string;
  classificationReason: string;
  cancellationSource: string;
  cancellationReason: string;
  cancellationComment: string;
  cancelledBy: string;
  cancelledAtRaw: string;
  cancelledAtIst: string;
  sourceNoteGroup: string;
} {
  const candidates = [
    { group: 'partner', source: cleanCell(fields.partnerSource), note: cleanCell(fields.partnerNote), comment: cleanCell(fields.partnerComment), by: cleanCell(fields.partnerCreatedBy), at: cleanCell(fields.partnerCreatedAt) },
    { group: 'customer', source: cleanCell(fields.customerSource), note: cleanCell(fields.customerNote), comment: cleanCell(fields.customerComment), by: cleanCell(fields.customerCreatedBy), at: cleanCell(fields.customerCreatedAt) },
    { group: 'hoora', source: cleanCell(fields.hooraSource), note: cleanCell(fields.hooraNote), comment: cleanCell(fields.hooraComment), by: cleanCell(fields.hooraCreatedBy), at: cleanCell(fields.hooraCreatedAt) },
    { group: 'flat', source: cleanCell(fields.flatSource), note: cleanCell(fields.flatReason), comment: cleanCell(fields.flatComment), by: cleanCell(fields.flatCancelledBy), at: cleanCell(fields.flatCancelledAt) },
  ];
  const populated = candidates.filter((c) => Boolean(c.source || c.note || c.comment || c.by || c.at));
  const withSource = populated.filter((c) => Boolean(c.source));

  if (withSource.length === 0) {
    const single = populated.length === 1 ? populated[0] : null;
    const ts = parseTimestamp(single?.at ?? '');
    return {
      cancellationCategory: 'Unmapped',
      classificationStatus: 'unmapped_missing',
      classificationReason: populated.length > 1 ? 'Multiple note groups without a cancellation source' : 'Cancellation source is missing',
      cancellationSource: '',
      cancellationReason: single?.note ?? '',
      cancellationComment: single?.comment ?? '',
      cancelledBy: single?.by ?? '',
      cancelledAtRaw: single?.at ?? '',
      cancelledAtIst: ts.istDisplay || (single?.at ?? ''),
      sourceNoteGroup: populated.length === 0 ? 'none' : populated.length === 1 ? populated[0].group : 'multiple',
    };
  }

  const resolved = withSource.map((ev) => ({ ev, cat: SOURCE_DICTIONARY[normSource(ev.source)] ?? null }));
  const distinctCats = new Set(resolved.map((r) => r.cat ?? 'UNMAPPED'));
  const distinctSources = new Set(withSource.map((e) => normSource(e.source)));

  if (distinctCats.size > 1 || (withSource.length > 1 && distinctSources.size > 1)) {
    const primary = resolved[0].ev;
    const ts = parseTimestamp(primary.at);
    return {
      cancellationCategory: 'Unmapped',
      classificationStatus: 'unmapped_conflict',
      classificationReason: `Conflicting cancellation sources (${withSource.map((e) => `${e.group}:${e.source}`).join(' | ')})`,
      cancellationSource: withSource.map((e) => e.source).join(' / '),
      cancellationReason: primary.note,
      cancellationComment: primary.comment,
      cancelledBy: primary.by,
      cancelledAtRaw: primary.at,
      cancelledAtIst: ts.istDisplay || primary.at,
      sourceNoteGroup: 'multiple',
    };
  }

  const { ev, cat } = resolved[0];
  const ts = parseTimestamp(ev.at);
  if (!cat) {
    return {
      cancellationCategory: 'Unmapped',
      classificationStatus: 'unmapped_unknown',
      classificationReason: `Unrecognized cancellation source '${ev.source}'`,
      cancellationSource: ev.source,
      cancellationReason: ev.note,
      cancellationComment: ev.comment,
      cancelledBy: ev.by,
      cancelledAtRaw: ev.at,
      cancelledAtIst: ts.istDisplay || ev.at,
      sourceNoteGroup: withSource.length > 1 ? 'multiple' : ev.group,
    };
  }

  return {
    cancellationCategory: cat,
    classificationStatus: 'classified',
    classificationReason: `Verified source '${ev.source}' -> ${cat}`,
    cancellationSource: ev.source,
    cancellationReason: ev.note,
    cancellationComment: ev.comment,
    cancelledBy: ev.by,
    cancelledAtRaw: ev.at,
    cancelledAtIst: ts.istDisplay || ev.at,
    sourceNoteGroup: withSource.length > 1 ? 'multiple' : ev.group,
  };
}

export interface ImportResult {
  fetched: number;
  inserted: number;
  updated: number;
  skipped: number;
  duplicatesInBatch: number;
}

export function importDatasetText(rawText: string, fileName: string): ImportResult {
  const formatHint: 'csv' | 'json' = fileName.toLowerCase().endsWith('.json') ? 'json' : 'csv';
  const objects = parseDatasetObjects(rawText, formatHint);

  const existingRows = loadBookings();
  const byId = new Map(existingRows.map((r) => [r.bookingId, r]));
  const seenBatch = new Set<string>();
  const nowIso = new Date().toISOString();
  const nowIst = formatIst(nowIso);

  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  let duplicatesInBatch = 0;

  for (const rawObj of objects) {
    const normMap = new Map<string, string>();
    for (const [k, v] of Object.entries(rawObj)) {
      normMap.set(normKey(k), String(v ?? ''));
    }

    const bookingId = pick(normMap, ['BookingId', 'Booking ID', 'booking_id', 'id', 'Order ID']);
    if (!bookingId) {
      skipped++;
      continue;
    }
    if (seenBatch.has(bookingId)) {
      duplicatesInBatch++;
      continue;
    }
    seenBatch.add(bookingId);

    const createdDateRaw = pick(normMap, ['booking created date', 'Created At', 'created_at', 'created_date', 'Timelogs: CreatedAt']);
    const createdParsed = parseTimestamp(createdDateRaw);
    const bookingTimeRaw = pick(normMap, ['booking time', 'Service Date & Time', 'booking_time', 'slot_time']);
    const bookingTimeParsed = parseTimestamp(bookingTimeRaw);
    const timelogRaw = pick(normMap, ['Timelogs: CreatedAt', 'Original Created At', 'timelog_created_at']);
    const timelogParsed = parseTimestamp(timelogRaw);
    const status = pick(normMap, ['booking status', 'Booking Status', 'status']);
    const serviceAmountRaw = pick(normMap, ['service amount', 'Service Amount', 'amount', 'price']);
    const serviceAmountNum = formatAmountString(serviceAmountRaw);

    const partnerSource = pick(normMap, ['cancelNotes partner source', 'partner_source', 'Partner Source']);
    const partnerNote = pick(normMap, ['cancelNotes partner note', 'partner_note', 'Partner Note']);
    const partnerComment = pick(normMap, ['cancelNotes partner comment', 'partner_comment', 'Partner Comment']);
    const partnerCreatedBy = pick(normMap, ['cancelNotes partner createdBy', 'partner_created_by']);
    const partnerCreatedAt = pick(normMap, ['cancelNotes partner createdAt', 'partner_created_at']);
    const partnerEvidence = pick(normMap, ['cancelNotes partner evidence', 'partner_evidence']);

    const customerSource = pick(normMap, ['cancelNotes customer source', 'customer_source', 'Customer Source']);
    const customerNote = pick(normMap, ['cancelNotes customer note', 'customer_note', 'Customer Note']);
    const customerComment = pick(normMap, ['cancelNotes customer comment', 'customer_comment', 'Customer Comment']);
    const customerCreatedBy = pick(normMap, ['cancelNotes customer createdBy', 'customer_created_by']);
    const customerCreatedAt = pick(normMap, ['cancelNotes customer createdAt', 'customer_created_at']);

    const hooraSource = pick(normMap, ['cancelNotes hoora source', 'hoora_source', 'Hoora Source']);
    const hooraNote = pick(normMap, ['cancelNotes hoora note', 'hoora_note', 'Hoora Note']);
    const hooraComment = pick(normMap, ['cancelNotes hoora comment', 'hoora_comment', 'Hoora Comment']);
    const hooraCreatedBy = pick(normMap, ['cancelNotes hoora createdBy', 'hoora_created_by']);
    const hooraCreatedAt = pick(normMap, ['cancelNotes hoora createdAt', 'hoora_created_at']);

    const flatSource = pick(normMap, ['cancellation source', 'cancellation_source', 'cancel source', 'source']);
    const flatReason = pick(normMap, ['cancellation reason', 'cancellation_reason', 'cancel reason', 'reason']);
    const flatComment = pick(normMap, ['cancellation comment', 'cancellation_comment', 'cancel comment']);
    const flatCancelledBy = pick(normMap, ['cancelled by', 'cancelled_by']);
    const flatCancelledAt = pick(normMap, ['cancelled at', 'cancelled_at']);

    const cls = classifyFromRow({
      partnerSource, partnerNote, partnerComment, partnerCreatedBy, partnerCreatedAt,
      customerSource, customerNote, customerComment, customerCreatedBy, customerCreatedAt,
      hooraSource, hooraNote, hooraComment, hooraCreatedBy, hooraCreatedAt,
      flatSource, flatReason, flatComment, flatCancelledBy, flatCancelledAt,
    });

    const isCancelled = status ? status.toLowerCase().includes('cancel') : true;
    const prev = byId.get(bookingId);
    const effectiveCategory = prev?.classificationOverride || cls.cancellationCategory;

    const record: BookingRecord = {
      bookingId,
      bookingType: pick(normMap, ['Booking type Package', 'Booking Type', 'booking_type']),
      createdDate: createdDateRaw,
      createdAtUtc: createdParsed.utcIso,
      createdAtIst: createdParsed.istDisplay || createdDateRaw,
      createdDateIst: createdParsed.istDate,
      dateParseFlag: createdParsed.flag === 'invalid' ? 'invalid' : '',
      bookingTime: bookingTimeRaw,
      bookingTimeIst: bookingTimeParsed.istDisplay || bookingTimeRaw,
      timelogCreatedAt: timelogRaw,
      timelogCreatedAtIst: timelogParsed.istDisplay || timelogRaw,
      medium: pick(normMap, ['booking Medium', 'Medium', 'medium']),
      status,
      isCancelled,
      customerId: pick(normMap, ['Customer ID', 'customer_id']),
      customerName: pick(normMap, ['Customer Name', 'customer_name']),
      customerNumber: pick(normMap, ['Customer Number', 'customer_number', 'phone']),
      partnerId: pick(normMap, ['Partner ID', 'partner_id']),
      partnerName: pick(normMap, ['Partner Name', 'partner_name']),
      city: pick(normMap, ['city', 'City']),
      quadrantName: pick(normMap, ['quadrant name', 'Quadrant', 'quadrant_name']),
      serviceName: pick(normMap, ['service name', 'Service Name', 'service_name']),
      serviceAmount: serviceAmountRaw,
      serviceAmountNum,
      rescheduled: pick(normMap, ['Rescheduled', 'rescheduled']),
      cancellationCategory: cls.cancellationCategory,
      effectiveCategory,
      classificationOverride: prev?.classificationOverride ?? '',
      classificationOverrideReason: prev?.classificationOverrideReason ?? '',
      classificationStatus: cls.classificationStatus,
      classificationReason: cls.classificationReason,
      cancellationSource: cls.cancellationSource,
      cancellationReason: cls.cancellationReason,
      cancellationComment: cls.cancellationComment,
      cancelledBy: cls.cancelledBy,
      cancelledAt: cls.cancelledAtRaw,
      cancelledAtIst: cls.cancelledAtIst,
      sourceNoteGroup: cls.sourceNoteGroup,
      partnerNote, partnerComment, partnerCreatedBy, partnerCreatedAt, partnerSource, partnerEvidence,
      customerNote, customerComment, customerCreatedAt, customerCreatedBy, customerSource,
      hooraNote, hooraComment, hooraCreatedBy, hooraCreatedAt, hooraSource,
      extraFields: prev?.extraFields ?? {},
      syncedAt: nowIso,
      syncedAtIst: nowIst,
      // Preserve all existing audit decisions on re-upload
      auditStatus: prev?.auditStatus ?? 'Not reviewed',
      auditRemarks: prev?.auditRemarks ?? '',
      customValues: prev?.customValues ?? {},
      auditUpdatedAt: prev?.auditUpdatedAt ?? '',
      auditUpdatedAtIst: prev?.auditUpdatedAtIst ?? '',
      auditVersion: prev?.auditVersion ?? 1,
    };

    if (prev) updated++;
    else inserted++;
    byId.set(bookingId, record);
  }

  saveBookings([...byId.values()]);
  return { fetched: objects.length, inserted, updated, skipped, duplicatesInBatch };
}

export function updateBookingAudit(
  bookingId: string,
  patch: { auditStatus?: string; auditRemarks?: string; customValues?: Record<string, string> },
): BookingRecord | null {
  const rows = loadBookings();
  const idx = rows.findIndex((r) => r.bookingId === bookingId);
  if (idx < 0) return null;

  const prev = rows[idx];
  const now = new Date().toISOString();
  const nextStatus = patch.auditStatus !== undefined ? patch.auditStatus : prev.auditStatus;
  const nextRemarks = patch.auditRemarks !== undefined ? patch.auditRemarks : prev.auditRemarks;
  const nextCustom = { ...prev.customValues, ...(patch.customValues ?? {}) };
  const hist: Array<Omit<AuditHistoryEntry, 'id' | 'createdAtIst'>> = [];

  if (nextStatus !== prev.auditStatus) {
    hist.push({ bookingId, changedField: 'auditStatus', previousValue: prev.auditStatus, newValue: nextStatus, actionType: 'audit_status_update', createdAt: now });
  }
  if (nextRemarks !== prev.auditRemarks) {
    hist.push({ bookingId, changedField: 'auditRemarks', previousValue: prev.auditRemarks, newValue: nextRemarks, actionType: 'audit_remarks_update', createdAt: now });
  }
  if (patch.customValues) {
    const colMap = new Map(loadCustomColumns().map((c) => [c.key, c.name]));
    for (const [k, v] of Object.entries(patch.customValues)) {
      const oldV = prev.customValues?.[k] ?? '';
      if (oldV !== v) {
        hist.push({ bookingId, changedField: `custom:${colMap.get(k) || k}`, previousValue: oldV, newValue: v, actionType: 'custom_value_update', createdAt: now });
      }
    }
  }

  const updated: BookingRecord = {
    ...prev,
    auditStatus: nextStatus,
    auditRemarks: nextRemarks,
    customValues: nextCustom,
    auditUpdatedAt: now,
    auditUpdatedAtIst: formatIst(now),
    auditVersion: (prev.auditVersion || 1) + 1,
  };
  rows[idx] = updated;
  saveBookings(rows);
  appendHistoryEntries(hist);
  return updated;
}

export function updateBookingClassification(
  bookingId: string,
  category: '' | AuditView,
  reason: string,
): BookingRecord | null {
  const rows = loadBookings();
  const idx = rows.findIndex((r) => r.bookingId === bookingId);
  if (idx < 0) return null;

  const prev = rows[idx];
  const now = new Date().toISOString();
  const updated: BookingRecord = {
    ...prev,
    classificationOverride: category,
    classificationOverrideReason: reason.trim(),
    effectiveCategory: category || prev.cancellationCategory,
    classificationStatus: category ? 'admin_override' : prev.classificationStatus,
  };
  rows[idx] = updated;
  saveBookings(rows);
  appendHistoryEntries([
    {
      bookingId,
      changedField: 'classificationCategory',
      previousValue: prev.effectiveCategory,
      newValue: updated.effectiveCategory,
      actionType: 'classification_override',
      createdAt: now,
    },
  ]);
  return updated;
}

export function saveCustomColumn(payload: {
  key?: string;
  name: string;
  columnType: CustomColumnType;
  opts: string[];
  scope: CustomColumnScope;
}): CustomColumn {
  const cols = loadCustomColumns();
  const now = new Date().toISOString();

  if (payload.key) {
    const idx = cols.findIndex((c) => c.key === payload.key);
    if (idx < 0) throw new Error('Column not found.');
    const next: CustomColumn = {
      ...cols[idx],
      name: payload.name.trim(),
      columnType: payload.columnType,
      opts: payload.opts,
      scope: payload.scope,
    };
    cols[idx] = next;
    saveCustomColumns(cols);
    return next;
  }

  const key = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const col: CustomColumn = {
    key,
    name: payload.name.trim(),
    columnType: payload.columnType,
    opts: payload.opts,
    scope: payload.scope,
    createdAt: now,
  };
  saveCustomColumns([...cols, col]);
  return col;
}

export function deleteCustomColumn(key: string): void {
  saveCustomColumns(loadCustomColumns().filter((c) => c.key !== key));
  const rows = loadBookings().map((r) => {
    if (!(key in (r.customValues || {}))) return r;
    const nextCustom = { ...r.customValues };
    delete nextCustom[key];
    return { ...r, customValues: nextCustom };
  });
  saveBookings(rows);
}

function matchesFilters(row: BookingRecord, filters: AuditFilters): boolean {
  if (filters.bookingStatus) {
    if (row.status !== filters.bookingStatus) return false;
  } else if (!row.isCancelled) {
    return false;
  }
  if (filters.city && row.city !== filters.city) return false;
  if (filters.service && row.serviceName !== filters.service) return false;
  if (filters.bookingType && row.bookingType !== filters.bookingType) return false;
  if (filters.medium && row.medium !== filters.medium) return false;
  if (filters.status && (row.auditStatus || 'Not reviewed') !== filters.status) return false;
  if (filters.cancellationSource && row.cancellationSource !== filters.cancellationSource) return false;
  if (filters.from && (!row.createdDateIst || row.createdDateIst < filters.from)) return false;
  if (filters.to && (!row.createdDateIst || row.createdDateIst > filters.to)) return false;

  const q = filters.q.trim().toLowerCase();
  if (q) {
    const hay = [
      row.bookingId,
      row.customerId,
      row.customerName,
      row.partnerName,
      row.city,
      row.serviceName,
      row.cancellationSource,
      row.cancellationReason,
      row.cancellationComment,
      row.auditRemarks,
    ]
      .join(' ')
      .toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

function topBuckets(values: string[]) {
  const counts = new Map<string, number>();
  for (const v of values) {
    const key = v || 'Unspecified';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, count]) => ({ label, count }));
}

export function queryBookingsAndSummary(
  view: PageView,
  filters: AuditFilters,
  page: number,
  pageSize: number,
): { bookings: BookingsResponse; summary: SummaryResponse } {
  const allRows = loadBookings();
  const uniqueSorted = (vals: string[]) => [...new Set(vals.filter(Boolean))].sort();

  const filterOptions = {
    cities: uniqueSorted(allRows.map((r) => r.city)),
    services: uniqueSorted(allRows.map((r) => r.serviceName)),
    bookingTypes: uniqueSorted(allRows.map((r) => r.bookingType)),
    mediums: uniqueSorted(allRows.map((r) => r.medium)),
    bookingStatuses: uniqueSorted(allRows.map((r) => r.status)),
    cancellationSources: uniqueSorted(allRows.map((r) => r.cancellationSource)),
    statuses: uniqueSorted(allRows.map((r) => r.auditStatus || 'Not reviewed')),
  };

  const cancelledAll = allRows.filter((r) => r.isCancelled);
  const navCounts = {
    Dashboard: cancelledAll.length,
    Partner: cancelledAll.filter((r) => r.effectiveCategory === 'Partner').length,
    Customer: cancelledAll.filter((r) => r.effectiveCategory === 'Customer').length,
    Hoora: cancelledAll.filter((r) => r.effectiveCategory === 'Hoora').length,
    Unmapped: cancelledAll.filter((r) => r.effectiveCategory === 'Unmapped').length,
  };

  const filteredBase = allRows.filter((r) => matchesFilters(r, filters));
  const partnerCount = filteredBase.filter((r) => r.effectiveCategory === 'Partner').length;
  const customerCount = filteredBase.filter((r) => r.effectiveCategory === 'Customer').length;
  const hooraCount = filteredBase.filter((r) => r.effectiveCategory === 'Hoora').length;
  const unmappedCount = filteredBase.filter((r) => r.effectiveCategory === 'Unmapped').length;

  const viewRows =
    view === 'Dashboard'
      ? filteredBase
      : filteredBase.filter((r) => r.effectiveCategory === view);

  const sorted = [...viewRows].sort((a, b) => {
    const am = a.createdAtUtc ? Date.parse(a.createdAtUtc) : -Infinity;
    const bm = b.createdAtUtc ? Date.parse(b.createdAtUtc) : -Infinity;
    if (bm !== am) return bm - am;
    return a.bookingId.localeCompare(b.bookingId);
  });

  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;

  const cancelledViewRows = viewRows.filter((r) => r.isCancelled);
  const auditCompleted = cancelledViewRows.filter((r) => ['Correct', 'Incorrect'].includes(r.auditStatus)).length;
  const cancelledValue = cancelledViewRows.reduce((sum, r) => sum + r.serviceAmountNum, 0);
  const sumOfCategories = partnerCount + customerCount + hooraCount + unmappedCount;

  return {
    bookings: {
      items: sorted.slice(start, start + pageSize),
      total,
      page: safePage,
      pageSize,
      totalPages,
      filterOptions,
    },
    summary: {
      navCounts,
      kpis: {
        totalBookings: viewRows.length,
        cancelledBookings: cancelledViewRows.length,
        cancelledValue,
        auditCompleted,
        pendingAudit: cancelledViewRows.length - auditCompleted,
        cancellationShare: viewRows.length ? (100 * cancelledViewRows.length) / viewRows.length : null,
        partnerCount,
        customerCount,
        hooraCount,
        unmappedCount,
      },
      reconciliation: {
        totalUniqueCancelled: filteredBase.length,
        partnerCount,
        customerCount,
        hooraCount,
        unmappedCount,
        sumOfCategories,
        reconciled: sumOfCategories === filteredBase.length,
        overlapCount: Math.max(0, sumOfCategories - filteredBase.length),
      },
      charts: {
        byDate: topBuckets(cancelledViewRows.map((r) => r.createdDateIst)),
        byCity: topBuckets(cancelledViewRows.map((r) => r.city)),
        byService: topBuckets(cancelledViewRows.map((r) => r.serviceName)),
      },
    },
  };
}

function escapeCsvCell(val: unknown): string {
  let str = val === null || val === undefined ? '' : String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCategoryCsv(view: PageView, filters: AuditFilters, customCols: CustomColumn[]): void {
  const { bookings } = queryBookingsAndSummary(view, filters, 1, 100_000);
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
    'Audit Updated At (IST)',
    ...customCols.map((c) => c.name),
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of bookings.items) {
    lines.push(
      [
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
        r.auditUpdatedAtIst,
        ...customCols.map((c) => r.customValues[c.key] ?? ''),
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hoora-cancellations-${view.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function clearAllLocalData(): void {
  localStorage.removeItem(STORAGE_BOOKINGS);
  localStorage.removeItem(STORAGE_COLS);
  localStorage.removeItem(STORAGE_HISTORY);
}
