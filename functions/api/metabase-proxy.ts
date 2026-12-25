export interface ProxyEnv {
  ENABLE_METABASE_PROXY?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  ALLOWED_EMAIL_DOMAIN?: string;
  ALLOWED_EMAILS?: string;
  METABASE_ALLOWED_HOSTS?: string;
  // Local dev only (never set in Cloudflare production or preview environments)
  ALLOW_UNAUTHENTICATED_LOCAL_PROXY?: string;
}

interface CfRequestContext {
  request: Request;
  env: ProxyEnv;
}

interface AccessJwk extends JsonWebKey {
  kid?: string;
}

const DEFAULT_ALLOWED_HOSTS = ['metabase.admin.hoora.in'];
const PUBLIC_QUESTION_RE =
  /^\/public\/question\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(json|csv)$/i;
const PUBLIC_CARD_API_RE =
  /^\/api\/public\/card\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/query\/(json|csv)$/i;

const MAX_REDIRECTS = 3;
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RESPONSE_BYTES = 15 * 1024 * 1024; // 15 MB

const SECURITY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function getAllowedHosts(env: ProxyEnv): Set<string> {
  const extra = (env.METABASE_ALLOWED_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_ALLOWED_HOSTS, ...extra]);
}

function isIpLiteral(hostname: string): boolean {
  const clean = hostname.replace(/^\[|\]$/g, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) return true;
  if (clean.includes(':')) return true;
  return false;
}

function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

export function validateMetabaseUrl(
  rawUrl: string,
  env: ProxyEnv = {},
): { ok: true; url: string; format: 'json' | 'csv' } | { ok: false; error: string } {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { ok: false, error: 'Missing Metabase URL.' };
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length > 1024) {
    return { ok: false, error: 'Metabase URL is too long.' };
  }

  let parsed: URL;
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

  const allowedHosts = getAllowedHosts(env);
  if (!allowedHosts.has(host)) {
    return {
      ok: false,
      error: `Host "${host}" is not on the approved Metabase allowlist.`,
    };
  }

  const matchQuestion = PUBLIC_QUESTION_RE.exec(parsed.pathname);
  const matchCard = PUBLIC_CARD_API_RE.exec(parsed.pathname);
  if (!matchQuestion && !matchCard) {
    return {
      ok: false,
      error:
        'Only approved Metabase public question (.json / .csv) or card query paths are allowed.',
    };
  }

  const cleanSearch = new URLSearchParams();
  for (const [key, value] of parsed.searchParams.entries()) {
    if (key === 'parameters' && value.length <= 2048) {
      cleanSearch.append(key, value);
    } else if (key !== '') {
      return { ok: false, error: `Unsupported query parameter "${key}".` };
    }
  }

  const normalized = `https://${host}${parsed.pathname}${cleanSearch.toString() ? `?${cleanSearch.toString()}` : ''}`;
  const format = ((matchQuestion?.[1] || matchCard?.[1] || 'json').toLowerCase() === 'csv'
    ? 'csv'
    : 'json') as 'json' | 'csv';
  return { ok: true, url: normalized, format };
}

function base64UrlToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function decodeJwtPart<T>(part: string): T {
  const text = new TextDecoder().decode(base64UrlToBytes(part));
  return JSON.parse(text) as T;
}

async function verifyCloudflareAccessJwt(
  token: string,
  env: ProxyEnv,
): Promise<{ ok: true; email: string } | { ok: false; status: number; error: string }> {
  const teamDomain = (env.CF_ACCESS_TEAM_DOMAIN || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const expectedAud = (env.CF_ACCESS_AUD || '').trim();
  if (!teamDomain || !expectedAud) {
    return {
      ok: false,
      status: 503,
      error: 'Cloudflare Access verification is not configured for this environment.',
    };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, error: 'Invalid access token format.' };
  }

  let header: { alg?: string; kid?: string };
  let payload: { iss?: string; aud?: string | string[]; exp?: number; nbf?: number; email?: string };
  try {
    header = decodeJwtPart(parts[0]);
    payload = decodeJwtPart(parts[1]);
  } catch {
    return { ok: false, status: 401, error: 'Unable to parse access token.' };
  }

  if (header.alg !== 'RS256' || !header.kid) {
    return { ok: false, status: 401, error: 'Unsupported access token algorithm.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return { ok: false, status: 401, error: 'Access token has expired.' };
  }
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 30) {
    return { ok: false, status: 401, error: 'Access token is not yet valid.' };
  }

  const expectedIssuer = `https://${teamDomain}`;
  if (payload.iss !== expectedIssuer) {
    return { ok: false, status: 403, error: 'Access token issuer mismatch.' };
  }

  const audList = Array.isArray(payload.aud) ? payload.aud : payload.aud ? [payload.aud] : [];
  if (!audList.includes(expectedAud)) {
    return { ok: false, status: 403, error: 'Access token audience mismatch.' };
  }

  // Fetch Cloudflare Access public JWKS certificates
  const certsRes = await fetch(`${expectedIssuer}/cdn-cgi/access/certs`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!certsRes.ok) {
    return { ok: false, status: 502, error: 'Unable to fetch Cloudflare Access certificates.' };
  }

  const certsData = (await certsRes.json()) as { keys?: AccessJwk[] };
  const jwk = certsData.keys?.find((k) => k.kid === header.kid);
  if (!jwk) {
    return { ok: false, status: 401, error: 'Access token signing key not recognized.' };
  }

  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = base64UrlToBytes(parts[2]);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    signature as BufferSource,
    signedData as BufferSource,
  );
  if (!valid) {
    return { ok: false, status: 401, error: 'Invalid access token signature.' };
  }

  const email = (payload.email || '').trim().toLowerCase();
  const allowedDomain = (env.ALLOWED_EMAIL_DOMAIN || '').trim().toLowerCase().replace(/^@/, '');
  const allowedEmails = (env.ALLOWED_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (allowedEmails.length > 0 && !allowedEmails.includes(email)) {
    return { ok: false, status: 403, error: 'Your account is not authorized for this proxy.' };
  }
  if (allowedDomain && !email.endsWith(`@${allowedDomain}`)) {
    return { ok: false, status: 403, error: 'Email domain is not authorized for this proxy.' };
  }

  return { ok: true, email };
}

async function authorizeRequest(
  request: Request,
  env: ProxyEnv,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const reqUrl = new URL(request.url);
  const isLocalPreviewBypass =
    env.ALLOW_UNAUTHENTICATED_LOCAL_PROXY === 'true' && isLocalHostname(reqUrl.hostname);
  if (isLocalPreviewBypass) {
    return { ok: true };
  }

  // Fail closed until Cloudflare Access is configured and proxy is explicitly enabled
  const hasAccessConfig = Boolean(env.CF_ACCESS_TEAM_DOMAIN?.trim() && env.CF_ACCESS_AUD?.trim());
  const explicitlyEnabled = env.ENABLE_METABASE_PROXY === 'true';

  if (!explicitlyEnabled || !hasAccessConfig) {
    return {
      ok: false,
      status: 503,
      error:
        'Live Metabase proxy is disabled until Cloudflare Access protection (CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD) and ENABLE_METABASE_PROXY=true are configured. Use Manual CSV / JSON Import in the meantime.',
    };
  }

  const jwt = request.headers.get('Cf-Access-Jwt-Assertion') || '';
  if (!jwt) {
    return {
      ok: false,
      status: 401,
      error: 'Authentication required. Access this dashboard through Cloudflare Access.',
    };
  }

  const verified = await verifyCloudflareAccessJwt(jwt, env);
  if (!verified.ok) {
    return verified;
  }
  return { ok: true };
}

async function readBodyWithLimit(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new Error('Metabase response exceeds the 15 MB size limit.');
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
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

export async function fetchMetabaseSafely(rawUrl: string, env: ProxyEnv = {}): Promise<Response> {
  const initial = validateMetabaseUrl(rawUrl, env);
  if (!initial.ok) {
    return jsonResponse({ error: initial.error }, 400);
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
          return jsonResponse({ error: 'Metabase returned a redirect without a target URL.' }, 502);
        }
        if (hop === MAX_REDIRECTS) {
          return jsonResponse({ error: 'Too many redirects from Metabase endpoint.' }, 502);
        }
        const resolved = new URL(location, currentUrl).toString();
        const checked = validateMetabaseUrl(resolved, env);
        if (!checked.ok) {
          return jsonResponse({ error: `Blocked unsafe redirect: ${checked.error}` }, 502);
        }
        currentUrl = checked.url;
        detectedFormat = checked.format;
        continue;
      }

      if (!upstream.ok) {
        const status = upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502;
        return jsonResponse({ error: `Metabase returned HTTP ${upstream.status}.` }, status);
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      const isAllowedType =
        contentType.includes('application/json') ||
        contentType.includes('text/csv') ||
        contentType.includes('text/plain');
      if (!isAllowedType) {
        return jsonResponse(
          { error: `Unexpected content type from Metabase: "${contentType || 'unknown'}".` },
          502,
        );
      }

      const bodyText = await readBodyWithLimit(upstream, MAX_RESPONSE_BYTES);
      return new Response(bodyText, {
        status: 200,
        headers: {
          ...SECURITY_HEADERS,
          'Content-Type': contentType.includes('json')
            ? 'application/json; charset=utf-8'
            : 'text/csv; charset=utf-8',
          'X-Metabase-Format': detectedFormat,
        },
      });
    }

    return jsonResponse({ error: 'Unable to complete Metabase request.' }, 502);
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return jsonResponse(
      {
        error: isAbort
          ? 'Metabase request timed out after 20 seconds.'
          : err instanceof Error
            ? err.message
            : 'Unable to fetch data from Metabase.',
      },
      isAbort ? 504 : 502,
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function onRequest(context: CfRequestContext): Promise<Response> {
  const { request, env } = context;

  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed. Use GET.' }, 405);
  }

  const auth = await authorizeRequest(request, env || {});
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  const reqUrl = new URL(request.url);
  const targetUrl = reqUrl.searchParams.get('url') || '';
  return fetchMetabaseSafely(targetUrl, env || {});
}
