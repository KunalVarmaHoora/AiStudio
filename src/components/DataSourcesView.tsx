import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Link2Off,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Unplug,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatAmountString, formatINR } from '../data/auditData';
import { formatIstDateTime } from '../lib/dateUtils';
import { parseDatasetObjects, previewIncomingRecords } from '../lib/localStore';
import {
  DEFAULT_METABASE_URL,
  detectFieldsAndMapping,
  fetchMetabaseText,
  MAPPING_DEFINITIONS,
  validateClientMetabaseUrl,
} from '../lib/metabaseStore';
import type {
  BookingRecord,
  ColumnMapping,
  DetectedFieldInfo,
  MappingTargetKey,
  MetabaseConfig,
} from '../types/audit';

interface SyncActionResult {
  ok: boolean;
  error?: string;
  config?: MetabaseConfig;
}

interface DataSourcesViewProps {
  config: MetabaseConfig;
  totalRecords: number;
  syncing: boolean;
  canConfigureUrl: boolean;
  canConfigureMapping: boolean;
  canManualSync: boolean;
  canConfigureAutoSync: boolean;
  canImportFallback: boolean;
  onSaveConfig: (next: MetabaseConfig) => void;
  onSyncNow: (overrideConfig?: MetabaseConfig) => Promise<SyncActionResult>;
  onDisconnect: () => void;
  onOpenManualImport: () => void;
}

function StatusBadge({ status, paused, connected }: { status: MetabaseConfig['lastSyncStatus']; paused: boolean; connected: boolean }) {
  if (!connected) {
    return (
      <span className="inline-flex items-center gap-1 rounded-[4px] border border-[#d9d9d9] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-black/[0.65]">
        Disconnected
      </span>
    );
  }
  if (status === 'syncing') {
    return (
      <span className="inline-flex items-center gap-1 rounded-[4px] border border-[#91caff] bg-[#e6f4ff] px-2 py-0.5 text-[11px] font-medium text-[#0958d9]">
        <RefreshCw className="h-3 w-3 animate-spin" />
        Syncing
      </span>
    );
  }
  if (paused) {
    return (
      <span className="inline-flex items-center gap-1 rounded-[4px] border border-[#ffd591] bg-[#fff7e6] px-2 py-0.5 text-[11px] font-medium text-[#d46b08]">
        Paused
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-1 rounded-[4px] border border-[#ffccc7] bg-[#fff2f0] px-2 py-0.5 text-[11px] font-medium text-[#cf1322]">
        Error
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-[4px] border border-[#b7eb8f] bg-[#f6ffed] px-2 py-0.5 text-[11px] font-medium text-[#237804]">
      <CheckCircle2 className="h-3 w-3" />
      Connected
    </span>
  );
}

function CategoryChip({ category }: { category: string }) {
  const map: Record<string, string> = {
    Partner: 'border-[#ffd591] bg-[#fff7e6] text-[#d46b08]',
    Customer: 'border-[#91caff] bg-[#e6f4ff] text-[#0958d9]',
    Hoora: 'border-[#b7eb8f] bg-[#f6ffed] text-[#237804]',
    Unmapped: 'border-[#ffccc7] bg-[#fff2f0] text-[#cf1322]',
  };
  return (
    <span className={`inline-flex rounded-[4px] border px-2 py-0.5 text-[11px] font-medium ${map[category] ?? 'border-[#d9d9d9] bg-[#fafafa] text-black/[0.65]'}`}>
      {category}
    </span>
  );
}

export function DataSourcesView({
  config,
  totalRecords,
  syncing,
  canConfigureUrl,
  canConfigureMapping,
  canManualSync,
  canConfigureAutoSync,
  canImportFallback,
  onSaveConfig,
  onSyncNow,
  onDisconnect,
  onOpenManualImport,
}: DataSourcesViewProps) {
  const [urlDraft, setUrlDraft] = useState(config.url || DEFAULT_METABASE_URL);
  const [editingUrl, setEditingUrl] = useState(!config.connected);
  const [testing, setTesting] = useState(false);
  const [testedUrl, setTestedUrl] = useState<string | null>(null);
  const [localError, setLocalError] = useState('');
  const [notice, setNotice] = useState('');

  const [detectedFields, setDetectedFields] = useState<DetectedFieldInfo[]>(config.detectedFields);
  const [mappingDraft, setMappingDraft] = useState<ColumnMapping>(config.mapping);
  const [previewRawRows, setPreviewRawRows] = useState<Record<string, string>[]>([]);
  const [detectedFormat, setDetectedFormat] = useState<'json' | 'csv'>(config.format);
  const [detectedFetchMode, setDetectedFetchMode] = useState<'direct' | 'proxy' | null>(config.fetchMode);
  const [missingRequired, setMissingRequired] = useState<string[]>(
    config.lastSyncSummary?.missingRequired ?? [],
  );
  const [ambiguousFields, setAmbiguousFields] = useState<string[]>(
    config.lastSyncSummary?.ambiguousFields ?? [],
  );
  const [showAllDetected, setShowAllDetected] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  // Keep detected fields and mapping preview synchronized when a background or manual sync completes
  useEffect(() => {
    if (previewRawRows.length > 0 && testedUrl !== config.url) return;
    setDetectedFields(config.detectedFields);
    setMappingDraft(config.mapping);
    setDetectedFormat(config.format);
    setDetectedFetchMode(config.fetchMode);
    setMissingRequired(config.lastSyncSummary?.missingRequired ?? []);
    setAmbiguousFields(config.lastSyncSummary?.ambiguousFields ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.lastSyncAt, config.detectedFields, config.mapping, config.format, config.fetchMode]);

  const previewRows = useMemo<BookingRecord[]>(
    () => (previewRawRows.length > 0 ? previewIncomingRecords(previewRawRows, mappingDraft) : []),
    [previewRawRows, mappingDraft],
  );

  const availableFieldNames = useMemo(() => {
    const names = new Set(detectedFields.map((f) => f.field));
    for (const mapped of Object.values(mappingDraft)) {
      if (mapped) names.add(mapped);
    }
    return [...names];
  }, [detectedFields, mappingDraft]);

  const mappedCount = useMemo(
    () => Object.values(mappingDraft).filter(Boolean).length,
    [mappingDraft],
  );

  const runTestAndPreview = async () => {
    if (!canConfigureUrl) return;
    setLocalError('');
    setNotice('');
    const check = validateClientMetabaseUrl(urlDraft);
    if (!check.ok) {
      setLocalError(check.error);
      return;
    }

    setTesting(true);
    try {
      const fetched = await fetchMetabaseText(check.url);
      const objects = parseDatasetObjects(fetched.text, fetched.format);
      if (objects.length === 0) {
        setPreviewRawRows([]);
        setDetectedFormat(fetched.format);
        setDetectedFetchMode(fetched.fetchMode);
        setNotice(
          `Connection succeeded via ${fetched.fetchMode === 'direct' ? 'direct fetch' : 'Cloudflare Pages proxy'}, but the endpoint returned 0 rows. Existing historical records remain untouched.`,
        );
        return;
      }

      const detected = detectFieldsAndMapping(objects, {});
      setDetectedFields(detected.detectedFields);
      setMappingDraft(detected.mapping);
      setMissingRequired(detected.missingRequired);
      setAmbiguousFields(detected.ambiguousFields);
      setPreviewRawRows(objects.slice(0, 12));
      setDetectedFormat(fetched.format);
      setDetectedFetchMode(fetched.fetchMode);
      setTestedUrl(check.url);
      setNotice(
        `Connected (${fetched.fetchMode === 'direct' ? 'direct browser fetch' : 'Cloudflare Pages proxy'}): detected ${detected.detectedFields.length} fields across ${objects.length} records. Review the auto-mapping and click Save & Sync Now.`,
      );
    } catch (err: unknown) {
      setLocalError(err instanceof Error ? err.message : 'Unable to connect to Metabase URL.');
    } finally {
      setTesting(false);
    }
  };

  const handleResetToAutoMapping = () => {
    if (previewRawRows.length === 0) {
      setLocalError('Run Test Connection first to detect fields from the live endpoint.');
      return;
    }
    const detected = detectFieldsAndMapping(previewRawRows, {});
    setDetectedFields(detected.detectedFields);
    setMappingDraft(detected.mapping);
    setMissingRequired(detected.missingRequired);
    setAmbiguousFields(detected.ambiguousFields);
    setNotice('Reset mappings to automatic field detection.');
  };

  const handleMappingChange = (target: MappingTargetKey, sourceField: string) => {
    if (!canConfigureMapping) return;
    setMappingDraft((prev) => {
      const next = { ...prev };
      if (!sourceField) {
        delete next[target];
      } else {
        next[target] = sourceField;
      }
      return next;
    });
  };

  const handleSaveConfiguration = async (triggerSync: boolean) => {
    if (!canConfigureUrl && !canConfigureMapping) return;
    setLocalError('');
    setNotice('');
    const check = validateClientMetabaseUrl(urlDraft);
    if (!check.ok) {
      setLocalError(check.error);
      return;
    }

    const urlChanged = check.url !== config.url;
    const reuseDraftMapping = !urlChanged || testedUrl === check.url;
    const nextConfig: MetabaseConfig = {
      ...config,
      url: check.url,
      format: reuseDraftMapping ? detectedFormat || check.format : check.format,
      connected: true,
      autoSyncEnabled: true,
      syncPaused: false,
      mapping: reuseDraftMapping ? mappingDraft : {},
      detectedFields: reuseDraftMapping ? detectedFields : [],
      fetchMode: reuseDraftMapping ? detectedFetchMode ?? config.fetchMode : null,
      lastSyncError: null,
    };
    onSaveConfig(nextConfig);
    setEditingUrl(false);

    if (triggerSync && canManualSync) {
      const result = await onSyncNow(nextConfig);
      if (result.ok) {
        const s = result.config?.lastSyncSummary;
        if (result.config) {
          setDetectedFields(result.config.detectedFields);
          setMappingDraft(result.config.mapping);
          setDetectedFormat(result.config.format);
          setDetectedFetchMode(result.config.fetchMode);
          setMissingRequired(s?.missingRequired ?? []);
          setAmbiguousFields(s?.ambiguousFields ?? []);
        }
        setNotice(
          s
            ? `Saved and synchronized: ${s.inserted} new, ${s.updated} updated (${s.fetched} fetched). Auto-sync runs every 30 minutes while this app is open.`
            : 'Metabase configuration saved and synchronized.',
        );
      } else {
        setLocalError(result.error || 'Configuration saved, but synchronization failed.');
      }
    } else {
      setNotice('Metabase URL and column mapping configuration saved.');
    }
  };

  const handleSaveMappingOnly = () => {
    if (!canConfigureMapping) return;
    const nextConfig: MetabaseConfig = {
      ...config,
      mapping: mappingDraft,
      detectedFields,
    };
    onSaveConfig(nextConfig);
    setNotice('Column mapping saved. Future syncs will reuse these mappings.');
  };

  const handleToggleAutoSync = () => {
    if (!canConfigureAutoSync) return;
    const nextEnabled = !config.autoSyncEnabled;
    onSaveConfig({
      ...config,
      autoSyncEnabled: nextEnabled,
      nextScheduledSyncAt:
        nextEnabled && !config.syncPaused && config.connected
          ? new Date(Date.now() + config.autoSyncIntervalMs).toISOString()
          : null,
    });
    setNotice(
      nextEnabled
        ? 'Auto Sync enabled (every 30 minutes while this dashboard is open).'
        : 'Auto Sync turned off. You can still trigger Sync Now manually.',
    );
  };

  const handleTogglePause = () => {
    if (!canConfigureAutoSync) return;
    const nextPaused = !config.syncPaused;
    onSaveConfig({
      ...config,
      syncPaused: nextPaused,
      nextScheduledSyncAt:
        !nextPaused && config.autoSyncEnabled && config.connected
          ? new Date(Date.now() + config.autoSyncIntervalMs).toISOString()
          : null,
    });
    setNotice(nextPaused ? 'Synchronization paused.' : 'Synchronization resumed.');
  };

  const activeError = localError || config.lastSyncError || '';

  return (
    <div className="space-y-4">
      <div className="rounded-[8px] border border-[#ffe58f] bg-[#fffbe6] px-4 py-2.5 text-[12px] text-[#ad6800]">
        Workflow: <strong>Enter URL</strong> → <strong>Test Connection</strong> → <strong>Save &amp; Sync Now</strong> → automatic sync every 30 minutes while this app is open (with catch-up sync when reopened). Existing bookings, audits, and history stay preserved if a sync fails.
      </div>

      {activeError && (
        <div
          role="alert"
          className="rounded-[8px] border border-[#ffccc7] bg-[#fff2f0] px-4 py-3 text-[13px] text-[#cf1322]"
        >
          {activeError}
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-[8px] border border-[#b7eb8f] bg-[#f6ffed] px-4 py-3 text-[13px] text-[#237804]">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="text-[12px] font-medium underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Connection Status Overview */}
      <section className="ant-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-[#e6f4ff] text-[#1677ff]">
              <Database className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="m-0 text-[15px] font-semibold text-black/[0.88]">
                Metabase Public Question Integration
              </h2>
              <p className="m-0 text-[12px] text-black/[0.45]">
                Auto-detects columns, classifies by actual cancellation source, preserves history and audit edits.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              status={syncing ? 'syncing' : config.lastSyncStatus}
              paused={config.syncPaused}
              connected={config.connected}
            />
            {config.fetchMode && (
              <span className="rounded-[4px] border border-[#d9d9d9] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-black/[0.65]">
                Via {config.fetchMode === 'direct' ? 'Direct Fetch' : 'Cloudflare Proxy'}
              </span>
            )}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[6px] border border-[#f0f0f0] bg-[#fafafa] px-4 py-3">
            <div className="text-[11px] text-black/[0.45]">Last successful sync</div>
            <div className="mt-1 text-[13px] font-semibold text-black/[0.88] tabular-nums">
              {config.lastSyncAt ? formatIstDateTime(config.lastSyncAt) : 'Not synced yet'}
            </div>
          </div>
          <div className="rounded-[6px] border border-[#f0f0f0] bg-[#fafafa] px-4 py-3">
            <div className="text-[11px] text-black/[0.45]">Next scheduled sync</div>
            <div className="mt-1 text-[13px] font-semibold text-black/[0.88] tabular-nums">
              {config.connected && config.autoSyncEnabled && !config.syncPaused && config.nextScheduledSyncAt
                ? formatIstDateTime(config.nextScheduledSyncAt)
                : config.syncPaused
                  ? 'Paused'
                  : config.autoSyncEnabled
                    ? 'On connect'
                    : 'Auto sync off'}
            </div>
          </div>
          <div className="rounded-[6px] border border-[#f0f0f0] bg-[#fafafa] px-4 py-3">
            <div className="text-[11px] text-black/[0.45]">Total records</div>
            <div className="mt-1 text-[13px] font-semibold text-black/[0.88] tabular-nums">
              {totalRecords} stored · {detectedFields.length} detected · {mappedCount} mapped
            </div>
          </div>
          <div className="rounded-[6px] border border-[#f0f0f0] bg-[#fafafa] px-4 py-3">
            <div className="text-[11px] text-black/[0.45]">Last sync summary</div>
            <div className="mt-1 text-[13px] font-semibold text-black/[0.88] tabular-nums">
              {config.lastSyncSummary
                ? `+${config.lastSyncSummary.inserted} new · ${config.lastSyncSummary.updated} updated`
                : 'No runs yet'}
            </div>
          </div>
        </div>

        {/* Sync Controls */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#f0f0f0] pt-4">
          {canManualSync && (
            <button
              type="button"
              disabled={!config.connected || syncing || testing}
              onClick={() => void onSyncNow()}
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-[#1677ff] px-4 text-[13px] font-medium text-white hover:bg-[#4096ff] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing…' : 'Sync Now'}
            </button>
          )}
          {canConfigureAutoSync && (
            <>
              <button
                type="button"
                disabled={!config.connected}
                onClick={handleToggleAutoSync}
                className={`h-9 rounded-[6px] border px-3.5 text-[13px] font-medium transition-colors disabled:opacity-50 ${
                  config.autoSyncEnabled
                    ? 'border-[#b7eb8f] bg-[#f6ffed] text-[#237804] hover:bg-[#d9f7be]'
                    : 'border-[#d9d9d9] bg-white text-black/[0.75] hover:border-[#4096ff]'
                }`}
              >
                Auto Sync: {config.autoSyncEnabled ? 'ON (30 min)' : 'OFF'}
              </button>
              <button
                type="button"
                disabled={!config.connected}
                onClick={handleTogglePause}
                className="ant-control inline-flex h-9 items-center gap-1.5 px-3.5 text-[13px] font-medium disabled:opacity-50"
              >
                {config.syncPaused ? (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    Resume Sync
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    Pause Sync
                  </>
                )}
              </button>
            </>
          )}
          {canImportFallback && (
            <button
              type="button"
              onClick={onOpenManualImport}
              className="ant-control inline-flex h-9 items-center gap-1.5 px-3.5 text-[13px] font-medium"
            >
              <Upload className="h-3.5 w-3.5" />
              Manual CSV / JSON Import
            </button>
          )}
          {canConfigureUrl && config.connected && (
            <button
              type="button"
              onClick={() => setConfirmDisconnect(true)}
              className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-[#ffccc7] bg-white px-3.5 text-[13px] font-medium text-[#cf1322] hover:bg-[#fff2f0]"
            >
              <Unplug className="h-3.5 w-3.5" />
              Disconnect
            </button>
          )}
        </div>
      </section>

      {/* URL Configuration Card */}
      <section className="ant-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="m-0 text-[15px] font-semibold text-black/[0.88]">Metabase URL</h3>
            <p className="m-0 mt-0.5 text-[12px] text-black/[0.45]">
              Supports approved Metabase public question JSON or CSV URLs. Replacing or disconnecting keeps all historical records.
            </p>
          </div>
          {config.connected && !editingUrl && canConfigureUrl && (
            <button
              type="button"
              onClick={() => setEditingUrl(true)}
              className="ant-control h-8 px-3 text-[12px] font-medium"
            >
              Edit URL
            </button>
          )}
        </div>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="url"
            value={urlDraft}
            readOnly={config.connected && !editingUrl}
            onChange={(e) => setUrlDraft(e.target.value)}
            placeholder="https://metabase.admin.hoora.in/public/question/...json"
            aria-label="Metabase public question URL"
            className="ant-control h-9 flex-1 px-3 font-mono text-[12px] read-only:bg-[#fafafa] read-only:text-black/[0.65]"
          />
          <span className="inline-flex h-9 items-center justify-center rounded-[6px] border border-[#d9d9d9] bg-[#fafafa] px-3 text-[11px] font-semibold uppercase text-black/[0.65]">
            {detectedFormat}
          </span>
        </div>

        {canConfigureUrl && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testing || syncing}
              onClick={() => void runTestAndPreview()}
              className="ant-control inline-flex h-9 items-center gap-1.5 px-4 text-[13px] font-medium disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${testing ? 'animate-spin' : ''}`} />
              {testing ? 'Testing & detecting…' : 'Test Connection & Preview'}
            </button>
            <button
              type="button"
              disabled={testing || syncing}
              onClick={() => void handleSaveConfiguration(false)}
              className="ant-control inline-flex h-9 items-center gap-1.5 px-4 text-[13px] font-medium disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              Save Configuration
            </button>
            <button
              type="button"
              disabled={testing || syncing}
              onClick={() => void handleSaveConfiguration(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-[6px] bg-[#1677ff] px-4 text-[13px] font-medium text-white hover:bg-[#4096ff] disabled:opacity-50"
            >
              <Database className="h-3.5 w-3.5" />
              Save & Sync Now
            </button>
          </div>
        )}
      </section>

      {/* Disconnect Confirmation */}
      {confirmDisconnect && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDisconnect(false);
          }}
        >
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-[8px] border border-[#f0f0f0] bg-white p-6 shadow-xl">
            <h3 className="m-0 flex items-center gap-2 text-[16px] font-semibold text-black/[0.88]">
              <Link2Off className="h-4.5 w-4.5 text-[#cf1322]" />
              Disconnect Metabase source?
            </h3>
            <p className="mt-2 text-[13px] leading-relaxed text-black/[0.65]">
              Auto-sync will stop, but all previously synchronized historical records, audit statuses, remarks, and custom columns will remain preserved in this browser.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDisconnect(false)}
                className="ant-control h-9 px-4 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDisconnect(false);
                  setEditingUrl(true);
                  onDisconnect();
                  setNotice('Metabase data source disconnected. Historical records were kept intact.');
                }}
                className="h-9 rounded-[6px] bg-[#ff4d4f] px-4 text-[13px] font-medium text-white hover:bg-[#ff7875]"
              >
                Disconnect
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Automatic Column Mapping Card */}
      <section className="ant-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f0f0] px-5 py-3.5">
          <div>
            <h3 className="m-0 text-[15px] font-semibold text-black/[0.88]">
              Automatic Column Mapping
            </h3>
            <small className="text-[12px] text-black/[0.45]">
              Recognized fields auto-map automatically. Adjust any mapping manually and save to reuse during future syncs.
            </small>
          </div>
          {canConfigureMapping && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={previewRawRows.length === 0}
                onClick={handleResetToAutoMapping}
                className="ant-control inline-flex h-8 items-center gap-1.5 px-3 text-[12px] font-medium disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Auto
              </button>
              <button
                type="button"
                onClick={handleSaveMappingOnly}
                className="h-8 rounded-[6px] bg-[#1677ff] px-3 text-[12px] font-medium text-white hover:bg-[#4096ff]"
              >
                Save Mapping
              </button>
            </div>
          )}
        </div>

        {(missingRequired.length > 0 || ambiguousFields.length > 0) && (
          <div className="space-y-1 border-b border-[#ffe58f] bg-[#fffbe6] px-5 py-3 text-[12px] text-[#ad6800]">
            {missingRequired.length > 0 && (
              <div>
                <strong>Missing required mappings:</strong> {missingRequired.join(', ')}
              </div>
            )}
            {ambiguousFields.length > 0 && (
              <div>
                <strong>Ambiguous mappings flagged:</strong> {ambiguousFields.join(' · ')}
              </div>
            )}
          </div>
        )}

        <div className="audit-scroll max-h-[380px] overflow-auto">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-left text-[13px]">
            <thead>
              <tr>
                <th className="sticky top-0 z-[1] border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5 text-[12px] font-semibold text-black/[0.88]">
                  Group
                </th>
                <th className="sticky top-0 z-[1] border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5 text-[12px] font-semibold text-black/[0.88]">
                  Dashboard Field
                </th>
                <th className="sticky top-0 z-[1] border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5 text-[12px] font-semibold text-black/[0.88]">
                  Mapped Source Field
                </th>
                <th className="sticky top-0 z-[1] border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5 text-[12px] font-semibold text-black/[0.88]">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {MAPPING_DEFINITIONS.map((def) => {
                const selected = mappingDraft[def.key] || '';
                const status = selected
                  ? 'Mapped'
                  : def.required
                    ? 'Required'
                    : 'Optional';
                return (
                  <tr key={def.key} className="hover:bg-[#fafafa]">
                    <td className="border-b border-[#f0f0f0] px-4 py-2 text-[12px] text-black/[0.55]">
                      {def.group}
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-2 font-medium text-black/[0.88]">
                      {def.label}
                      {def.required && <span className="ml-1 text-[#cf1322]">*</span>}
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-2">
                      <select
                        value={selected}
                        disabled={!canConfigureMapping}
                        onChange={(e) => handleMappingChange(def.key, e.target.value)}
                        className="ant-control !h-8 w-full max-w-[300px] px-2 text-[12px]"
                      >
                        <option value="">Auto-detect / Unmapped</option>
                        {availableFieldNames.map((fieldName) => (
                          <option key={fieldName} value={fieldName}>
                            {fieldName}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-2">
                      <span
                        className={`inline-flex rounded-[4px] border px-2 py-0.5 text-[11px] font-medium ${
                          selected
                            ? 'border-[#b7eb8f] bg-[#f6ffed] text-[#237804]'
                            : def.required
                              ? 'border-[#ffccc7] bg-[#fff2f0] text-[#cf1322]'
                              : 'border-[#d9d9d9] bg-[#fafafa] text-black/[0.45]'
                        }`}
                      >
                        {status}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {detectedFields.length > 0 && (
          <div className="border-t border-[#f0f0f0] px-5 py-3">
            <button
              type="button"
              onClick={() => setShowAllDetected((p) => !p)}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#1677ff] hover:text-[#4096ff]"
            >
              {showAllDetected ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              {showAllDetected ? 'Hide' : 'View'} all {detectedFields.length} detected source fields
            </button>
            {showAllDetected && (
              <div className="audit-scroll mt-3 max-h-[260px] overflow-auto rounded-[6px] border border-[#f0f0f0]">
                <table className="w-full min-w-[540px] border-separate border-spacing-0 text-left text-[12px]">
                  <thead>
                    <tr>
                      <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-3 py-2 font-semibold">Source Field</th>
                      <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-3 py-2 font-semibold">Type</th>
                      <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-3 py-2 font-semibold">Sample (Masked)</th>
                      <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-3 py-2 font-semibold">Mapped Target</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detectedFields.map((f) => (
                      <tr key={f.field}>
                        <td className="border-b border-[#f0f0f0] px-3 py-1.5 font-mono text-[11px]">{f.field}</td>
                        <td className="border-b border-[#f0f0f0] px-3 py-1.5 text-black/[0.6]">{f.type}</td>
                        <td className="border-b border-[#f0f0f0] px-3 py-1.5 text-black/[0.6]">{f.samplePreview}</td>
                        <td className="border-b border-[#f0f0f0] px-3 py-1.5 text-black/[0.78]">
                          {f.mappedTo ?? <span className="text-black/[0.4]">Preserved (extra)</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Live Preview Card */}
      {previewRows.length > 0 && (
        <section className="ant-card overflow-hidden">
          <div className="border-b border-[#f0f0f0] px-5 py-3.5">
            <h3 className="m-0 text-[15px] font-semibold text-black/[0.88]">
              Live Data Preview (First {previewRows.length} rows)
            </h3>
            <small className="text-[12px] text-black/[0.45]">
              Preview uses your current column mappings and source-based cancellation classification before saving.
            </small>
          </div>
          <div className="audit-scroll overflow-x-auto">
            <table className="w-full min-w-[780px] border-separate border-spacing-0 text-left text-[12px]">
              <thead>
                <tr>
                  <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-3 py-2.5 font-semibold">Booking ID</th>
                  <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-3 py-2.5 font-semibold">Created At (IST)</th>
                  <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-3 py-2.5 font-semibold">Status</th>
                  <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-3 py-2.5 font-semibold">Category</th>
                  <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-3 py-2.5 font-semibold">Actual Source</th>
                  <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-3 py-2.5 font-semibold">City</th>
                  <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-3 py-2.5 font-semibold">Service</th>
                  <th className="border-b border-[#f0f0f0] bg-[#fafafa] px-3 py-2.5 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row) => (
                  <tr key={row.bookingId} className="hover:bg-[#fafafa]">
                    <td className="border-b border-[#f0f0f0] px-3 py-2 font-mono text-[11px]">{row.bookingId}</td>
                    <td className="border-b border-[#f0f0f0] px-3 py-2 whitespace-nowrap tabular-nums">{row.createdAtIst || '—'}</td>
                    <td className="border-b border-[#f0f0f0] px-3 py-2">{row.status || '—'}</td>
                    <td className="border-b border-[#f0f0f0] px-3 py-2"><CategoryChip category={row.effectiveCategory} /></td>
                    <td className="border-b border-[#f0f0f0] px-3 py-2">{row.cancellationSource || '—'}</td>
                    <td className="border-b border-[#f0f0f0] px-3 py-2">{row.city || '—'}</td>
                    <td className="border-b border-[#f0f0f0] px-3 py-2">{row.serviceName || '—'}</td>
                    <td className="border-b border-[#f0f0f0] px-3 py-2 text-right tabular-nums">
                      {formatINR(formatAmountString(row.serviceAmount))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
