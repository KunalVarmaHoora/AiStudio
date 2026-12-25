# Cloudflare Pages Deployment Guide — Hoora Cancellation Audit

This app runs as a static React + Vite frontend on **Cloudflare Pages** with a single **Cloudflare Pages Function** at `/api/metabase-proxy` (zero databases, KV, R2, or paid services).

The existing Netlify files (`netlify.toml` and `netlify/functions/metabase-proxy.mjs`) are intentionally kept intact until your Cloudflare deployment is verified.

---

## 1. Connect GitHub to Cloudflare Pages

1. Open your Cloudflare Dashboard: `https://dash.cloudflare.com/8abfec79ed52a6c85f47072a5fa1e944/home`
2. Go to **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Select the existing GitHub repository and latest working branch.
4. Configure build settings:
   - **Project Name**: `hoora-cancellation-audit`
   - **Framework preset**: `React (Vite)`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
   - **Root directory**: `/` (repository root)
   - **Node.js version**: `20` or `22` (set env var `NODE_VERSION=22` if needed)
5. Click **Save and Deploy**.

> `public/_routes.json` restricts Pages Function invocations strictly to `/api/*`, and `public/_redirects` handles SPA refreshes (`/* /index.html 200`).

---

## 2. Protect Production & Preview URLs with Cloudflare Access (Required Before Enabling Live Proxy)

`/functions/api/metabase-proxy.ts` **fails closed** (`HTTP 503`) by default so confidential booking data cannot be exposed publicly.

1. In Cloudflare Dashboard → **Zero Trust** → **Access** → **Applications** → **Add an application** → **Self-hosted**.
2. Name: `Hoora Cancellation Audit`.
3. Add **both** your production domain (`hoora-cancellation-audit.pages.dev` or custom domain) **and** preview wildcard (`*.hoora-cancellation-audit.pages.dev`).
4. Add an **Allow** policy restricted to approved Hoora employee emails (e.g., emails ending in `@hoora.in` or explicit employee emails).
5. Save the application and copy its **Application Audience (AUD) Tag** and your Zero Trust **Team Domain** (`<team>.cloudflareaccess.com`).
6. In **Workers & Pages** → `hoora-cancellation-audit` → **Settings** → **Environment variables**, add these for **both Production and Preview**:
   - `CF_ACCESS_TEAM_DOMAIN` = `<your-team>.cloudflareaccess.com`
   - `CF_ACCESS_AUD` = `<application-aud-tag>`
   - `ALLOWED_EMAIL_DOMAIN` = `hoora.in` (or set `ALLOWED_EMAILS` comma-separated)
   - `ENABLE_METABASE_PROXY` = `true`
7. Trigger a new deployment so the updated environment variables take effect.
8. Verify:
   - Unauthenticated request to `/api/metabase-proxy?url=...` is blocked by Cloudflare Access (and direct bypass without a valid `Cf-Access-Jwt-Assertion` returns `401`/`403`).
   - Authenticated employee request succeeds with `200`.

---

## 3. Local Development & Testing

```bash
npm install
npm run build
npm run dev:cf
```

> Note: `npm run dev:cf` runs `wrangler pages dev dist` where `/api/metabase-proxy` fails closed by default. For local testing against Metabase on `127.0.0.1` only, create a local-only `.dev.vars` (git-ignored) containing `ALLOW_UNAUTHENTICATED_LOCAL_PROXY=true`. Never add that variable in Cloudflare Production or Preview.

---

## 4. Browser Data Backup & Migration (Netlify Domain → Cloudflare Domain)

Because moving domains creates a new browser `localStorage` origin, existing browser data will **not** transfer automatically.

### Existing Export Gap
The current **Export CSV** button preserves bookings, `Audit Status`, `Audit Remarks`, `Audit Updated At (IST)`, and custom column **values**, but does **not** include:
- Custom column definitions (`type`, dropdown options, scope)
- Full audit history (`hoora_audit_history_v1`)
- Admin classification overrides (`classificationOverride`, `classificationOverrideReason`)
- `auditUpdatedBy` / `auditVersion` / `extraFields`
- Saved Metabase URL and column mappings (`hoora_metabase_config_v1`)

CSV also cannot restore those metadata fields on re-import.

### Safe Manual Backup Procedure (Old Netlify Domain)
Open DevTools Console on the **old Netlify site** and run (this excludes `hoora_auth_users_v1` password hashes and `hoora_auth_session_v1` sessions):

```js
const backup = {};
for (const k of [
  'hoora_audit_bookings_v1',
  'hoora_audit_custom_cols_v1',
  'hoora_audit_history_v1',
  'hoora_metabase_config_v1',
]) {
  const v = localStorage.getItem(k);
  if (v !== null) backup[k] = JSON.parse(v);
}
copy(JSON.stringify(backup));
console.log('Backup copied to clipboard (auth keys excluded). Keys:', Object.keys(backup));
```

Save that JSON safely in a local file.

### Safe Restore Procedure (New Cloudflare Domain)
1. Open the new Cloudflare Pages URL and complete **Initial Admin Setup** (do **not** copy password hashes or active login sessions across domains). Recreate Normal User accounts manually.
2. Open DevTools Console on the **new Cloudflare site** and paste the saved JSON object into `backup`:

```js
const backup = /* paste saved JSON here */;
for (const [k, v] of Object.entries(backup)) {
  if (k.startsWith('hoora_auth_')) continue;
  localStorage.setItem(k, JSON.stringify(v));
}
location.reload();
```

Keep the existing Netlify site untouched until all data and live Metabase sync are verified on Cloudflare.
