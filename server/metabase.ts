import crypto from 'node:crypto';
import net from 'node:net';

export type SourceType = 'csv' | 'json' | 'api';
export type AuthHeaderName = 'x-api-key' | 'x-metabase-session' | 'authorization';

export interface CanonicalFieldDef {
  key: string;
  label: string;
  required?: boolean;
  aliases: string[];
}

export const CANONICAL_FIELDS: CanonicalFieldDef[] = [
  { key: 'booking_id', label: 'BookingId', required: true, aliases: ['bookingid', 'booking_id', 'id'] },
  { key: 'booking_type', label: 'Booking type Package', aliases: ['booking type package', 'booking_type', 'package', 'booking type'] },
  { key: 'created_date_raw', label: 'booking created date', aliases: ['booking created date', 'created_date', 'createdat', 'created_at'] },
  { key: 'booking_time', label: 'booking time', aliases: ['booking time', 'booking_time', 'scheduled_at'] },
  { key: 'timelog_created_at', label: 'Timelogs: CreatedAt', aliases: ['timelogs: createdat', 'timelog_created_at', 'timelogs createdat'] },
  { key: 'medium', label: 'booking Medium', aliases: ['booking medium', 'medium'] },
  { key: 'status', label: 'booking status', required: true, aliases: ['booking status', 'status', 'booking_status'] },
  { key: 'customer_id', label: 'Customer ID', aliases: ['customer id', 'customer_id', 'customerid'] },
  { key: 'city', label: 'city', aliases: ['city', 'city_name'] },
  { key: 'quadrant_name', label: 'quadrant name', aliases: ['quadrant name', 'quadrant_name', 'quadrant'] },
  { key: 'service_name', label: 'service name', aliases: ['service name', 'service_name', 'service'] },
  { key: 'service_amount_raw', label: 'service amount', aliases: ['service amount', 'service_amount', 'amount'] },
  { key: 'rescheduled', label: 'Rescheduled', aliases: ['rescheduled', 'is_rescheduled'] },
  { key: 'partner_note', label: 'cancelNotes partner note', aliases: ['cancelnotes partner note', 'partner_note'] },
  { key: 'partner_comment', label: 'cancelNotes partner comment', aliases: ['cancelnotes partner comment', 'partner_comment'] },
  { key: 'partner_created_by', label: 'cancelNotes partner createdBy', aliases: ['cancelnotes partner createdby', 'partner_created_by'] },
  { key: 'partner_created_at', label: 'cancelNotes partner createdAt', aliases: ['cancelnotes partner createdat', 'partner_created_at'] },
  { key: 'partner_source', label: 'cancelNotes partner source', aliases: ['cancelnotes partner source', 'partner_source'] },
  { key: 'customer_note', label: 'cancelNotes customer note', aliases: ['cancelnotes customer note', 'customer_note'] },
  { key: 'customer_comment', label: 'cancelNotes customer comment', aliases: ['cancelnotes customer comment', 'customer_comment'] },
  { key: 'customer_created_at', label: 'cancelNotes customer createdAt', aliases: ['cancelnotes customer createdat', 'customer_created_at'] },
  { key: 'customer_created_by', label: 'cancelNotes customer createdBy', aliases: ['cancelnotes customer createdby', 'customer_created_by'] },
  { key: 'customer_source', label: 'cancelNotes customer source', aliases: ['cancelnotes customer source', 'customer_source'] },
  { key: 'hoora_note', label: 'cancelNotes hoora note', aliases: ['cancelnotes hoora note', 'hoora_note'] },
  { key: 'hoora_comment', label: 'cancelNotes hoora comment', aliases: ['cancelnotes hoora comment', 'hoora_comment'] },
  { key: 'hoora_created_by', label: 'cancelNotes hoora createdBy', aliases: ['cancelnotes hoora createdby', 'hoora_created_by'] },
  { key: 'hoora_created_at', label: 'cancelNotes hoora createdAt', aliases: ['cancelnotes hoora createdat', 'hoora_created_at'] },
  { key: 'hoora_source', label: 'cancelNotes hoora source', aliases: ['cancelnotes hoora source', 'hoora_source'] },
];

export type ColumnMapping = Record<string, string>;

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

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (lower === 'localhost' || lower.endsWith('.localhost') || lower === '0.0.0.0' || lower === '::1') {
    return true;
  }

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
  } else if (ipVersion === 6) {
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrBlockedHost(lower.slice('::ffff:'.length));
    }
  }
  return false;
}

export function validateMetabaseUrl(rawUrl: string, allowPrivateHost: boolean): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Enter a valid http:// or https:// Metabase URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are allowed.');
  }

  if (!allowPrivateHost && isPrivateOrBlockedHost(parsed.hostname)) {
    throw new Error(
      'Private or loopback URLs are blocked by default. Use a public HTTPS Metabase URL or set ALLOW_PRIVATE_METABASE_HOST=true for self-hosted networks.',
    );
  }

  return parsed;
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

  const headers = nonEmpty[0].map((h) => h.trim());
  const rows = nonEmpty.slice(1).map((line) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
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

export function parseJsonPayload(payload: unknown): { headers: string[]; rows: Record<string, string>[] } {
  // Format 1: Metabase native query API response { data: { cols: [...], rows: [[...]] } }
  if (
    payload &&
    typeof payload === 'object' &&
    'data' in payload &&
    (payload as { data?: unknown }).data &&
    typeof (payload as { data?: unknown }).data === 'object'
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
      const rows = dataObj.rows.map((rawRow) => {
        const arr = Array.isArray(rawRow) ? rawRow : [];
        const obj: Record<string, string> = {};
        headers.forEach((h, idx) => {
          if (h) obj[h] = stringifyCell(arr[idx]);
        });
        return obj;
      });
      return { headers, rows };
    }
  }

  // Format 2: Standard JSON array of row objects
  if (Array.isArray(payload)) {
    const headerSet = new Set<string>();
    for (const item of payload) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        for (const k of Object.keys(item)) headerSet.add(k.trim());
      }
    }
    const headers = [...headerSet];
    const rows = payload
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
      .map((item) => {
        const obj: Record<string, string> = {};
        for (const h of headers) {
          obj[h] = stringifyCell(item[h]);
        }
        return obj;
      });
    return { headers, rows };
  }

  // Format 3: Wrapped array { rows: [...] } or { results: [...] }
  if (payload && typeof payload === 'object') {
    const maybeRows =
      (payload as { rows?: unknown; results?: unknown }).rows ??
      (payload as { results?: unknown }).results;
    if (Array.isArray(maybeRows)) {
      return parseJsonPayload(maybeRows);
    }
  }

  throw new Error('Unsupported JSON structure from Metabase. Expected an array of objects or Metabase query data.');
}

export function suggestColumnMapping(headers: string[]): ColumnMapping {
  const normalizedMap = new Map<string, string>();
  for (const h of headers) {
    normalizedMap.set(h.trim().toLowerCase(), h);
  }

  const mapping: ColumnMapping = {};
  for (const field of CANONICAL_FIELDS) {
    const exact = normalizedMap.get(field.label.toLowerCase());
    if (exact) {
      mapping[field.key] = exact;
      continue;
    }
    for (const alias of field.aliases) {
      const matched = normalizedMap.get(alias.toLowerCase());
      if (matched) {
        mapping[field.key] = matched;
        break;
      }
    }
  }
  return mapping;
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
  detectedFormat: 'csv' | 'json';
  latencyMs: number;
}

export async function fetchMetabaseDataset(opts: FetchMetabaseOptions): Promise<MetabaseFetchResult> {
  const targetUrl = validateMetabaseUrl(opts.url, opts.allowPrivateHost);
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

  let currentUrl = targetUrl;
  let response: Response;

  try {
    let redirectsLeft = 3;
    while (true) {
      response = await fetch(currentUrl, {
        method,
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || redirectsLeft <= 0) {
          throw new Error(`Metabase returned redirect (${response.status}) that could not be followed safely.`);
        }
        redirectsLeft--;
        const resolved = new URL(location, currentUrl).toString();
        currentUrl = validateMetabaseUrl(resolved, opts.allowPrivateHost);
        continue;
      }
      break;
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Metabase request timed out after 30 seconds.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    throw new Error(`Metabase responded with HTTP ${response.status} ${response.statusText}.`);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text();
  const latencyMs = Date.now() - startedAt;

  const looksLikeJson =
    opts.sourceType === 'json' ||
    contentType.includes('application/json') ||
    /^\s*[\[{]/.test(rawText);

  if (opts.sourceType === 'csv' && !contentType.includes('application/json')) {
    const parsed = parseCsvMatrix(rawText);
    return { ...parsed, detectedFormat: 'csv', latencyMs };
  }

  if (looksLikeJson) {
    const parsedJson = JSON.parse(rawText) as unknown;
    const parsed = parseJsonPayload(parsedJson);
    return { ...parsed, detectedFormat: 'json', latencyMs };
  }

  const parsed = parseCsvMatrix(rawText);
  return { ...parsed, detectedFormat: 'csv', latencyMs };
}

export function applyColumnMapping(
  row: Record<string, string>,
  mapping: ColumnMapping,
): Record<string, string> {
  const mapped: Record<string, string> = {};
  for (const field of CANONICAL_FIELDS) {
    const sourceCol = mapping[field.key];
    mapped[field.key] = sourceCol ? (row[sourceCol] ?? '') : (row[field.label] ?? '');
  }
  return mapped;
}
