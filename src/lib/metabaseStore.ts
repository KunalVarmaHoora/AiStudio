import type {
  ColumnMapping,
  DetectedFieldInfo,
  MappingTargetKey,
  MetabaseConfig,
  SyncRunSummary,
} from '../types/audit';

// Separate storage key from cancellation/audit records and authentication accounts.
export const STORAGE_METABASE_CONFIG = 'hoora_metabase_config_v1';

export const DEFAULT_METABASE_URL =
  'https://metabase.admin.hoora.in/public/question/0b52057a-4baa-4b42-b874-43d782be09c7.json';

export const AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const PROXY_ENDPOINT = '/api/metabase-proxy';
const FETCH_TIMEOUT_MS = 20_000;
const APPROVED_HOST = 'metabase.admin.hoora.in';
const PUBLIC_QUESTION_RE =
  /^\/public\/question\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(json|csv)$/i;
const PUBLIC_CARD_API_RE =
  /^\/api\/public\/card\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/query\/(json|csv)$/i;

export interface MappingFieldDefinition {
  key: MappingTargetKey;
  label: string;
  group: 'Core' | 'Customer & Partner' | 'Cancellation';
  required?: boolean;
  aliases: string[];
}

export const MAPPING_DEFINITIONS: MappingFieldDefinition[] = [
  {
    key: 'bookingId',
    label: 'Booking ID',
    group: 'Core',
    required: true,
    aliases: ['BookingId', 'Booking ID', 'booking_id', 'booking-id', 'Order ID', 'order_id', 'id'],
  },
  {
    key: 'createdDate',
    label: 'Created At',
    group: 'Core',
    required: true,
    aliases: [
      'booking created date',
      'Created At',
      'created_at',
      'createdAt',
      'created_date',
      'bookingCreatedDate',
    ],
  },
  {
    key: 'bookingType',
    label: 'Booking Type',
    group: 'Core',
    aliases: ['Booking type Package', 'Booking Type', 'booking_type', 'package_type'],
  },
  {
    key: 'bookingTime',
    label: 'Scheduled Service Date',
    group: 'Core',
    aliases: ['booking time', 'Scheduled Service Date', 'Service Date & Time', 'booking_time', 'slot_time'],
  },
  {
    key: 'timelogCreatedAt',
    label: 'Timelog Created At',
    group: 'Core',
    aliases: ['Timelogs: CreatedAt', 'Timelogs CreatedAt', 'Original Created At', 'timelog_created_at'],
  },
  {
    key: 'medium',
    label: 'Booking Medium',
    group: 'Core',
    aliases: ['booking Medium', 'Booking Medium', 'Medium', 'medium'],
  },
  {
    key: 'status',
    label: 'Booking Status',
    group: 'Core',
    required: true,
    aliases: ['booking status', 'Booking Status', 'status'],
  },
  {
    key: 'city',
    label: 'City',
    group: 'Core',
    aliases: ['city', 'City'],
  },
  {
    key: 'quadrantName',
    label: 'Quadrant',
    group: 'Core',
    aliases: ['quadrant name', 'Quadrant', 'quadrant_name', 'zone'],
  },
  {
    key: 'serviceName',
    label: 'Service Name',
    group: 'Core',
    aliases: ['service name', 'Service Name', 'service_name', 'service'],
  },
  {
    key: 'serviceAmount',
    label: 'Service Amount',
    group: 'Core',
    aliases: ['service amount', 'Service Amount', 'amount', 'price'],
  },
  {
    key: 'rescheduled',
    label: 'Rescheduled',
    group: 'Core',
    aliases: ['Rescheduled', 'rescheduled', 'is_rescheduled'],
  },
  {
    key: 'customerId',
    label: 'Customer ID',
    group: 'Customer & Partner',
    aliases: ['Customer ID', 'customer_id', 'customerId'],
  },
  {
    key: 'customerName',
    label: 'Customer Name',
    group: 'Customer & Partner',
    aliases: ['Customer Name', 'customer_name', 'customerName'],
  },
  {
    key: 'customerNumber',
    label: 'Customer Number',
    group: 'Customer & Partner',
    aliases: ['Customer Number', 'customer_number', 'customerNumber', 'phone'],
  },
  {
    key: 'partnerId',
    label: 'Partner ID',
    group: 'Customer & Partner',
    aliases: ['Partner ID', 'partner_id', 'partnerId'],
  },
  {
    key: 'partnerName',
    label: 'Partner Name',
    group: 'Customer & Partner',
    aliases: ['Partner Name', 'partner_name', 'partnerName'],
  },
  {
    key: 'partnerSource',
    label: 'Cancel Source (Partner Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes partner source', 'cancelNotes.partner.source', 'partner_source', 'Partner Source'],
  },
  {
    key: 'partnerNote',
    label: 'Cancel Note (Partner Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes partner note', 'cancelNotes.partner.note', 'partner_note', 'Partner Note'],
  },
  {
    key: 'partnerComment',
    label: 'Cancel Comment (Partner Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes partner comment', 'cancelNotes.partner.comment', 'partner_comment', 'Partner Comment'],
  },
  {
    key: 'partnerCreatedBy',
    label: 'Cancelled By (Partner Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes partner createdBy', 'cancelNotes.partner.createdBy', 'partner_created_by'],
  },
  {
    key: 'partnerCreatedAt',
    label: 'Cancelled At (Partner Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes partner createdAt', 'cancelNotes.partner.createdAt', 'partner_created_at'],
  },
  {
    key: 'partnerEvidence',
    label: 'Partner Evidence',
    group: 'Cancellation',
    aliases: ['cancelNotes partner evidence', 'cancelNotes.partner.evidence', 'partner_evidence'],
  },
  {
    key: 'customerSource',
    label: 'Cancel Source (Customer Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes customer source', 'cancelNotes.customer.source', 'customer_source', 'Customer Source'],
  },
  {
    key: 'customerNote',
    label: 'Cancel Note (Customer Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes customer note', 'cancelNotes.customer.note', 'customer_note', 'Customer Note'],
  },
  {
    key: 'customerComment',
    label: 'Cancel Comment (Customer Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes customer comment', 'cancelNotes.customer.comment', 'customer_comment', 'Customer Comment'],
  },
  {
    key: 'customerCreatedBy',
    label: 'Cancelled By (Customer Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes customer createdBy', 'cancelNotes.customer.createdBy', 'customer_created_by'],
  },
  {
    key: 'customerCreatedAt',
    label: 'Cancelled At (Customer Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes customer createdAt', 'cancelNotes.customer.createdAt', 'customer_created_at'],
  },
  {
    key: 'hooraSource',
    label: 'Cancel Source (Hoora Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes hoora source', 'cancelNotes.hoora.source', 'hoora_source', 'Hoora Source'],
  },
  {
    key: 'hooraNote',
    label: 'Cancel Note (Hoora Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes hoora note', 'cancelNotes.hoora.note', 'hoora_note', 'Hoora Note'],
  },
  {
    key: 'hooraComment',
    label: 'Cancel Comment (Hoora Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes hoora comment', 'cancelNotes.hoora.comment', 'hoora_comment', 'Hoora Comment'],
  },
  {
    key: 'hooraCreatedBy',
    label: 'Cancelled By (Hoora Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes hoora createdBy', 'cancelNotes.hoora.createdBy', 'hoora_created_by'],
  },
  {
    key: 'hooraCreatedAt',
    label: 'Cancelled At (Hoora Note)',
    group: 'Cancellation',
    aliases: ['cancelNotes hoora createdAt', 'cancelNotes.hoora.createdAt', 'hoora_created_at'],
  },
  {
    key: 'cancellationSource',
    label: 'Cancellation Source (Flat)',
    group: 'Cancellation',
    aliases: ['cancellation source', 'cancellation_source', 'cancel source', 'source'],
  },
  {
    key: 'cancellationReason',
    label: 'Cancellation Reason (Flat)',
    group: 'Cancellation',
    aliases: ['cancellation reason', 'cancellation_reason', 'cancel reason', 'reason'],
  },
  {
    key: 'cancellationComment',
    label: 'Cancellation Comment (Flat)',
    group: 'Cancellation',
    aliases: ['cancellation comment', 'cancellation_comment', 'cancel comment'],
  },
  {
    key: 'cancelledBy',
    label: 'Cancelled By (Flat)',
    group: 'Cancellation',
    aliases: ['cancelled by', 'cancelled_by'],
  },
  {
    key: 'cancelledAt',
    label: 'Cancelled At (Flat)',
    group: 'Cancellation',
    aliases: ['cancelled at', 'cancelled_at'],
  },
];

export function normalizeFieldKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/[._:/-]+/g, ' ')
    .replace(/[^a-z0-9]+/g, '');
}

export function createDefaultMetabaseConfig(): MetabaseConfig {
  return {
    url: DEFAULT_METABASE_URL,
    format: 'json',
    connected: false,
    mapping: {},
    detectedFields: [],
    autoSyncEnabled: true,
    syncPaused: false,
    autoSyncIntervalMs: AUTO_SYNC_INTERVAL_MS,
    lastSyncAt: null,
    nextScheduledSyncAt: null,
    lastSyncStatus: 'idle',
    lastSyncError: null,
    lastSyncSummary: null,
    fetchMode: null,
  };
}

export function loadMetabaseConfig(): MetabaseConfig {
  const defaults = createDefaultMetabaseConfig();
  try {
    const raw = localStorage.getItem(STORAGE_METABASE_CONFIG);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<MetabaseConfig>;
    return {
      ...defaults,
      ...parsed,
      mapping: parsed.mapping && typeof parsed.mapping === 'object' ? parsed.mapping : {},
      detectedFields: Array.isArray(parsed.detectedFields) ? parsed.detectedFields : [],
      autoSyncIntervalMs: AUTO_SYNC_INTERVAL_MS,
    };
  } catch {
    return defaults;
  }
}

export function saveMetabaseConfig(config: MetabaseConfig): MetabaseConfig {
  localStorage.setItem(STORAGE_METABASE_CONFIG, JSON.stringify(config));
  return config;
}

export function validateClientMetabaseUrl(rawUrl: string): {
  ok: true;
  url: string;
  format: 'json' | 'csv';
} | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, error: 'Please enter a Metabase public JSON or CSV URL.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format. Include https:// at the beginning.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS Metabase URLs are supported.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Do not include credentials inside the URL.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== APPROVED_HOST) {
    return {
      ok: false,
      error: `Only approved Metabase host "${APPROVED_HOST}" is permitted by the secure proxy.`,
    };
  }
  const qMatch = PUBLIC_QUESTION_RE.exec(parsed.pathname);
  const cMatch = PUBLIC_CARD_API_RE.exec(parsed.pathname);
  if (!qMatch && !cMatch) {
    return {
      ok: false,
      error:
        'Use a valid Metabase public question URL ending in .json or .csv (or /api/public/card/<uuid>/query/json|csv).',
    };
  }
  const format = ((qMatch?.[1] || cMatch?.[1] || 'json').toLowerCase() === 'csv'
    ? 'csv'
    : 'json') as 'json' | 'csv';
  return { ok: true, url: trimmed, format };
}

function maskSampleValue(field: string, value: string): string {
  const lower = field.toLowerCase();
  if (!value) return '—';
  if (lower.includes('number') || lower.includes('phone')) {
    return value.length > 4 ? `••••${value.slice(-4)}` : '••••';
  }
  if (lower.includes('customer name') || lower === 'customername') {
    return value.length > 2 ? `${value.slice(0, 2)}•••` : '•••';
  }
  return value.length > 42 ? `${value.slice(0, 42)}…` : value;
}

function inferFieldType(values: unknown[]): DetectedFieldInfo['type'] {
  const nonEmpty = values.filter(
    (v) => v !== null && v !== undefined && !(typeof v === 'string' && v.trim() === ''),
  );
  if (nonEmpty.length === 0) return 'empty';
  const sample = nonEmpty[0];
  if (Array.isArray(sample)) return 'array';
  if (typeof sample === 'boolean') return 'boolean';
  if (typeof sample === 'number') return 'number';
  if (typeof sample === 'object') return 'object';
  const str = String(sample).trim();
  if (/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})/.test(str)) return 'date';
  if (str === 'true' || str === 'false') return 'boolean';
  if (/^-?\d+(?:\.\d+)?$/.test(str) && str.length < 15) return 'number';
  return 'string';
}

export function detectFieldsAndMapping(
  rows: Record<string, string>[],
  existingMapping: ColumnMapping = {},
): {
  detectedFields: DetectedFieldInfo[];
  mapping: ColumnMapping;
  missingRequired: string[];
  ambiguousFields: string[];
} {
  const fieldSet = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      fieldSet.add(key);
    }
  }
  const fields = [...fieldSet];
  const byNorm = new Map<string, string[]>();
  for (const field of fields) {
    const n = normalizeFieldKey(field);
    const list = byNorm.get(n) ?? [];
    list.push(field);
    byNorm.set(n, list);
  }

  const mapping: ColumnMapping = {};
  const mappedSourceToTarget = new Map<string, MappingTargetKey>();
  const ambiguousFields: string[] = [];

  for (const def of MAPPING_DEFINITIONS) {
    const savedSource = existingMapping[def.key];
    if (savedSource && fieldSet.has(savedSource)) {
      mapping[def.key] = savedSource;
      mappedSourceToTarget.set(savedSource, def.key);
      continue;
    }

    const matches: string[] = [];
    for (const alias of def.aliases) {
      const candidates = byNorm.get(normalizeFieldKey(alias));
      if (candidates) {
        for (const c of candidates) {
          if (!matches.includes(c)) matches.push(c);
        }
      }
    }

    if (matches.length > 0) {
      // Pick the first unclaimed match, flagging ambiguity if multiple distinct fields match
      const chosen = matches.find((m) => !mappedSourceToTarget.has(m)) ?? matches[0];
      mapping[def.key] = chosen;
      mappedSourceToTarget.set(chosen, def.key);
      if (matches.length > 1) {
        ambiguousFields.push(`${def.label}: ${matches.join(', ')}`);
      }
    }
  }

  const detectedFields: DetectedFieldInfo[] = fields.map((field) => {
    const vals = rows.map((r) => r[field]);
    const nonNull = vals.filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
    const firstNonEmpty = nonNull.length > 0 ? String(nonNull[0]).trim() : '';
    const mappedTo = mappedSourceToTarget.get(field) ?? null;
    const isAmbiguous = ambiguousFields.some((entry) => entry.includes(field));
    return {
      field,
      type: inferFieldType(vals),
      nonNullCount: nonNull.length,
      samplePreview: maskSampleValue(field, firstNonEmpty),
      mappedTo,
      ambiguous: isAmbiguous,
    };
  });

  const missingRequired: string[] = [];
  if (!mapping.bookingId) missingRequired.push('Booking ID');
  if (!mapping.createdDate) missingRequired.push('Created At');
  if (!mapping.status) missingRequired.push('Booking Status');
  const hasAnyCancelSource = Boolean(
    mapping.partnerSource ||
      mapping.customerSource ||
      mapping.hooraSource ||
      mapping.cancellationSource,
  );
  if (!hasAnyCancelSource) {
    missingRequired.push('Cancellation Source');
  }

  return { detectedFields, mapping, missingRequired, ambiguousFields };
}

export async function fetchMetabaseText(rawUrl: string): Promise<{
  text: string;
  format: 'json' | 'csv';
  fetchMode: 'direct' | 'proxy';
}> {
  const checked = validateClientMetabaseUrl(rawUrl);
  if (!checked.ok) {
    throw new Error(checked.error);
  }

  const controllerDirect = new AbortController();
  const directTimer = setTimeout(() => controllerDirect.abort(), 8_000);
  let directFailureNote = '';
  try {
    const directRes = await fetch(checked.url, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      signal: controllerDirect.signal,
      headers: {
        Accept: checked.format === 'csv' ? 'text/csv,text/plain' : 'application/json',
      },
    });
    if (directRes.ok) {
      const ct = (directRes.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('json') || ct.includes('csv') || ct.includes('text/plain')) {
        const text = await directRes.text();
        if (text.trim()) {
          return {
            text,
            format: ct.includes('csv') ? 'csv' : checked.format,
            fetchMode: 'direct',
          };
        }
      }
      directFailureNote = `Direct browser fetch returned an unexpected content type (${ct || 'unknown'}).`;
    } else if (directRes.status === 404) {
      throw new Error(
        'Metabase returned HTTP 404. This public question link may have been disabled, archived, or regenerated with a new URL.',
      );
    } else {
      directFailureNote = `Direct browser fetch returned HTTP ${directRes.status}.`;
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('HTTP 404')) {
      throw err;
    }
    // Expected when Metabase blocks cross-origin browser reads (no Access-Control-Allow-Origin).
    directFailureNote =
      err instanceof Error && err.name === 'AbortError'
        ? 'Direct browser fetch timed out.'
        : 'Direct browser fetch was blocked (likely CORS: Metabase does not send Access-Control-Allow-Origin).';
    // Fall through to the strictly allowlisted Cloudflare Pages Function proxy.
  } finally {
    clearTimeout(directTimer);
  }

  const controllerProxy = new AbortController();
  const proxyTimer = setTimeout(() => controllerProxy.abort(), FETCH_TIMEOUT_MS);
  try {
    const proxyUrl = `${PROXY_ENDPOINT}?url=${encodeURIComponent(checked.url)}`;
    const proxyRes = await fetch(proxyUrl, {
      method: 'GET',
      credentials: 'same-origin',
      signal: controllerProxy.signal,
    });
    const text = await proxyRes.text();
    if (!proxyRes.ok) {
      let message = `Proxy request failed with HTTP ${proxyRes.status}.`;
      try {
        const parsed = JSON.parse(text) as { error?: string };
        if (parsed.error) message = parsed.error;
      } catch {
        // Keep generic message
      }
      if (proxyRes.status === 404 && !message.includes('disabled')) {
        throw new Error(
          'Metabase returned HTTP 404. This public question link may have been disabled, archived, or regenerated with a new URL.',
        );
      }
      if (directFailureNote && (proxyRes.status === 503 || proxyRes.status === 401 || proxyRes.status === 403)) {
        throw new Error(`${directFailureNote} Fallback proxy: ${message}`);
      }
      throw new Error(message);
    }
    const headerFmt = proxyRes.headers.get('X-Metabase-Format');
    const ct = (proxyRes.headers.get('content-type') || '').toLowerCase();
    const resolvedFormat: 'json' | 'csv' =
      headerFmt === 'csv' || ct.includes('csv') ? 'csv' : checked.format;
    return { text, format: resolvedFormat, fetchMode: 'proxy' };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Metabase sync timed out. Please try again.');
    }
    throw err instanceof Error
      ? err
      : new Error('Unable to fetch Metabase data. You can still upload CSV/JSON manually.');
  } finally {
    clearTimeout(proxyTimer);
  }
}

export function buildNextScheduledSyncIso(fromIso: string | null = null): string {
  const baseMs = fromIso ? Date.parse(fromIso) : Date.now();
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(safeBase + AUTO_SYNC_INTERVAL_MS).toISOString();
}

export function isCatchUpSyncDue(config: MetabaseConfig, nowMs = Date.now()): boolean {
  if (!config.connected || !config.autoSyncEnabled || config.syncPaused) return false;
  if (!config.url) return false;
  if (!config.lastSyncAt) return true;
  const lastMs = Date.parse(config.lastSyncAt);
  if (!Number.isFinite(lastMs)) return true;
  return nowMs - lastMs >= config.autoSyncIntervalMs;
}

export function isScheduledSyncDue(config: MetabaseConfig, nowMs = Date.now()): boolean {
  if (!config.connected || !config.autoSyncEnabled || config.syncPaused) return false;
  if (!config.url) return false;
  if (config.nextScheduledSyncAt) {
    const nextMs = Date.parse(config.nextScheduledSyncAt);
    if (Number.isFinite(nextMs)) {
      return nowMs >= nextMs;
    }
  }
  return isCatchUpSyncDue(config, nowMs);
}

export function emptySyncSummary(): SyncRunSummary {
  return {
    fetched: 0,
    inserted: 0,
    updated: 0,
    skipped: 0,
    duplicatesInBatch: 0,
    conflicts: 0,
    emptyResponse: true,
    missingRequired: [],
    ambiguousFields: [],
  };
}
