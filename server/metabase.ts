import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

export type SourceType = 'csv' | 'json' | 'api';
export type AuthHeaderName = 'x-api-key' | 'x-metabase-session' | 'authorization';
export type DetectedDataType = 'string' | 'number' | 'boolean' | 'date' | 'json' | 'null';

export interface CanonicalFieldDef {
  key: string;
  label: string;
  category: 'core' | 'cancellation' | 'party';
  required?: boolean;
  aliases: string[];
}

export interface DetectedFieldInfo {
  fieldPath: string;
  normalizedName: string;
  dataType: DetectedDataType;
  sampleValue: string;
  nullable: boolean;
  mappedTo: string;
  ambiguousCandidates: string[];
}

export type ColumnMapping = Record<string, string>;

const MAX_RESPONSE_BYTES = 25 * 1024 * 1024; // 25 MB safeguard

export const CANONICAL_FIELDS: CanonicalFieldDef[] = [
  {
    key: 'booking_id',
    label: 'Booking ID',
    category: 'core',
    required: true,
    aliases: ['bookingid', 'booking id', 'booking_id'],
  },
  {
    key: 'booking_type',
    label: 'Booking Type',
    category: 'core',
    aliases: ['booking type package', 'booking type', 'booking_type', 'bookingtype', 'package type'],
  },
  {
    key: 'created_date_raw',
    label: 'Created At',
    category: 'core',
    required: true,
    aliases: ['booking created date', 'created at', 'created_at', 'createdat', 'created date', 'created_date'],
  },
  {
    key: 'booking_time',
    label: 'Service Date & Time',
    category: 'core',
    aliases: ['booking time', 'booking_time', 'service date time', 'service date & time', 'scheduled at', 'scheduled_at'],
  },
  {
    key: 'timelog_created_at',
    label: 'Original Created At',
    category: 'core',
    aliases: ['Timelogs: CreatedAt', 'timelog_created_at', 'original created at'],
  },
  {
    key: 'medium',
    label: 'Booking Medium',
    category: 'core',
    aliases: ['booking Medium', 'booking_medium', 'medium'],
  },
  {
    key: 'status',
    label: 'Booking Status',
    category: 'core',
    required: true,
    aliases: ['booking status', 'booking_status', 'status'],
  },
  {
    key: 'customer_id',
    label: 'Customer ID',
    category: 'party',
    aliases: ['Customer ID', 'customer_id', 'customerId'],
  },
  {
    key: 'customer_name',
    label: 'Customer Name',
    category: 'party',
    aliases: ['Customer Name', 'customer_name', 'customerName'],
  },
  {
    key: 'customer_number',
    label: 'Customer Number',
    category: 'party',
    aliases: ['Customer Number', 'customer_number', 'customerNumber', 'customer phone', 'customer mobile'],
  },
  {
    key: 'partner_id',
    label: 'Partner ID',
    category: 'party',
    aliases: ['Partner ID', 'partner_id', 'partnerId', 'sp id'],
  },
  {
    key: 'partner_name',
    label: 'Partner Name',
    category: 'party',
    aliases: ['Partner Name', 'partner_name', 'partnerName', 'sp name'],
  },
  {
    key: 'city',
    label: 'City',
    category: 'core',
    aliases: ['city', 'city name', 'city_name'],
  },
  {
    key: 'quadrant_name',
    label: 'Quadrant',
    category: 'core',
    aliases: ['quadrant name', 'quadrant_name', 'quadrant'],
  },
  {
    key: 'service_name',
    label: 'Service Name',
    category: 'core',
    aliases: ['service name', 'service_name', 'serviceName', 'service'],
  },
  {
    key: 'service_amount_raw',
    label: 'Service Amount',
    category: 'core',
    aliases: ['service amount', 'service_amount', 'serviceAmount', 'amount'],
  },
  {
    key: 'rescheduled',
    label: 'Rescheduled',
    category: 'core',
    aliases: ['Rescheduled', 'is rescheduled', 'is_rescheduled'],
  },
  {
    key: 'partner_note',
    label: 'Partner Cancel Note',
    category: 'cancellation',
    aliases: ['cancelNotes partner note', 'cancel notes partner note', 'partner note', 'partner_note'],
  },
  {
    key: 'partner_comment',
    label: 'Partner Cancel Comment',
    category: 'cancellation',
    aliases: ['cancelNotes partner comment', 'cancel notes partner comment', 'partner comment', 'partner_comment'],
  },
  {
    key: 'partner_created_by',
    label: 'Partner Cancelled By',
    category: 'cancellation',
    aliases: ['cancelNotes partner createdBy', 'cancel notes partner created by', 'partner created by', 'partner_created_by'],
  },
  {
    key: 'partner_created_at',
    label: 'Partner Cancelled At',
    category: 'cancellation',
    aliases: ['cancelNotes partner createdAt', 'cancel notes partner created at', 'partner created at', 'partner_created_at'],
  },
  {
    key: 'partner_source',
    label: 'Partner Cancel Source',
    category: 'cancellation',
    aliases: ['cancelNotes partner source', 'cancel notes partner source', 'partner source', 'partner_source'],
  },
  {
    key: 'partner_evidence',
    label: 'Partner Evidence',
    category: 'cancellation',
    aliases: ['cancelNotes partner evidence', 'cancel notes partner evidence', 'partner evidence', 'partner_evidence'],
  },
  {
    key: 'customer_note',
    label: 'Customer Cancel Note',
    category: 'cancellation',
    aliases: ['cancelNotes customer note', 'cancel notes customer note', 'customer note', 'customer_note'],
  },
  {
    key: 'customer_comment',
    label: 'Customer Cancel Comment',
    category: 'cancellation',
    aliases: ['cancelNotes customer comment', 'cancel notes customer comment', 'customer comment', 'customer_comment'],
  },
  {
    key: 'customer_created_at',
    label: 'Customer Cancelled At',
    category: 'cancellation',
    aliases: ['cancelNotes customer createdAt', 'cancel notes customer created at', 'customer created at', 'customer_created_at'],
  },
  {
    key: 'customer_created_by',
    label: 'Customer Cancelled By',
    category: 'cancellation',
    aliases: ['cancelNotes customer createdBy', 'cancel notes customer created by', 'customer created by', 'customer_created_by'],
  },
  {
    key: 'customer_source',
    label: 'Customer Cancel Source',
    category: 'cancellation',
    aliases: ['cancelNotes customer source', 'cancel notes customer source', 'customer source', 'customer_source'],
  },
  {
    key: 'hoora_note',
    label: 'Hoora Cancel Note',
    category: 'cancellation',
    aliases: ['cancelNotes hoora note', 'cancel notes hoora note', 'hoora note', 'hoora_note'],
  },
  {
    key: 'hoora_comment',
    label: 'Hoora Cancel Comment',
    category: 'cancellation',
    aliases: ['cancelNotes hoora comment', 'cancel notes hoora comment', 'hoora comment', 'hoora_comment'],
  },
  {
    key: 'hoora_created_by',
    label: 'Hoora Cancelled By',
    category: 'cancellation',
    aliases: ['cancelNotes hoora createdBy', 'cancel notes hoora created by', 'hoora created by', 'hoora_created_by'],
  },
  {
    key: 'hoora_created_at',
    label: 'Hoora Cancelled At',
    category: 'cancellation',
    aliases: ['cancelNotes hoora createdAt', 'cancel notes hoora created at', 'hoora created at', 'hoora_created_at'],
  },
  {
    key: 'hoora_source',
    label: 'Hoora Cancel Source',
    category: 'cancellation',
    aliases: ['cancelNotes hoora source', 'cancel notes hoora source', 'hoora source', 'hoora_source'],
  },
  {
    key: 'flat_source',
    label: 'Cancellation Source (Flat)',
    category: 'cancellation',
    aliases: ['cancellation source', 'cancellation_source', 'cancel source', 'cancel_source'],
  },
  {
    key: 'flat_reason',
    label: 'Cancellation Reason (Flat)',
    category: 'cancellation',
    aliases: ['cancellation reason', 'cancellation_reason', 'cancellation note', 'cancel reason'],
  },
  {
    key: 'flat_comment',
    label: 'Cancellation Comment (Flat)',
    category: 'cancellation',
    aliases: ['cancellation comment', 'cancellation_comment', 'cancel comment'],
  },
  {
    key: 'flat_cancelled_by',
    label: 'Cancelled By (Flat)',
    category: 'cancellation',
    aliases: ['cancelled by', 'canceled by', 'cancelled_by', 'cancellation createdBy'],
  },
  {
    key: 'flat_cancelled_at',
    label: 'Cancelled At (Flat)',
    category: 'cancellation',
    aliases: ['cancelled at', 'canceled at', 'cancelled_at', 'cancellation createdAt'],
  },
];

export const PROTECTED_SOURCE_LABELS = new Set(
  CANONICAL_FIELDS.flatMap((f) => [normalizeFieldName(f.label), normalizeFieldName(f.key)]),
);

export function normalizeFieldName(raw: string): string {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[._:/-]+/g, ' ')
    .replace(/&/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function encryptSecret(plaintext: string, key: Buffer): string {
  if (!plaintext) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string, key: Buffer): string {
  if (!payload) return '';
  const parts = payload.split(':');
  if (parts.length !== 3) return '';
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
}

function isPrivateIpAddress(address: string): boolean {
  const lower = address.toLowerCase().replace(/^\[|\]$/g, '');
  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const octets = lower.split('.').map(Number);
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n))) return true;
    const [a, b] = octets;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (ipVersion === 6) {
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) return true;
    if (lower.startsWith('::ffff:')) {
      return isPrivateIpAddress(lower.slice('::ffff:'.length));
    }
    return false;
  }
  return false;
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === '0.0.0.0' ||
    lower === '::1'
  ) {
    return true;
  }
  if (net.isIP(lower)) {
    return isPrivateIpAddress(lower);
  }
  return false;
}

export function validateMetabaseUrl(rawUrl: string, allowPrivateHost: boolean): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Enter a valid http:// or https:// data source URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are allowed.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not allowed.');
  }

  if (!allowPrivateHost && isPrivateOrBlockedHost(parsed.hostname)) {
    throw new Error(
      'Private or loopback URLs are blocked by default. Use a public HTTPS Metabase URL or set ALLOW_PRIVATE_METABASE_HOST=true for self-hosted networks.',
    );
  }

  return parsed;
}

async function assertSafeResolvedTarget(targetUrl: URL, allowPrivateHost: boolean): Promise<void> {
  if (allowPrivateHost) return;
  const host = targetUrl.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) {
      throw new Error('Target IP address is private or blocked by SSRF policy.');
    }
    return;
  }
  try {
    const records = await dns.lookup(host, { all: true });
    for (const rec of records) {
      if (isPrivateIpAddress(rec.address)) {
        throw new Error(`Resolved IP address (${rec.address}) for ${host} is blocked by SSRF policy.`);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('SSRF')) {
      throw err;
    }
    // Allow fetch to surface genuine DNS errors cleanly if lookup fails
  }
}

export function parseCsvMatrix(input: string): { headers: string[]; rows: Record<string, string>[] } {
  const cleaned = input.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return { headers: [], rows: [] };

  const out: string[][] = [[]];
  let value = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '"') {
      if (inQuotes && cleaned[i + 1] === '"') {
        value += '"';
        i++;
      } else if (inQuotes || !value) {
        inQuotes = !inQuotes;
      } else {
        value += ch;
      }
    } else if (!inQuotes && (ch === ',' || ch === '\n')) {
      out[out.length - 1].push(value);
      value = '';
      if (ch === '\n') out.push([]);
    } else if (ch !== '\r' || inQuotes) {
      value += ch;
    }
  }
  if (inQuotes) {
    throw new Error('Malformed CSV response: unclosed quote.');
  }
  out[out.length - 1].push(value);

  const nonEmpty = out.filter((r) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length === 0) return { headers: [], rows: [] };

  const headers = nonEmpty[0].map((h) => h.trim()).filter(Boolean);
  if (headers.length === 0) {
    throw new Error('CSV response does not contain valid column headers.');
  }

  const rows = nonEmpty.slice(1).map((line) => {
    const obj: Record<string, string> = {};
    nonEmpty[0].forEach((rawH, idx) => {
      const h = rawH.trim();
      if (h) obj[h] = line[idx] ?? '';
    });
    return obj;
  });

  return { headers, rows };
}

function stringifyCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return JSON.stringify(val);
}

/**
 * Flattens nested JSON objects into dot-notation paths while preserving primitive/nested arrays as JSON strings.
 */
function flattenJsonObject(
  input: Record<string, unknown>,
  prefix = '',
  out: Record<string, unknown> = {},
): Record<string, unknown> {
  for (const [rawKey, val] of Object.entries(input)) {
    const key = rawKey.trim();
    if (!key) continue;
    const pathKey = prefix ? `${prefix}.${key}` : key;
    if (val && typeof val === 'object' && !Array.isArray(val) && !(val instanceof Date)) {
      const nestedEntries = Object.keys(val as Record<string, unknown>);
      if (nestedEntries.length === 0) {
        out[pathKey] = '{}';
      } else {
        flattenJsonObject(val as Record<string, unknown>, pathKey, out);
      }
    } else {
      out[pathKey] = val;
    }
  }
  return out;
}

function inferValueType(raw: unknown): DetectedDataType {
  if (raw === null || raw === undefined || raw === '') return 'null';
  if (typeof raw === 'boolean') return 'boolean';
  if (typeof raw === 'number') return 'number';
  if (Array.isArray(raw) || typeof raw === 'object') return 'json';

  const s = String(raw).trim();
  if (!s) return 'null';
  if (/^(true|false)$/i.test(s)) return 'boolean';
  if (/^-?\d+(?:\.\d+)?$/.test(s) && s.length <= 15) return 'number';
  if (
    /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(s) ||
    /^\d{2}[/-]\d{2}[/-]\d{4}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/.test(s)
  ) {
    return 'date';
  }
  if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('{') && s.endsWith('}'))) {
    return 'json';
  }
  return 'string';
}

export function detectFieldsFromRows(
  headers: string[],
  rawRows: Record<string, unknown>[],
  mapping: ColumnMapping,
  ambiguousMap: Record<string, string[]> = {},
): DetectedFieldInfo[] {
  const mappedToByHeader = new Map<string, string>();
  for (const [canonKey, sourceHeader] of Object.entries(mapping)) {
    if (sourceHeader) mappedToByHeader.set(sourceHeader, canonKey);
  }

  return headers.map((header) => {
    const observedTypes = new Set<DetectedDataType>();
    let nullable = false;
    let sampleValue = '';

    for (const row of rawRows) {
      const val = row[header];
      const t = inferValueType(val);
      if (t === 'null') {
        nullable = true;
      } else {
        observedTypes.add(t);
        if (!sampleValue) {
          const str = stringifyCell(val).trim();
          sampleValue = str.length > 120 ? `${str.slice(0, 117)}...` : str;
        }
      }
    }

    let dataType: DetectedDataType = 'null';
    if (observedTypes.size === 1) {
      dataType = [...observedTypes][0];
    } else if (observedTypes.size > 1) {
      dataType = observedTypes.has('string') ? 'string' : [...observedTypes][0];
    }

    return {
      fieldPath: header,
      normalizedName: normalizeFieldName(header),
      dataType,
      sampleValue,
      nullable,
      mappedTo: mappedToByHeader.get(header) ?? '',
      ambiguousCandidates: ambiguousMap[header] ?? [],
    };
  });
}

export function parseJsonPayload(payload: unknown): {
  headers: string[];
  rows: Record<string, string>[];
  typedRows: Record<string, unknown>[];
} {
  // Format 1: Metabase native query API response { data: { cols: [...], rows: [[...]] } }
  if (
    payload &&
    typeof payload === 'object' &&
    'data' in payload &&
    (payload as { data?: unknown }).data &&
    typeof (payload as { data?: unknown }).data === 'object' &&
    !Array.isArray((payload as { data?: unknown }).data)
  ) {
    const dataObj = (payload as { data: { cols?: unknown; rows?: unknown } }).data;
    if (Array.isArray(dataObj.cols) && Array.isArray(dataObj.rows)) {
      const headers = dataObj.cols.map((col) => {
        if (col && typeof col === 'object') {
          const c = col as { display_name?: string; name?: string };
          return String(c.display_name || c.name || '').trim();
        }
        return String(col ?? '').trim();
      });
      const typedRows: Record<string, unknown>[] = [];
      const rows = dataObj.rows.map((rawRow) => {
        const arr = Array.isArray(rawRow) ? rawRow : [];
        const obj: Record<string, string> = {};
        const typed: Record<string, unknown> = {};
        headers.forEach((h, idx) => {
          if (h) {
            typed[h] = arr[idx];
            obj[h] = stringifyCell(arr[idx]);
          }
        });
        typedRows.push(typed);
        return obj;
      });
      return { headers: headers.filter(Boolean), rows, typedRows };
    }
  }

  // Format 2: Standard JSON array of row objects (supports nested JSON objects)
  if (Array.isArray(payload)) {
    const flattenedList = payload
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
      .map((item) => flattenJsonObject(item));

    const headerSet = new Set<string>();
    for (const flat of flattenedList) {
      for (const k of Object.keys(flat)) {
        headerSet.add(k);
      }
    }
    const headers = [...headerSet];
    const rows = flattenedList.map((flat) => {
      const obj: Record<string, string> = {};
      for (const h of headers) {
        obj[h] = stringifyCell(flat[h]);
      }
      return obj;
    });
    return { headers, rows, typedRows: flattenedList };
  }

  // Format 3: Wrapped array { rows: [...] } or { results: [...] } or { data: [...] }
  if (payload && typeof payload === 'object') {
    const obj = payload as { rows?: unknown; results?: unknown; data?: unknown };
    const maybeRows = obj.rows ?? obj.results ?? (Array.isArray(obj.data) ? obj.data : undefined);
    if (Array.isArray(maybeRows)) {
      return parseJsonPayload(maybeRows);
    }
  }

  throw new Error('Unsupported JSON structure from endpoint. Expected an array of objects or Metabase query data.');
}

export interface MappingSuggestionResult {
  mapping: ColumnMapping;
  flags: string[];
  ambiguousByHeader: Record<string, string[]>;
}

/**
 * Automatically maps recognized source columns without altering previously confirmed mappings,
 * and flags ambiguous multi-candidate matches for Admin review.
 */
export function suggestColumnMappingWithDiagnostics(
  headers: string[],
  confirmedMapping: ColumnMapping = {},
): MappingSuggestionResult {
  const normalizedBuckets = new Map<string, string[]>();
  for (const h of headers) {
    const norm = normalizeFieldName(h);
    const list = normalizedBuckets.get(norm) ?? [];
    list.push(h);
    normalizedBuckets.set(norm, list);
  }

  const mapping: ColumnMapping = {};
  const usedHeaders = new Set<string>();
  const flags: string[] = [];
  const ambiguousByHeader: Record<string, string[]> = {};

  // 1. Always preserve previously confirmed mappings if present in current headers (or keep confirmed reference)
  for (const field of CANONICAL_FIELDS) {
    const confirmed = confirmedMapping[field.key];
    if (confirmed && headers.includes(confirmed)) {
      mapping[field.key] = confirmed;
      usedHeaders.add(confirmed);
    }
  }

  // 2. Match remaining canonical fields by exact normalized alias precedence
  for (const field of CANONICAL_FIELDS) {
    if (mapping[field.key]) continue;

    const matchingHeaders: string[] = [];
    for (const alias of field.aliases) {
      const normAlias = normalizeFieldName(alias);
      const bucket = normalizedBuckets.get(normAlias) ?? [];
      for (const h of bucket) {
        if (!usedHeaders.has(h) && !matchingHeaders.includes(h)) {
          matchingHeaders.push(h);
        }
      }
      // Also match flattened nested suffix e.g. cancelNotes.partner.source -> cancelnotes partner source
      for (const h of headers) {
        if (usedHeaders.has(h) || matchingHeaders.includes(h)) continue;
        const normHeader = normalizeFieldName(h);
        if (normHeader === normAlias) {
          matchingHeaders.push(h);
        }
      }
    }

    if (matchingHeaders.length > 0) {
      mapping[field.key] = matchingHeaders[0];
      usedHeaders.add(matchingHeaders[0]);

      if (matchingHeaders.length > 1) {
        flags.push(
          `Multiple source columns (${matchingHeaders.join(', ')}) matched '${field.label}'. Selected '${matchingHeaders[0]}'; please verify.`,
        );
        for (const h of matchingHeaders) {
          const list = ambiguousByHeader[h] ?? [];
          list.push(field.key);
          ambiguousByHeader[h] = list;
        }
      }
    }
  }

  // Flag if required fields are missing
  for (const field of CANONICAL_FIELDS) {
    if (field.required && !mapping[field.key]) {
      flags.push(`Required field '${field.label}' was not automatically matched.`);
    }
  }

  return { mapping, flags, ambiguousByHeader };
}

export function suggestColumnMapping(headers: string[], confirmedMapping: ColumnMapping = {}): ColumnMapping {
  return suggestColumnMappingWithDiagnostics(headers, confirmedMapping).mapping;
}

export interface FetchMetabaseOptions {
  sourceType: SourceType;
  url: string;
  httpMethod: 'GET' | 'POST';
  authHeaderName: AuthHeaderName;
  apiKey: string;
  allowPrivateHost: boolean;
  timeoutMs?: number;
}

export interface MetabaseFetchResult {
  headers: string[];
  rows: Record<string, string>[];
  typedRows: Record<string, unknown>[];
  detectedFormat: 'csv' | 'json';
  latencyMs: number;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const contentLen = response.headers.get('content-length');
  if (contentLen && Number(contentLen) > maxBytes) {
    throw new Error(`Endpoint response exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`);
  }

  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error(`Endpoint response exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`);
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`Endpoint response exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`);
      }
      chunks.push(value);
    }
  }

  const merged = Buffer.concat(chunks);
  return merged.toString('utf8');
}

export async function fetchMetabaseDataset(opts: FetchMetabaseOptions): Promise<MetabaseFetchResult> {
  let currentUrl = validateMetabaseUrl(opts.url, opts.allowPrivateHost);
  const headers: Record<string, string> = {
    Accept: opts.sourceType === 'csv' ? 'text/csv, text/plain, */*' : 'application/json, text/csv, */*',
  };

  if (opts.apiKey.trim()) {
    if (opts.authHeaderName === 'authorization') {
      headers.Authorization = opts.apiKey.startsWith('Bearer ')
        ? opts.apiKey.trim()
        : `Bearer ${opts.apiKey.trim()}`;
    } else if (opts.authHeaderName === 'x-metabase-session') {
      headers['X-Metabase-Session'] = opts.apiKey.trim();
    } else {
      headers['x-api-key'] = opts.apiKey.trim();
    }
  }

  const startedAt = Date.now();
  const method = opts.sourceType === 'api' ? opts.httpMethod : 'GET';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30_000);

  let response: Response;

  try {
    let redirectsLeft = 3;
    while (true) {
      await assertSafeResolvedTarget(currentUrl, opts.allowPrivateHost);
      response = await fetch(currentUrl, {
        method,
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || redirectsLeft <= 0) {
          throw new Error(`Endpoint returned redirect (${response.status}) that could not be followed safely.`);
        }
        redirectsLeft--;
        const resolved = new URL(location, currentUrl).toString();
        currentUrl = validateMetabaseUrl(resolved, opts.allowPrivateHost);
        continue;
      }
      break;
    }

    if (!response.ok) {
      const err = new Error(`Data source responded with HTTP ${response.status} ${response.statusText}.`) as Error & {
        status?: number;
      };
      err.status = response.status;
      throw err;
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const rawText = await readBoundedText(response, MAX_RESPONSE_BYTES);
    const latencyMs = Date.now() - startedAt;

    if (!rawText.trim()) {
      return {
        headers: [],
        rows: [],
        typedRows: [],
        detectedFormat: opts.sourceType === 'csv' ? 'csv' : 'json',
        latencyMs,
      };
    }

    const looksLikeJson =
      opts.sourceType === 'json' ||
      contentType.includes('application/json') ||
      /^\s*[\[{]/.test(rawText);

    if (opts.sourceType === 'csv' && !contentType.includes('application/json')) {
      const parsed = parseCsvMatrix(rawText);
      return { ...parsed, typedRows: parsed.rows, detectedFormat: 'csv', latencyMs };
    }

    if (looksLikeJson) {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        throw new Error('Invalid JSON response from data source endpoint.');
      }
      const parsed = parseJsonPayload(parsedJson);
      return { ...parsed, detectedFormat: 'json', latencyMs };
    }

    const parsed = parseCsvMatrix(rawText);
    return { ...parsed, typedRows: parsed.rows, detectedFormat: 'csv', latencyMs };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Data source request timed out after 30 seconds.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchMetabaseDatasetWithRetry(
  opts: FetchMetabaseOptions,
  maxRetries = 2,
): Promise<MetabaseFetchResult> {
  let attempt = 0;
  while (true) {
    try {
      return await fetchMetabaseDataset(opts);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : '';
      const isValidationOrAuthError =
        (status !== undefined && status >= 400 && status < 500) ||
        msg.includes('SSRF') ||
        msg.includes('Private or loopback') ||
        msg.includes('valid http') ||
        msg.includes('Invalid JSON') ||
        msg.includes('Malformed CSV') ||
        msg.includes('exceeds maximum');

      if (attempt >= maxRetries || isValidationOrAuthError) {
        throw err;
      }
      attempt++;
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
}

export function applyColumnMapping(
  row: Record<string, string>,
  mapping: ColumnMapping,
): Record<string, string> {
  const mapped: Record<string, string> = {};
  for (const field of CANONICAL_FIELDS) {
    const sourceCol = mapping[field.key];
    if (sourceCol && Object.prototype.hasOwnProperty.call(row, sourceCol)) {
      mapped[field.key] = row[sourceCol] ?? '';
    } else if (!sourceCol && Object.prototype.hasOwnProperty.call(row, field.label)) {
      mapped[field.key] = row[field.label] ?? '';
    }
  }
  return mapped;
}
