const IST_OFFSET_MS = 330 * 60_000; // Asia/Kolkata is strictly UTC+05:30 with no DST

export interface ParsedTimestamp {
  ok: boolean;
  utcIso: string;
  epochMs: number | null;
  istDate: string;
  istDisplay: string;
  flag: '' | 'missing' | 'invalid';
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toIstDate(epochMs: number): string {
  const ist = new Date(epochMs + IST_OFFSET_MS);
  return `${ist.getUTCFullYear()}-${pad2(ist.getUTCMonth() + 1)}-${pad2(ist.getUTCDate())}`;
}

export function formatIstDisplay(utcIsoOrMs: string | number | null | undefined): string {
  if (utcIsoOrMs === null || utcIsoOrMs === undefined || utcIsoOrMs === '') return '';
  const ms = typeof utcIsoOrMs === 'number' ? utcIsoOrMs : Date.parse(utcIsoOrMs);
  if (!Number.isFinite(ms)) return typeof utcIsoOrMs === 'string' ? utcIsoOrMs : '';
  const ist = new Date(ms + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = pad2(ist.getUTCMonth() + 1);
  const d = pad2(ist.getUTCDate());
  const hh = pad2(ist.getUTCHours());
  const mm = pad2(ist.getUTCMinutes());
  const ss = pad2(ist.getUTCSeconds());
  return `${d}/${m}/${y}, ${hh}:${mm}:${ss} IST`;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Parses timestamps strictly into UTC without fabricating current timestamps for invalid inputs.
 */
export function parseSourceTimestamp(rawInput: string | number | null | undefined): ParsedTimestamp {
  if (rawInput === null || rawInput === undefined) {
    return { ok: false, utcIso: '', epochMs: null, istDate: '', istDisplay: '', flag: 'missing' };
  }

  const raw = String(rawInput).trim();
  if (!raw) {
    return { ok: false, utcIso: '', epochMs: null, istDate: '', istDisplay: '', flag: 'missing' };
  }

  // Numeric epoch seconds or milliseconds
  if (/^\d{10,13}$/.test(raw)) {
    const num = Number(raw);
    const epochMs = raw.length === 10 ? num * 1000 : num;
    if (Number.isFinite(epochMs) && epochMs > 0) {
      const utcIso = new Date(epochMs).toISOString();
      return {
        ok: true,
        utcIso,
        epochMs,
        istDate: toIstDate(epochMs),
        istDisplay: formatIstDisplay(epochMs),
        flag: '',
      };
    }
  }

  // Pure YYYY-MM-DD (interpreted as start of that IST day in UTC or calendar date)
  const ymdOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (ymdOnly) {
    const y = Number(ymdOnly[1]);
    const m = Number(ymdOnly[2]);
    const d = Number(ymdOnly[3]);
    if (!isValidCalendarDate(y, m, d)) {
      return { ok: false, utcIso: '', epochMs: null, istDate: '', istDisplay: '', flag: 'invalid' };
    }
    const epochMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0);
    const utcIso = new Date(epochMs).toISOString();
    return {
      ok: true,
      utcIso,
      epochMs,
      istDate: `${ymdOnly[1]}-${ymdOnly[2]}-${ymdOnly[3]}`,
      istDisplay: formatIstDisplay(epochMs),
      flag: '',
    };
  }

  // DD/MM/YYYY or DD-MM-YYYY with optional HH:mm[:ss]
  const dmyMatch = /^(\d{2})[/-](\d{2})[/-](\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    const hh = Number(dmyMatch[4] ?? 0);
    const mm = Number(dmyMatch[5] ?? 0);
    const ss = Number(dmyMatch[6] ?? 0);
    if (!isValidCalendarDate(y, m, d) || hh > 23 || mm > 59 || ss > 59) {
      return { ok: false, utcIso: '', epochMs: null, istDate: '', istDisplay: '', flag: 'invalid' };
    }
    // Date-time strings without timezone offset from local Indian ops exports are treated as IST
    const epochMs = Date.UTC(y, m - 1, d, hh, mm, ss, 0) - IST_OFFSET_MS;
    const utcIso = new Date(epochMs).toISOString();
    return {
      ok: true,
      utcIso,
      epochMs,
      istDate: toIstDate(epochMs),
      istDisplay: formatIstDisplay(epochMs),
      flag: '',
    };
  }

  // ISO-8601 with explicit timezone or space separator
  const isoCandidate = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(raw)
    ? (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw.replace(' ', 'T') : `${raw.replace(' ', 'T')}Z`)
    : raw;

  // Guard against JS Date silently rolling invalid dates like 2026-02-31
  const isoDatePart = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoCandidate);
  if (isoDatePart) {
    const y = Number(isoDatePart[1]);
    const m = Number(isoDatePart[2]);
    const d = Number(isoDatePart[3]);
    if (!isValidCalendarDate(y, m, d)) {
      return { ok: false, utcIso: '', epochMs: null, istDate: '', istDisplay: '', flag: 'invalid' };
    }
  }

  const parsedMs = Date.parse(isoCandidate);
  if (!Number.isFinite(parsedMs)) {
    return { ok: false, utcIso: '', epochMs: null, istDate: '', istDisplay: '', flag: 'invalid' };
  }

  const utcIso = new Date(parsedMs).toISOString();
  return {
    ok: true,
    utcIso,
    epochMs: parsedMs,
    istDate: toIstDate(parsedMs),
    istDisplay: formatIstDisplay(parsedMs),
    flag: '',
  };
}

/**
 * Converts inclusive YYYY-MM-DD IST calendar bounds into UTC epoch milliseconds.
 */
export function istDateRangeToUtcBounds(
  fromIst?: string,
  toIst?: string,
): { fromMs: number | null; toMs: number | null } {
  let fromMs: number | null = null;
  let toMs: number | null = null;

  if (fromIst) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fromIst.trim());
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (isValidCalendarDate(y, mo, d)) {
        fromMs = Date.UTC(y, mo - 1, d, 0, 0, 0, 0) - IST_OFFSET_MS;
      }
    }
  }

  if (toIst) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(toIst.trim());
    if (m) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const d = Number(m[3]);
      if (isValidCalendarDate(y, mo, d)) {
        toMs = Date.UTC(y, mo - 1, d, 23, 59, 59, 999) - IST_OFFSET_MS;
      }
    }
  }

  return { fromMs, toMs };
}

export function todayIstDate(): string {
  return toIstDate(Date.now());
}

