import { Router } from 'express';
import { createAuthMiddleware } from '../auth.ts';
import type { ServerConfig } from '../config.ts';
import type { AppDatabase } from '../db.ts';
import {
  applyColumnMapping,
  CANONICAL_FIELDS,
  decryptSecret,
  encryptSecret,
  fetchMetabaseDataset,
  suggestColumnMapping,
  validateMetabaseUrl,
  type AuthHeaderName,
  type ColumnMapping,
  type SourceType,
} from '../metabase.ts';
import type { SyncScheduler } from '../syncScheduler.ts';
import { getDataSourceConfigRow, sanitizeDataSourceForClient } from '../syncService.ts';

const VALID_TYPES = new Set<SourceType>(['csv', 'json', 'api']);
const VALID_METHODS = new Set<'GET' | 'POST'>(['GET', 'POST']);
const VALID_AUTH_HEADERS = new Set<AuthHeaderName>(['x-api-key', 'x-metabase-session', 'authorization']);

function resolveEffectiveConnection(
  body: Record<string, unknown>,
  saved: ReturnType<typeof getDataSourceConfigRow>,
  config: ServerConfig,
) {
  const sourceTypeRaw = String(body.sourceType ?? saved.source_type);
  const sourceType: SourceType = VALID_TYPES.has(sourceTypeRaw as SourceType)
    ? (sourceTypeRaw as SourceType)
    : 'csv';
  const url = typeof body.url === 'string' ? body.url.trim() : saved.url;
  const methodRaw = String(body.httpMethod ?? saved.http_method).toUpperCase();
  const httpMethod: 'GET' | 'POST' = VALID_METHODS.has(methodRaw as 'GET' | 'POST')
    ? (methodRaw as 'GET' | 'POST')
    : 'GET';
  const authHeaderRaw = String(body.authHeaderName ?? saved.auth_header_name).toLowerCase();
  const authHeaderName: AuthHeaderName = VALID_AUTH_HEADERS.has(authHeaderRaw as AuthHeaderName)
    ? (authHeaderRaw as AuthHeaderName)
    : 'x-api-key';

  const providedKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const apiKey =
    providedKey || (saved.encrypted_api_key ? decryptSecret(saved.encrypted_api_key, config.encryptionKey) : '');

  return { sourceType, url, httpMethod, authHeaderName, apiKey, providedKey };
}

function sanitizeMapping(raw: unknown): ColumnMapping {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const allowedKeys = new Set(CANONICAL_FIELDS.map((f) => f.key));
  const clean: ColumnMapping = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (allowedKeys.has(k) && typeof v === 'string' && v.trim()) {
      clean[k] = v.trim();
    }
  }
  return clean;
}

export function createDataSourceRouter(
  db: AppDatabase,
  config: ServerConfig,
  scheduler: SyncScheduler,
): Router {
  const router = Router();
  const { requireAuth, requireAdmin } = createAuthMiddleware(db);

  // Every Data Sources endpoint is strictly Admin-only
  router.use(requireAuth, requireAdmin);

  router.get('/', (_req, res) => {
    const ds = getDataSourceConfigRow(db);
    res.json({
      dataSource: sanitizeDataSourceForClient(ds),
      canonicalFields: CANONICAL_FIELDS.map(({ key, label, required }) => ({
        key,
        label,
        required: Boolean(required),
      })),
      syncRunning: scheduler.isRunning(),
    });
  });

  router.post('/test', async (req, res) => {
    try {
      const saved = getDataSourceConfigRow(db);
      const eff = resolveEffectiveConnection((req.body ?? {}) as Record<string, unknown>, saved, config);
      const result = await fetchMetabaseDataset({
        sourceType: eff.sourceType,
        url: eff.url,
        httpMethod: eff.httpMethod,
        authHeaderName: eff.authHeaderName,
        apiKey: eff.apiKey,
        allowPrivateHost: config.allowPrivateMetabaseHost,
      });

      res.json({
        ok: true,
        detectedFormat: result.detectedFormat,
        latencyMs: result.latencyMs,
        rowCount: result.rows.length,
        headers: result.headers,
        suggestedMapping: suggestColumnMapping(result.headers),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to connect to Metabase.',
      });
    }
  });

  router.post('/preview', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const saved = getDataSourceConfigRow(db);
      const eff = resolveEffectiveConnection(body, saved, config);
      const result = await fetchMetabaseDataset({
        sourceType: eff.sourceType,
        url: eff.url,
        httpMethod: eff.httpMethod,
        authHeaderName: eff.authHeaderName,
        apiKey: eff.apiKey,
        allowPrivateHost: config.allowPrivateMetabaseHost,
      });

      const mapping =
        body.columnMapping && Object.keys(body.columnMapping as object).length > 0
          ? sanitizeMapping(body.columnMapping)
          : suggestColumnMapping(result.headers);

      const sampleRaw = result.rows.slice(0, 10);
      const sampleMapped = sampleRaw.map((row) => applyColumnMapping(row, mapping));

      res.json({
        headers: result.headers,
        totalRows: result.rows.length,
        detectedFormat: result.detectedFormat,
        suggestedMapping: suggestColumnMapping(result.headers),
        rawPreview: sampleRaw,
        mappedPreview: sampleMapped,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to fetch data preview from Metabase.',
      });
    }
  });

  router.post('/save', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const saved = getDataSourceConfigRow(db);
      const eff = resolveEffectiveConnection(body, saved, config);

      if (!eff.url) {
        res.status(400).json({ error: 'Metabase URL is required.' });
        return;
      }
      validateMetabaseUrl(eff.url, config.allowPrivateMetabaseHost);

      const mapping = sanitizeMapping(body.columnMapping);
      if (!mapping.booking_id) {
        res.status(400).json({ error: 'Please map the BookingId column before saving.' });
        return;
      }

      const encryptedApiKey = body.clearApiKey
        ? ''
        : eff.providedKey
          ? encryptSecret(eff.providedKey, config.encryptionKey)
          : saved.encrypted_api_key;

      const intervalMinutes = 30;
      const now = new Date();
      const nextSyncAt = new Date(now.getTime() + intervalMinutes * 60_000).toISOString();

      db.prepare(`
        UPDATE data_source_config
        SET
          source_type = ?,
          url = ?,
          http_method = ?,
          auth_header_name = ?,
          encrypted_api_key = ?,
          column_mapping_json = ?,
          is_enabled = 1,
          is_paused = 0,
          sync_interval_minutes = ?,
          next_sync_at = ?,
          updated_at = ?
        WHERE id = 1
      `).run(
        eff.sourceType,
        eff.url,
        eff.httpMethod,
        eff.authHeaderName,
        encryptedApiKey,
        JSON.stringify(mapping),
        intervalMinutes,
        nextSyncAt,
        now.toISOString(),
      );

      res.json({ dataSource: sanitizeDataSourceForClient(getDataSourceConfigRow(db)) });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to save data source configuration.',
      });
    }
  });

  router.post('/sync', async (_req, res) => {
    try {
      const result = await scheduler.runNow();
      res.json({
        ok: true,
        result,
        dataSource: sanitizeDataSourceForClient(getDataSourceConfigRow(db)),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Synchronization failed.',
        dataSource: sanitizeDataSourceForClient(getDataSourceConfigRow(db)),
      });
    }
  });

  router.post('/pause', (_req, res) => {
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE data_source_config
      SET is_paused = 1, next_sync_at = NULL, updated_at = ?
      WHERE id = 1
    `).run(now);
    res.json({ dataSource: sanitizeDataSourceForClient(getDataSourceConfigRow(db)) });
  });

  router.post('/resume', (_req, res) => {
    const ds = getDataSourceConfigRow(db);
    if (!ds.url.trim()) {
      res.status(400).json({ error: 'Configure and save a Metabase source before resuming sync.' });
      return;
    }
    const now = new Date();
    const intervalMs = Math.max(1, ds.sync_interval_minutes || 30) * 60_000;
    const nextSyncAt = new Date(now.getTime() + intervalMs).toISOString();
    db.prepare(`
      UPDATE data_source_config
      SET is_enabled = 1, is_paused = 0, next_sync_at = ?, updated_at = ?
      WHERE id = 1
    `).run(nextSyncAt, now.toISOString());
    res.json({ dataSource: sanitizeDataSourceForClient(getDataSourceConfigRow(db)) });
  });

  router.post('/disconnect', (_req, res) => {
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE data_source_config
      SET
        url = '',
        encrypted_api_key = '',
        column_mapping_json = '{}',
        is_enabled = 0,
        is_paused = 0,
        next_sync_at = NULL,
        last_sync_status = 'idle',
        last_sync_message = 'Disconnected. Existing booking and audit records are preserved.',
        updated_at = ?
      WHERE id = 1
    `).run(now);
    res.json({ dataSource: sanitizeDataSourceForClient(getDataSourceConfigRow(db)) });
  });

  return router;
}
