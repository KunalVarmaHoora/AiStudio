import { Router } from 'express';
import { createAuthMiddleware, type AuthenticatedRequest } from '../auth.ts';
import type { QueryCache } from '../cache.ts';
import type { ServerConfig } from '../config.ts';
import { bumpCacheVersion, type AppDatabase } from '../db.ts';
import {
  applyColumnMapping,
  CANONICAL_FIELDS,
  decryptSecret,
  detectFieldsFromRows,
  encryptSecret,
  fetchMetabaseDataset,
  suggestColumnMappingWithDiagnostics,
  validateMetabaseUrl,
  type AuthHeaderName,
  type ColumnMapping,
  type SourceType,
} from '../metabase.ts';
import type { SyncScheduler } from '../syncScheduler.ts';
import {
  getActiveDataSourceRow,
  listDataSourceRows,
  sanitizeDataSourceForClient,
  type DataSourceRow,
} from '../syncService.ts';
import { classifyCancellation } from '../classification.ts';

const VALID_TYPES = new Set<SourceType>(['csv', 'json', 'api']);
const VALID_METHODS = new Set<'GET' | 'POST'>(['GET', 'POST']);
const VALID_AUTH_HEADERS = new Set<AuthHeaderName>(['x-api-key', 'x-metabase-session', 'authorization']);

function parsePositiveId(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Number.parseInt(String(raw), 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function resolveEffectiveConnection(
  body: Record<string, unknown>,
  saved: DataSourceRow | null,
  config: ServerConfig,
) {
  const sourceTypeRaw = String(body.sourceType ?? saved?.source_type ?? 'json');
  const sourceType: SourceType = VALID_TYPES.has(sourceTypeRaw as SourceType)
    ? (sourceTypeRaw as SourceType)
    : 'json';
  const url = typeof body.url === 'string' ? body.url.trim() : saved?.url ?? '';
  const name =
    typeof body.name === 'string' && body.name.trim()
      ? body.name.trim()
      : saved?.name ?? 'Hoora Metabase Source';
  const methodRaw = String(body.httpMethod ?? saved?.http_method ?? 'GET').toUpperCase();
  const httpMethod: 'GET' | 'POST' = VALID_METHODS.has(methodRaw as 'GET' | 'POST')
    ? (methodRaw as 'GET' | 'POST')
    : 'GET';
  const authHeaderRaw = String(body.authHeaderName ?? saved?.auth_header_name ?? 'x-api-key').toLowerCase();
  const authHeaderName: AuthHeaderName = VALID_AUTH_HEADERS.has(authHeaderRaw as AuthHeaderName)
    ? (authHeaderRaw as AuthHeaderName)
    : 'x-api-key';

  const providedKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const apiKey =
    providedKey ||
    (saved?.encrypted_api_key ? decryptSecret(saved.encrypted_api_key, config.encryptionKey) : '');

  return { name, sourceType, url, httpMethod, authHeaderName, apiKey, providedKey };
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

function safeParseMapping(raw: string | undefined): ColumnMapping {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as ColumnMapping;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function createDataSourceRouter(
  db: AppDatabase,
  config: ServerConfig,
  scheduler: SyncScheduler,
  cache: QueryCache,
): Router {
  const router = Router();
  const { requireAuth, requireAdmin } = createAuthMiddleware(db);

  // Every Data Sources endpoint is strictly Admin-only
  router.use(requireAuth, requireAdmin);

  router.get('/', (req, res) => {
    const requestedId = parsePositiveId(req.query.id);
    const activeDs = getActiveDataSourceRow(db, requestedId);
    const allSources = listDataSourceRows(db).map(sanitizeDataSourceForClient);

    const registeredSourceFields = db
      .prepare(`
        SELECT field_path, normalized_name, detected_type, sample_value, mapped_canonical_key, is_ambiguous, first_seen_at, last_seen_at
        FROM detected_source_fields
        ORDER BY CASE WHEN mapped_canonical_key = '' THEN 1 ELSE 0 END, field_path ASC
      `)
      .all() as Array<Record<string, unknown>>;

    const flaggedRecords = db
      .prepare(`
        SELECT id, data_source_id, booking_id, issue_type, details, resolved, created_at
        FROM sync_flagged_records
        WHERE resolved = 0
        ORDER BY created_at DESC, id DESC
        LIMIT 100
      `)
      .all() as Array<Record<string, unknown>>;

    res.json({
      dataSource: sanitizeDataSourceForClient(activeDs),
      dataSources: allSources,
      canonicalFields: CANONICAL_FIELDS.map(({ key, label, required, category }) => ({
        key,
        label,
        required: Boolean(required),
        category,
      })),
      registeredSourceFields: registeredSourceFields.map((r) => ({
        fieldPath: String(r.field_path ?? ''),
        normalizedName: String(r.normalized_name ?? ''),
        dataType: String(r.detected_type ?? 'string'),
        sampleValue: String(r.sample_value ?? ''),
        mappedTo: String(r.mapped_canonical_key ?? ''),
        isAmbiguous: Boolean(r.is_ambiguous),
        firstSeenAt: String(r.first_seen_at ?? ''),
        lastSeenAt: String(r.last_seen_at ?? ''),
      })),
      flaggedRecords: flaggedRecords.map((f) => ({
        id: Number(f.id),
        bookingId: String(f.booking_id ?? ''),
        issueType: String(f.issue_type ?? ''),
        details: String(f.details ?? ''),
        resolved: Boolean(f.resolved),
        createdAt: String(f.created_at ?? ''),
      })),
      syncRunning: scheduler.isRunning(),
    });
  });

  router.post('/test', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const dsId = parsePositiveId(body.id);
      const saved = dsId ? getActiveDataSourceRow(db, dsId) : getActiveDataSourceRow(db);
      const eff = resolveEffectiveConnection(body, saved, config);
      const result = await fetchMetabaseDataset({
        sourceType: eff.sourceType,
        url: eff.url,
        httpMethod: eff.httpMethod,
        authHeaderName: eff.authHeaderName,
        apiKey: eff.apiKey,
        allowPrivateHost: config.allowPrivateMetabaseHost,
      });

      const confirmed = safeParseMapping(saved.confirmed_mapping_json);
      const suggestion = suggestColumnMappingWithDiagnostics(result.headers, confirmed);
      const detectedFields = detectFieldsFromRows(
        result.headers,
        result.typedRows,
        suggestion.mapping,
        suggestion.ambiguousByHeader,
      );

      res.json({
        ok: true,
        detectedFormat: result.detectedFormat,
        latencyMs: result.latencyMs,
        rowCount: result.rows.length,
        headers: result.headers,
        detectedFields,
        suggestedMapping: suggestion.mapping,
        mappingFlags: suggestion.flags,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to connect to data source.',
      });
    }
  });

  router.post('/preview', async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const dsId = parsePositiveId(body.id);
      const saved = dsId ? getActiveDataSourceRow(db, dsId) : getActiveDataSourceRow(db);
      const eff = resolveEffectiveConnection(body, saved, config);
      const result = await fetchMetabaseDataset({
        sourceType: eff.sourceType,
        url: eff.url,
        httpMethod: eff.httpMethod,
        authHeaderName: eff.authHeaderName,
        apiKey: eff.apiKey,
        allowPrivateHost: config.allowPrivateMetabaseHost,
      });

      const confirmed = safeParseMapping(saved.confirmed_mapping_json);
      const suggestion = suggestColumnMappingWithDiagnostics(result.headers, confirmed);
      const customMapping = sanitizeMapping(body.columnMapping);
      const mapping = Object.keys(customMapping).length > 0 ? customMapping : suggestion.mapping;

      const detectedFields = detectFieldsFromRows(
        result.headers,
        result.typedRows,
        mapping,
        suggestion.ambiguousByHeader,
      );

      const sampleRaw = result.rows.slice(0, 10);
      const sampleMapped = sampleRaw.map((row) => {
        const m = applyColumnMapping(row, mapping);
        const cls = classifyCancellation({
          partnerNote: m.partner_note,
          partnerComment: m.partner_comment,
          partnerCreatedBy: m.partner_created_by,
          partnerCreatedAt: m.partner_created_at,
          partnerSource: m.partner_source,
          partnerEvidence: m.partner_evidence,
          customerNote: m.customer_note,
          customerComment: m.customer_comment,
          customerCreatedBy: m.customer_created_by,
          customerCreatedAt: m.customer_created_at,
          customerSource: m.customer_source,
          hooraNote: m.hoora_note,
          hooraComment: m.hoora_comment,
          hooraCreatedBy: m.hoora_created_by,
          hooraCreatedAt: m.hoora_created_at,
          hooraSource: m.hoora_source,
          flatSource: m.flat_source,
          flatReason: m.flat_reason,
          flatComment: m.flat_comment,
          flatCancelledBy: m.flat_cancelled_by,
          flatCancelledAt: m.flat_cancelled_at,
        });
        return {
          ...m,
          _derived_category: cls.cancellationCategory,
          _derived_source: cls.cancellationSource,
        };
      });

      res.json({
        headers: result.headers,
        totalRows: result.rows.length,
        detectedFormat: result.detectedFormat,
        detectedFields,
        suggestedMapping: suggestion.mapping,
        mappingFlags: suggestion.flags,
        rawPreview: sampleRaw,
        mappedPreview: sampleMapped,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to fetch data preview from endpoint.',
      });
    }
  });

  router.post('/', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const eff = resolveEffectiveConnection(body, null, config);

      if (!eff.url) {
        res.status(400).json({ error: 'Data source URL is required.' });
        return;
      }
      validateMetabaseUrl(eff.url, config.allowPrivateMetabaseHost);

      const mapping = sanitizeMapping(body.columnMapping);
      const encryptedApiKey = eff.providedKey ? encryptSecret(eff.providedKey, config.encryptionKey) : '';
      const makeActive = body.makeActive !== false;
      const intervalMinutes = Math.max(1, config.syncIntervalMinutes || 30);
      const now = new Date();
      const nextSyncAt = new Date(now.getTime() + intervalMinutes * 60_000).toISOString();

      db.exec('BEGIN IMMEDIATE;');
      let newId = 0;
      try {
        if (makeActive) {
          db.prepare(`UPDATE data_sources SET is_active = 0`).run();
        }
        const inserted = db.prepare(`
          INSERT INTO data_sources (
            name, source_type, url, http_method, auth_header_name, encrypted_api_key,
            column_mapping_json, confirmed_mapping_json, is_active, is_enabled, is_paused,
            sync_interval_minutes, last_sync_status, last_sync_message, next_sync_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, 'idle', 'Data source added.', ?, ?, ?)
        `).run(
          eff.name,
          eff.sourceType,
          eff.url,
          eff.httpMethod,
          eff.authHeaderName,
          encryptedApiKey,
          JSON.stringify(mapping),
          JSON.stringify(mapping),
          makeActive ? 1 : 0,
          intervalMinutes,
          nextSyncAt,
          now.toISOString(),
          now.toISOString(),
        );
        newId = Number(inserted.lastInsertRowid);
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      const created = getActiveDataSourceRow(db, newId);
      res.status(201).json({
        dataSource: sanitizeDataSourceForClient(created),
        dataSources: listDataSourceRows(db).map(sanitizeDataSourceForClient),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to add data source.',
      });
    }
  });

  router.post('/:id/activate', (req, res) => {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid data source ID.' });
      return;
    }
    const target = db.prepare(`SELECT id FROM data_sources WHERE id = ?`).get(id);
    if (!target) {
      res.status(404).json({ error: 'Data source not found.' });
      return;
    }

    const now = new Date().toISOString();
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.prepare(`UPDATE data_sources SET is_active = 0`).run();
      db.prepare(`UPDATE data_sources SET is_active = 1, updated_at = ? WHERE id = ?`).run(now, id);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    res.json({
      dataSource: sanitizeDataSourceForClient(getActiveDataSourceRow(db, id)),
      dataSources: listDataSourceRows(db).map(sanitizeDataSourceForClient),
    });
  });

  router.post('/save', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const dsId = parsePositiveId(body.id);
      const saved = dsId ? getActiveDataSourceRow(db, dsId) : getActiveDataSourceRow(db);
      const eff = resolveEffectiveConnection(body, saved, config);

      if (!eff.url) {
        res.status(400).json({ error: 'Data source URL is required.' });
        return;
      }
      validateMetabaseUrl(eff.url, config.allowPrivateMetabaseHost);

      const mapping = sanitizeMapping(body.columnMapping);
      if (!mapping.booking_id) {
        res.status(400).json({ error: 'Please map the Booking ID column before saving.' });
        return;
      }

      const encryptedApiKey = body.clearApiKey
        ? ''
        : eff.providedKey
          ? encryptSecret(eff.providedKey, config.encryptionKey)
          : saved.encrypted_api_key;

      const intervalMinutes = Math.max(1, config.syncIntervalMinutes || 30);
      const now = new Date();
      const nextSyncAt = new Date(now.getTime() + intervalMinutes * 60_000).toISOString();

      db.prepare(`
        UPDATE data_sources
        SET
          name = ?,
          source_type = ?,
          url = ?,
          http_method = ?,
          auth_header_name = ?,
          encrypted_api_key = ?,
          column_mapping_json = ?,
          confirmed_mapping_json = ?,
          is_enabled = 1,
          is_paused = 0,
          sync_interval_minutes = ?,
          next_sync_at = ?,
          updated_at = ?
        WHERE id = ?
      `).run(
        eff.name,
        eff.sourceType,
        eff.url,
        eff.httpMethod,
        eff.authHeaderName,
        encryptedApiKey,
        JSON.stringify(mapping),
        JSON.stringify(mapping),
        intervalMinutes,
        nextSyncAt,
        now.toISOString(),
        saved.id,
      );

      res.json({
        dataSource: sanitizeDataSourceForClient(getActiveDataSourceRow(db, saved.id)),
        dataSources: listDataSourceRows(db).map(sanitizeDataSourceForClient),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to save data source configuration.',
      });
    }
  });

  router.post('/sync', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const dsId = parsePositiveId(body.id);
    try {
      const result = await scheduler.runNow(dsId);
      const flaggedRecords = db
        .prepare(`
          SELECT id, booking_id, issue_type, details, resolved, created_at
          FROM sync_flagged_records
          WHERE resolved = 0
          ORDER BY created_at DESC, id DESC
          LIMIT 100
        `)
        .all() as Array<Record<string, unknown>>;

      res.json({
        ok: true,
        result,
        dataSource: sanitizeDataSourceForClient(getActiveDataSourceRow(db, result.dataSourceId)),
        dataSources: listDataSourceRows(db).map(sanitizeDataSourceForClient),
        flaggedRecords: flaggedRecords.map((f) => ({
          id: Number(f.id),
          bookingId: String(f.booking_id ?? ''),
          issueType: String(f.issue_type ?? ''),
          details: String(f.details ?? ''),
          resolved: Boolean(f.resolved),
          createdAt: String(f.created_at ?? ''),
        })),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Synchronization failed.',
        dataSource: sanitizeDataSourceForClient(getActiveDataSourceRow(db, dsId)),
      });
    }
  });

  router.post('/pause', (req, res) => {
    const dsId = parsePositiveId((req.body ?? {}).id);
    const ds = getActiveDataSourceRow(db, dsId);
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE data_sources
      SET is_paused = 1, next_sync_at = NULL, updated_at = ?
      WHERE id = ?
    `).run(now, ds.id);
    res.json({
      dataSource: sanitizeDataSourceForClient(getActiveDataSourceRow(db, ds.id)),
      dataSources: listDataSourceRows(db).map(sanitizeDataSourceForClient),
    });
  });

  router.post('/resume', (req, res) => {
    const dsId = parsePositiveId((req.body ?? {}).id);
    const ds = getActiveDataSourceRow(db, dsId);
    if (!ds.url.trim()) {
      res.status(400).json({ error: 'Configure and save a data source URL before resuming sync.' });
      return;
    }
    const now = new Date();
    const intervalMs = Math.max(1, ds.sync_interval_minutes || 30) * 60_000;
    const nextSyncAt = new Date(now.getTime() + intervalMs).toISOString();
    db.prepare(`
      UPDATE data_sources
      SET is_enabled = 1, is_paused = 0, next_sync_at = ?, updated_at = ?
      WHERE id = ?
    `).run(nextSyncAt, now.toISOString(), ds.id);
    res.json({
      dataSource: sanitizeDataSourceForClient(getActiveDataSourceRow(db, ds.id)),
      dataSources: listDataSourceRows(db).map(sanitizeDataSourceForClient),
    });
  });

  router.post('/disconnect', (req, res) => {
    const dsId = parsePositiveId((req.body ?? {}).id);
    const ds = getActiveDataSourceRow(db, dsId);
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE data_sources
      SET
        encrypted_api_key = '',
        is_enabled = 0,
        is_paused = 0,
        next_sync_at = NULL,
        last_sync_status = 'idle',
        last_sync_message = 'Disconnected. Existing booking and audit records are preserved.',
        updated_at = ?
      WHERE id = ?
    `).run(now, ds.id);
    res.json({
      dataSource: sanitizeDataSourceForClient(getActiveDataSourceRow(db, ds.id)),
      dataSources: listDataSourceRows(db).map(sanitizeDataSourceForClient),
    });
  });

  router.post('/flagged/:flagId/resolve', (req: AuthenticatedRequest, res) => {
    const flagId = parsePositiveId(req.params.flagId);
    if (!flagId) {
      res.status(400).json({ error: 'Invalid flagged record ID.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE sync_flagged_records
      SET resolved = 1, resolved_by = ?, resolved_at = ?
      WHERE id = ?
    `).run(req.user?.email ?? '', now, flagId);

    bumpCacheVersion(db);
    cache.clear();
    res.json({ ok: true, id: flagId });
  });

  return router;
}
