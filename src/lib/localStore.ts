import { formatAmountString } from '../data/auditData';
import type {
  AuditFilters,
  AuditHistoryEntry,
  AuditView,
  BookingRecord,
  BookingsResponse,
  CancellationCategory,
  ColumnMapping,
  CustomColumn,
  CustomColumnScope,
  CustomColumnType,
  MappingTargetKey,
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
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err: unknown) {
    const isQuota =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' ||
        err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        err.code === 22 ||
        err.code === 1014);
    if (isQuota) {
      throw new Error(
        'Browser storage quota exceeded. Existing records were preserved safely and the import was stopped. Export a CSV backup before clearing old records.',
      );
    }
    throw err instanceof Error ? err : new Error('Unable to save data to browser storage.');
  }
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

function flattenRecord(obj: Record<string, unknown>, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v === null || v === undefined) {
      out[path] = '';
    } else if (Array.isArray(v)) {
      out[path] = v.length === 0 ? '[]' : JSON.stringify(v);
    } else if (typeof v === 'object') {
      flattenRecord(v as Record<string, unknown>, path, out);
    } else {
      out[path] = String(v);
    }
  }
  return out;
}

export function parseDatasetObjects(rawText: string, formatHint: 'csv' | 'json'): Record<string, string>[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (formatHint === 'json' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) {
      return parsed
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
        .map((obj) => flattenRecord(obj));
    }
    if (parsed && typeof parsed === 'object') {
      const p = parsed as Record<string, unknown>;
      const dataObj = (p.data && typeof p.data === 'object' ? p.data : null) as Record<string, unknown> | null;
      if (dataObj && Array.isArray(dataObj.cols) && Array.isArray(dataObj.rows)) {
        const headers = dataObj.cols.map((c) => {
          const co = c as Record<string, unknown>;
          return String(co.display_name || co.name || '');
        });
        return (dataObj.rows as unknown[][]).map((arr) => {
          const obj: Record<string, unknown> = {};
          headers.forEach((h, idx) => {
            obj[h] = arr[idx];
          });
          return flattenRecord(obj);
        });
      }
      const list = Array.isArray(p.rows) ? p.rows : Array.isArray(p.results) ? p.results : null;
      if (list) {
        return list
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
          .map((obj) => flattenRecord(obj));
      }
    }
    throw new Error('Unsupported JSON structure. Provide an array of rows or a Metabase JSON export.');
  }

  const matrix = parseCsvMatrix(rawText);
  if (matrix.length === 0) return [];
  if (matrix.length === 1) return [];
  const headers = matrix[0].map((h) => h.trim());
  return matrix.slice(1).map((cells) => Object.fromEntries(headers.map((h, idx) => [h, cells[idx] ?? ''])));
}

function pick(
  rawObj: Record<string, string>,
  normMap: Map<string, string>,
  aliases: string[],
  mappedField?: string,
): string {
  if (mappedField && Object.prototype.hasOwnProperty.call(rawObj, mappedField)) {
    const mappedVal = rawObj[mappedField];
    if (mappedVal !== undefined && mappedVal !== '') return mappedVal.trim();
  }
  for (const a of aliases) {
    const val = normMap.get(normKey(a));
    if (val !== undefined && val !== '') return val.trim();
  }
  return '';
}

function normalizeBookingId(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

function bookingIdMatchKey(id: string): string {
  return normalizeBookingId(id).toLowerCase();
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
  conflicts: number;
  emptyResponse: boolean;
}

const KNOWN_SOURCE_FIELD_ALIASES: Record<MappingTargetKey, string[]> = {
  bookingId: ['BookingId', 'Booking ID', 'booking_id', 'booking-id', 'id', 'Order ID'],
  createdDate: ['booking created date', 'Created At', 'created_at', 'createdAt', 'created_date', 'bookingCreatedDate'],
  bookingType: ['Booking type Package', 'Booking Type', 'booking_type', 'package_type'],
  bookingTime: ['booking time', 'Scheduled Service Date', 'Service Date & Time', 'booking_time', 'slot_time'],
  timelogCreatedAt: ['Timelogs: CreatedAt', 'Timelogs CreatedAt', 'Original Created At', 'timelog_created_at'],
  medium: ['booking Medium', 'Booking Medium', 'Medium', 'medium'],
  status: ['booking status', 'Booking Status', 'status'],
  customerId: ['Customer ID', 'customer_id', 'customerId'],
  customerName: ['Customer Name', 'customer_name', 'customerName'],
  customerNumber: ['Customer Number', 'customer_number', 'customerNumber', 'phone'],
  partnerId: ['Partner ID', 'partner_id', 'partnerId'],
  partnerName: ['Partner Name', 'partner_name', 'partnerName'],
  city: ['city', 'City'],
  quadrantName: ['quadrant name', 'Quadrant', 'quadrant_name', 'zone'],
  serviceName: ['service name', 'Service Name', 'service_name', 'service'],
  serviceAmount: ['service amount', 'Service Amount', 'amount', 'price'],
  rescheduled: ['Rescheduled', 'rescheduled', 'is_rescheduled'],
  partnerSource: ['cancelNotes partner source', 'cancelNotes.partner.source', 'partner_source', 'Partner Source'],
  partnerNote: ['cancelNotes partner note', 'cancelNotes.partner.note', 'partner_note', 'Partner Note'],
  partnerComment: ['cancelNotes partner comment', 'cancelNotes.partner.comment', 'partner_comment', 'Partner Comment'],
  partnerCreatedBy: ['cancelNotes partner createdBy', 'cancelNotes.partner.createdBy', 'partner_created_by'],
  partnerCreatedAt: ['cancelNotes partner createdAt', 'cancelNotes.partner.createdAt', 'partner_created_at'],
  partnerEvidence: ['cancelNotes partner evidence', 'cancelNotes.partner.evidence', 'partner_evidence'],
  customerSource: ['cancelNotes customer source', 'cancelNotes.customer.source', 'customer_source', 'Customer Source'],
  customerNote: ['cancelNotes customer note', 'cancelNotes.customer.note', 'customer_note', 'Customer Note'],
  customerComment: ['cancelNotes customer comment', 'cancelNotes.customer.comment', 'customer_comment', 'Customer Comment'],
  customerCreatedBy: ['cancelNotes customer createdBy', 'cancelNotes.customer.createdBy', 'customer_created_by'],
  customerCreatedAt: ['cancelNotes customer createdAt', 'cancelNotes.customer.createdAt', 'customer_created_at'],
  hooraSource: ['cancelNotes hoora source', 'cancelNotes.hoora.source', 'hoora_source', 'Hoora Source'],
  hooraNote: ['cancelNotes hoora note', 'cancelNotes.hoora.note', 'hoora_note', 'Hoora Note'],
  hooraComment: ['cancelNotes hoora comment', 'cancelNotes.hoora.comment', 'hoora_comment', 'Hoora Comment'],
  hooraCreatedBy: ['cancelNotes hoora createdBy', 'cancelNotes.hoora.createdBy', 'hoora_created_by'],
  hooraCreatedAt: ['cancelNotes hoora createdAt', 'cancelNotes.hoora.createdAt', 'hoora_created_at'],
  cancellationSource: ['cancellation source', 'cancellation_source', 'cancel source', 'source'],
  cancellationReason: ['cancellation reason', 'cancellation_reason', 'cancel reason', 'reason'],
  cancellationComment: ['cancellation comment', 'cancellation_comment', 'cancel comment'],
  cancelledBy: ['cancelled by', 'cancelled_by'],
  cancelledAt: ['cancelled at', 'cancelled_at'],
};

function buildMappedBooking(
  rawObj: Record<string, string>,
  mapping: ColumnMapping | undefined,
  prev: BookingRecord | undefined,
  nowIso: string,
  nowIst: string,
): BookingRecord | null {
  const normMap = new Map<string, string>();
  for (const [k, v] of Object.entries(rawObj)) {
    normMap.set(normKey(k), String(v ?? ''));
  }

  const get = (target: MappingTargetKey): string =>
    pick(rawObj, normMap, KNOWN_SOURCE_FIELD_ALIASES[target], mapping?.[target]);

  const rawBookingId = get('bookingId');
  const bookingId = normalizeBookingId(rawBookingId);
  if (!bookingId) return null;

  const keepExisting = (incoming: string, existing?: string): string =>
    incoming !== '' ? incoming : existing ?? '';

  const createdDateRaw = keepExisting(get('createdDate'), prev?.createdDate);
  const createdParsed = parseTimestamp(createdDateRaw);
  const bookingTimeRaw = keepExisting(get('bookingTime'), prev?.bookingTime);
  const bookingTimeParsed = parseTimestamp(bookingTimeRaw);
  const timelogRaw = keepExisting(get('timelogCreatedAt'), prev?.timelogCreatedAt);
  const timelogParsed = parseTimestamp(timelogRaw);
  const status = keepExisting(get('status'), prev?.status);
  const serviceAmountRaw = keepExisting(get('serviceAmount'), prev?.serviceAmount);
  const serviceAmountNum = formatAmountString(serviceAmountRaw);

  const partnerSource = keepExisting(get('partnerSource'), prev?.partnerSource);
  const partnerNote = keepExisting(get('partnerNote'), prev?.partnerNote);
  const partnerComment = keepExisting(get('partnerComment'), prev?.partnerComment);
  const partnerCreatedBy = keepExisting(get('partnerCreatedBy'), prev?.partnerCreatedBy);
  const partnerCreatedAt = keepExisting(get('partnerCreatedAt'), prev?.partnerCreatedAt);
  const partnerEvidence = keepExisting(get('partnerEvidence'), prev?.partnerEvidence);

  const customerSource = keepExisting(get('customerSource'), prev?.customerSource);
  const customerNote = keepExisting(get('customerNote'), prev?.customerNote);
  const customerComment = keepExisting(get('customerComment'), prev?.customerComment);
  const customerCreatedBy = keepExisting(get('customerCreatedBy'), prev?.customerCreatedBy);
  const customerCreatedAt = keepExisting(get('customerCreatedAt'), prev?.customerCreatedAt);

  const hooraSource = keepExisting(get('hooraSource'), prev?.hooraSource);
  const hooraNote = keepExisting(get('hooraNote'), prev?.hooraNote);
  const hooraComment = keepExisting(get('hooraComment'), prev?.hooraComment);
  const hooraCreatedBy = keepExisting(get('hooraCreatedBy'), prev?.hooraCreatedBy);
  const hooraCreatedAt = keepExisting(get('hooraCreatedAt'), prev?.hooraCreatedAt);

  const flatSource = get('cancellationSource');
  const flatReason = get('cancellationReason');
  const flatComment = get('cancellationComment');
  const flatCancelledBy = get('cancelledBy');
  const flatCancelledAt = get('cancelledAt');

  const cls = classifyFromRow({
    partnerSource, partnerNote, partnerComment, partnerCreatedBy, partnerCreatedAt,
    customerSource, customerNote, customerComment, customerCreatedBy, customerCreatedAt,
    hooraSource, hooraNote, hooraComment, hooraCreatedBy, hooraCreatedAt,
    flatSource, flatReason, flatComment, flatCancelledBy, flatCancelledAt,
  });

  // Preserve all unrecognized extra source fields without losing prior ones
  const mappedNormKeys = new Set<string>();
  for (const key of Object.keys(KNOWN_SOURCE_FIELD_ALIASES) as MappingTargetKey[]) {
    const mappedName = mapping?.[key];
    if (mappedName) mappedNormKeys.add(normKey(mappedName));
    for (const a of KNOWN_SOURCE_FIELD_ALIASES[key]) mappedNormKeys.add(normKey(a));
  }
  const extraFields: Record<string, string> = { ...(prev?.extraFields ?? {}) };
  for (const [k, v] of Object.entries(rawObj)) {
    const val = cleanCell(v);
    if (!val) continue;
    if (!mappedNormKeys.has(normKey(k))) {
      extraFields[k] = val;
    }
  }

  const isCancelled = status ? status.toLowerCase().includes('cancel') : true;
  const effectiveCategory = prev?.classificationOverride || cls.cancellationCategory;

  return {
    bookingId: prev?.bookingId || bookingId,
    bookingType: keepExisting(get('bookingType'), prev?.bookingType),
    createdDate: createdDateRaw,
    createdAtUtc: createdParsed.utcIso,
    createdAtIst: createdParsed.istDisplay || createdDateRaw,
    createdDateIst: createdParsed.istDate,
    dateParseFlag: createdParsed.flag,
    bookingTime: bookingTimeRaw,
    bookingTimeIst: bookingTimeParsed.istDisplay || bookingTimeRaw,
    timelogCreatedAt: timelogRaw,
    timelogCreatedAtIst: timelogParsed.istDisplay || timelogRaw,
    medium: keepExisting(get('medium'), prev?.medium),
    status,
    isCancelled,
    customerId: keepExisting(get('customerId'), prev?.customerId),
    customerName: keepExisting(get('customerName'), prev?.customerName),
    customerNumber: keepExisting(get('customerNumber'), prev?.customerNumber),
    partnerId: keepExisting(get('partnerId'), prev?.partnerId),
    partnerName: keepExisting(get('partnerName'), prev?.partnerName),
    city: keepExisting(get('city'), prev?.city),
    quadrantName: keepExisting(get('quadrantName'), prev?.quadrantName),
    serviceName: keepExisting(get('serviceName'), prev?.serviceName),
    serviceAmount: serviceAmountRaw,
    serviceAmountNum,
    rescheduled: keepExisting(get('rescheduled'), prev?.rescheduled),
    cancellationCategory: cls.cancellationCategory,
    effectiveCategory,
    // Protected audit-managed fields are NEVER overwritten by imports or syncs
    classificationOverride: prev?.classificationOverride ?? '',
    classificationOverrideReason: prev?.classificationOverrideReason ?? '',
    classificationStatus: prev?.classificationOverride ? 'admin_override' : cls.classificationStatus,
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
    extraFields,
    syncedAt: nowIso,
    syncedAtIst: nowIst,
    auditStatus: prev?.auditStatus ?? 'Not reviewed',
    auditRemarks: prev?.auditRemarks ?? '',
    customValues: prev?.customValues ?? {},
    auditUpdatedAt: prev?.auditUpdatedAt ?? '',
    auditUpdatedAtIst: prev?.auditUpdatedAtIst ?? '',
    auditUpdatedBy: prev?.auditUpdatedBy,
    auditVersion: prev?.auditVersion ?? 1,
  };
}

function recordFreshnessEpoch(rec: BookingRecord): number {
  const c = parseTimestamp(rec.cancelledAt).epochMs;
  if (c !== null) return c;
  const t = parseTimestamp(rec.timelogCreatedAt).epochMs;
  if (t !== null) return t;
  const cr = parseTimestamp(rec.createdDate).epochMs;
  return cr ?? -Infinity;
}

export function previewIncomingRecords(
  objects: Record<string, string>[],
  mapping?: ColumnMapping,
): BookingRecord[] {
  const nowIso = new Date().toISOString();
  const nowIst = formatIst(nowIso);
  const out: BookingRecord[] = [];
  for (const rawObj of objects.slice(0, 12)) {
    const rec = buildMappedBooking(rawObj, mapping, undefined, nowIso, nowIst);
    if (rec) out.push(rec);
  }
  return out;
}

export function mergeIncomingRecords(
  objects: Record<string, string>[],
  mapping?: ColumnMapping,
): ImportResult {
  // Never delete or overwrite existing records on an empty response
  if (objects.length === 0) {
    return {
      fetched: 0,
      inserted: 0,
      updated: 0,
      skipped: 0,
      duplicatesInBatch: 0,
      conflicts: 0,
      emptyResponse: true,
    };
  }

  const existingRows = loadBookings();
  const byKey = new Map<string, BookingRecord>();
  for (const r of existingRows) {
    byKey.set(bookingIdMatchKey(r.bookingId), r);
  }

  const batchRecords = new Map<string, BookingRecord>();
  const nowIso = new Date().toISOString();
  const nowIst = formatIst(nowIso);

  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  let duplicatesInBatch = 0;
  let conflicts = 0;

  for (const rawObj of objects) {
    const candidate = buildMappedBooking(rawObj, mapping, undefined, nowIso, nowIst);
    if (!candidate) {
      skipped++;
      continue;
    }

    const matchKey = bookingIdMatchKey(candidate.bookingId);
    const existingBatch = batchRecords.get(matchKey);
    if (existingBatch) {
      duplicatesInBatch++;
      const differs =
        existingBatch.status !== candidate.status ||
        existingBatch.cancellationSource !== candidate.cancellationSource ||
        existingBatch.serviceAmount !== candidate.serviceAmount;
      if (differs) {
        conflicts++;
        // Resolve duplicate only if incoming record has a strictly newer verified event timestamp
        if (recordFreshnessEpoch(candidate) > recordFreshnessEpoch(existingBatch)) {
          batchRecords.set(matchKey, candidate);
        }
      }
      continue;
    }

    batchRecords.set(matchKey, candidate);
  }

  for (const [matchKey, batchRec] of batchRecords.entries()) {
    const prev = byKey.get(matchKey);
    if (!prev) {
      inserted++;
      byKey.set(matchKey, batchRec);
    } else {
      const merged = buildMappedBooking(
        {
          BookingId: batchRec.bookingId,
          'Booking type Package': batchRec.bookingType,
          'booking created date': batchRec.createdDate,
          'booking time': batchRec.bookingTime,
          'Timelogs: CreatedAt': batchRec.timelogCreatedAt,
          'booking Medium': batchRec.medium,
          'booking status': batchRec.status,
          'Customer ID': batchRec.customerId,
          'Customer Name': batchRec.customerName,
          'Customer Number': batchRec.customerNumber,
          'Partner ID': batchRec.partnerId,
          'Partner Name': batchRec.partnerName,
          city: batchRec.city,
          'quadrant name': batchRec.quadrantName,
          'service name': batchRec.serviceName,
          'service amount': batchRec.serviceAmount,
          Rescheduled: batchRec.rescheduled,
          'cancelNotes partner source': batchRec.partnerSource,
          'cancelNotes partner note': batchRec.partnerNote,
          'cancelNotes partner comment': batchRec.partnerComment,
          'cancelNotes partner createdBy': batchRec.partnerCreatedBy,
          'cancelNotes partner createdAt': batchRec.partnerCreatedAt,
          'cancelNotes partner evidence': batchRec.partnerEvidence,
          'cancelNotes customer source': batchRec.customerSource,
          'cancelNotes customer note': batchRec.customerNote,
          'cancelNotes customer comment': batchRec.customerComment,
          'cancelNotes customer createdBy': batchRec.customerCreatedBy,
          'cancelNotes customer createdAt': batchRec.customerCreatedAt,
          'cancelNotes hoora source': batchRec.hooraSource,
          'cancelNotes hoora note': batchRec.hooraNote,
          'cancelNotes hoora comment': batchRec.hooraComment,
          'cancelNotes hoora createdBy': batchRec.hooraCreatedBy,
          'cancelNotes hoora createdAt': batchRec.hooraCreatedAt,
          ...(batchRec.sourceNoteGroup === 'flat'
            ? {
                'cancellation source': batchRec.cancellationSource,
                'cancellation reason': batchRec.cancellationReason,
                'cancellation comment': batchRec.cancellationComment,
                'cancelled by': batchRec.cancelledBy,
                'cancelled at': batchRec.cancelledAt,
              }
            : {}),
          ...batchRec.extraFields,
        },
        undefined,
        prev,
        nowIso,
        nowIst,
      );
      if (merged) {
        updated++;
        byKey.set(matchKey, merged);
      }
    }
  }

  saveBookings([...byKey.values()]);
  return {
    fetched: objects.length,
    inserted,
    updated,
    skipped,
    duplicatesInBatch,
    conflicts,
    emptyResponse: false,
  };
}

export function importDatasetText(
  rawText: string,
  fileName: string,
  mapping?: ColumnMapping,
): ImportResult {
  if (!rawText.trim()) {
    throw new Error('The uploaded file is empty.');
  }
  const formatHint: 'csv' | 'json' = fileName.toLowerCase().endsWith('.json') ? 'json' : 'csv';
  const objects = parseDatasetObjects(rawText, formatHint);
  return mergeIncomingRecords(objects, mapping);
}

export function updateBookingAudit(
  bookingId: string,
  patch: {
    auditStatus?: string;
    auditRemarks?: string;
    customValues?: Record<string, string>;
    updatedBy?: string;
  },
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
    hist.push({ bookingId, changedField: 'auditStatus', previousValue: prev.auditStatus, newValue: nextStatus, actionType: 'audit_status_update', createdAt: now, updatedBy: patch.updatedBy });
  }
  if (nextRemarks !== prev.auditRemarks) {
    hist.push({ bookingId, changedField: 'auditRemarks', previousValue: prev.auditRemarks, newValue: nextRemarks, actionType: 'audit_remarks_update', createdAt: now, updatedBy: patch.updatedBy });
  }
  if (patch.customValues) {
    const colMap = new Map(loadCustomColumns().map((c) => [c.key, c.name]));
    for (const [k, v] of Object.entries(patch.customValues)) {
      const oldV = prev.customValues?.[k] ?? '';
      if (oldV !== v) {
        hist.push({ bookingId, changedField: `custom:${colMap.get(k) || k}`, previousValue: oldV, newValue: v, actionType: 'custom_value_update', createdAt: now, updatedBy: patch.updatedBy });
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
    auditUpdatedBy: patch.updatedBy ?? prev.auditUpdatedBy,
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
