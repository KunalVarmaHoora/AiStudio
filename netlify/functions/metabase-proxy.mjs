const DEFAULT_ALLOWED_HOSTS = ['metabase.admin.hoora.in'];
const PUBLIC_QUESTION_RE =
  /^\/public\/question\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(json|csv)$/i;
const PUBLIC_CARD_API_RE =
  /^\/api\/public\/card\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/query\/(json|csv)$/i;

const MAX_REDIRECTS = 3;
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RESPONSE_BYTES = 15 * 1024 * 1024; // 15 MB

function getAllowedHosts() {
  const envRaw =
    typeof process !== 'undefined' && process.env?.METABASE_ALLOWED_HOSTS
      ? process.env.METABASE_ALLOWED_HOSTS
      : '';
  const extra = envRaw
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_ALLOWED_HOSTS, ...extra]);
}

function isIpLiteral(hostname) {
  const clean = hostname.replace(/^\[|\]$/g, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) return true;
  if (clean.includes(':')) return true;
  return false;
}

export function validateMetabaseUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { ok: false, error: 'Missing Metabase URL.' };
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length > 1024) {
    return { ok: false, error: 'Metabase URL is too long.' };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS Metabase URLs are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Credentials inside URLs are not allowed.' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, error: 'Non-standard ports are not allowed.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || isIpLiteral(host)) {
    return { ok: false, error: 'Local or IP-literal hosts are not allowed.' };
  }

  const allowedHosts = getAllowedHosts();
  if (!allowedHosts.has(host)) {
    return {
      ok: false,
      error: `Host "${host}" is not on the approved Metabase allowlist.`,
    };
  }

  const pathname = parsed.pathname;
  const matchQuestion = PUBLIC_QUESTION_RE.exec(pathname);
  const matchCard = PUBLIC_CARD_API_RE.exec(pathname);
  if (!matchQuestion && !matchCard) {
    return {
      ok: false,
      error:
        'Only approved Metabase public question (.json / .csv) or card query paths are allowed.',
    };
  }

  // Allow empty query string or strictly Metabase's optional "parameters" param.
  const cleanSearch = new URLSearchParams();
  for (const [key, value] of parsed.searchParams.entries()) {
    if (key === 'parameters' && value.length <= 2048) {
      cleanSearch.append(key, value);
    } else if (key !== '') {
      return { ok: false, error: `Unsupported query parameter "${key}".` };
    }
  }

  const normalized = `https://${host}${pathname}${cleanSearch.toString() ? `?${cleanSearch.toString()}` : ''}`;
  const format = (matchQuestion?.[1] || matchCard?.[1] || 'json').toLowerCase();
  return { ok: true, url: normalized, format };
}

async function readBodyWithLimit(response, maxBytes) {
  if (!response.body) {
    const text = await response.text();
    const bytes = new TextEncoder().encode(text).byteLength;
    if (bytes > maxBytes) {
      throw new Error('Metabase response exceeds the 15 MB size limit.');
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('Metabase response exceeds the 15 MB size limit.');
    }
    chunks.push(value);
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(combined);
}

export async function fetchMetabaseSafely(rawUrl) {
  const initial = validateMetabaseUrl(rawUrl);
  if (!initial.ok) {
    return { status: 400, contentType: 'application/json', body: JSON.stringify({ error: initial.error }) };
  }

  let currentUrl = initial.url;
  let detectedFormat = initial.format;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const upstream = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept:
            detectedFormat === 'csv'
              ? 'text/csv,text/plain;q=0.9'
              : 'application/json;q=1.0,text/plain;q=0.2',
        },
      });

      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get('location');
        if (!location) {
          return {
            status: 502,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'Metabase returned a redirect without a target URL.' }),
          };
        }
        if (hop === MAX_REDIRECTS) {
          return {
            status: 502,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'Too many redirects from Metabase endpoint.' }),
          };
        }
        const resolved = new URL(location, currentUrl).toString();
        const checked = validateMetabaseUrl(resolved);
        if (!checked.ok) {
          return {
            status: 502,
            contentType: 'application/json',
            body: JSON.stringify({ error: `Blocked unsafe redirect: ${checked.error}` }),
          };
        }
        currentUrl = checked.url;
        detectedFormat = checked.format;
        continue;
      }

      if (!upstream.ok) {
        return {
          status: upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
          contentType: 'application/json',
          body: JSON.stringify({
            error: `Metabase returned HTTP ${upstream.status}.`,
          }),
        };
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      const isAllowedType =
        contentType.includes('application/json') ||
        contentType.includes('text/csv') ||
        contentType.includes('text/plain');
      if (!isAllowedType) {
        return {
          status: 502,
          contentType: 'application/json',
          body: JSON.stringify({
            error: `Unexpected content type from Metabase: "${contentType || 'unknown'}".`,
          }),
        };
      }

      const bodyText = await readBodyWithLimit(upstream, MAX_RESPONSE_BYTES);
      return {
        status: 200,
        contentType: contentType.includes('json')
          ? 'application/json; charset=utf-8'
          : 'text/csv; charset=utf-8',
        body: bodyText,
        resolvedFormat: detectedFormat,
      };
    }

    return {
      status: 502,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Unable to complete Metabase request.' }),
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      status: isAbort ? 504 : 502,
      contentType: 'application/json',
      body: JSON.stringify({
        error: isAbort
          ? 'Metabase request timed out after 20 seconds.'
          : err instanceof Error
            ? err.message
            : 'Unable to fetch data from Metabase.',
      }),
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function handler(event) {
  const headers = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };

  if (event.httpMethod !== 'GET') {
    return {
      statusCode: 405,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ error: 'Method not allowed. Use GET.' }),
    };
  }

  const targetUrl = event.queryStringParameters?.url || '';
  const result = await fetchMetabaseSafely(targetUrl);

  return {
    statusCode: result.status,
    headers: {
      ...headers,
      'Content-Type': result.contentType,
      ...(result.resolvedFormat ? { 'X-Metabase-Format': result.resolvedFormat } : {}),
    },
    body: result.body,
  };
}
