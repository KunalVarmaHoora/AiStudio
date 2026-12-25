import { Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { formatIstDateTime } from '../lib/dateUtils';
import type {
  AuthHeaderName,
  CanonicalField,
  DataSourceConfig,
  DetectedFieldInfo,
  SourceType,
  SyncFlaggedRecord,
} from '../types/audit';
import { ConfirmDialog } from './ConfirmDialog';

interface DataSourcesViewProps {
  onDataChanged: () => void;
}

interface TestResult {
  detectedFormat: 'csv' | 'json';
  latencyMs: number;
  rowCount: number;
  headers: string[];
  mappingFlags: string[];
}

interface PreviewResult {
  headers: string[];
  totalRows: number;
  detectedFormat: 'csv' | 'json';
  rawPreview: Record<string, string>[];
  mappedPreview: Record<string, string>[];
}

export function DataSourcesView({ onDataChanged }: DataSourcesViewProps) {
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<DataSourceConfig | null>(null);
  const [allSources, setAllSources] = useState<DataSourceConfig[]>([]);
  const [canonicalFields, setCanonicalFields] = useState<CanonicalField[]>([]);
  const [registeredFields, setRegisteredFields] = useState<
    Array<{
      fieldPath: string;
      normalizedName: string;
      dataType: string;
      sampleValue: string;
      mappedTo: string;
      isAmbiguous: boolean;
    }>
  >([]);
  const [flaggedRecords, setFlaggedRecords] = useState<SyncFlaggedRecord[]>([]);
  const [syncRunning, setSyncRunning] = useState(false);

  const [isAddingNew, setIsAddingNew] = useState(false);
  const [name, setName] = useState('');
  const [sourceType, setSourceType] = useState<SourceType>('json');
  const [url, setUrl] = useState('');
  const [httpMethod, setHttpMethod] = useState<'GET' | 'POST'>('GET');
  const [authHeaderName, setAuthHeaderName] = useState<AuthHeaderName>('x-api-key');
  const [apiKey, setApiKey] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});

  const [detectedFields, setDetectedFields] = useState<DetectedFieldInfo[]>([]);
  const [mappingFlags, setMappingFlags] = useState<string[]>([]);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [previewMode, setPreviewMode] = useState<'raw' | 'mapped'>('raw');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const applyServerConfig = useCallback((ds: DataSourceConfig) => {
    setConfig(ds);
    setIsAddingNew(false);
    setName(ds.name);
    setSourceType(ds.sourceType);
    setUrl(ds.url);
    setHttpMethod(ds.httpMethod);
    setAuthHeaderName(ds.authHeaderName);
    setColumnMapping(ds.columnMapping ?? {});
    setDetectedFields(ds.detectedFields ?? []);
    setMappingFlags(ds.mappingFlags ?? []);
    setApiKey('');
    setClearApiKey(false);
  }, []);

  const loadConfig = useCallback(
    async (id?: number) => {
      setLoading(true);
      setError('');
      try {
        const res = await api.getDataSource(id);
        applyServerConfig(res.dataSource);
        setAllSources(res.dataSources);
        setCanonicalFields(res.canonicalFields);
        setRegisteredFields(res.registeredSourceFields);
        setFlaggedRecords(res.flaggedRecords);
        setSyncRunning(res.syncRunning);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to load data source configuration.');
      } finally {
        setLoading(false);
      }
    },
    [applyServerConfig],
  );

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const headerOptions = useMemo(() => {
    const set = new Set<string>(detectedFields.map((f) => f.fieldPath));
    for (const rf of registeredFields) set.add(rf.fieldPath);
    for (const val of Object.values(columnMapping)) {
      if (val) set.add(val);
    }
    return [...set];
  }, [detectedFields, registeredFields, columnMapping]);

  const connectionPayload = () => ({
    id: isAddingNew ? undefined : config?.id,
    name: name.trim() || 'Metabase Source',
    sourceType,
    url: url.trim(),
    httpMethod,
    authHeaderName,
    apiKey: clearApiKey ? '' : apiKey,
  });

  const handleTest = async () => {
    setError('');
    setNotice('');
    setBusyAction('test');
    try {
      const res = await api.testDataSource(connectionPayload());
      setTestResult({
        detectedFormat: res.detectedFormat,
        latencyMs: res.latencyMs,
        rowCount: res.rowCount,
        headers: res.headers,
        mappingFlags: res.mappingFlags,
      });
      setDetectedFields(res.detectedFields);
      setMappingFlags(res.mappingFlags);
      setColumnMapping((prev) => {
        const next = { ...prev };
        for (const [key, suggested] of Object.entries(res.suggestedMapping)) {
          if (!next[key] || !res.headers.includes(next[key])) {
            next[key] = suggested;
          }
        }
        return next;
      });
      setNotice(
        `Connection succeeded (${res.detectedFormat.toUpperCase()}, ${res.rowCount} rows, ${res.headers.length} fields detected in ${res.latencyMs} ms).`,
      );
    } catch (err: unknown) {
      setTestResult(null);
      setError(err instanceof Error ? err.message : 'Connection test failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePreview = async () => {
    setError('');
    setNotice('');
    setBusyAction('preview');
    try {
      const res = await api.previewDataSource({
        ...connectionPayload(),
        columnMapping,
      });
      setDetectedFields(res.detectedFields);
      setMappingFlags(res.mappingFlags);
      setPreview({
        headers: res.headers,
        totalRows: res.totalRows,
        detectedFormat: res.detectedFormat,
        rawPreview: res.rawPreview,
        mappedPreview: res.mappedPreview,
      });
      setColumnMapping((prev) => {
        const next = { ...prev };
        for (const [key, suggested] of Object.entries(res.suggestedMapping)) {
          if (!next[key] || !res.headers.includes(next[key])) {
            next[key] = suggested;
          }
        }
        return next;
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load data preview.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSave = async () => {
    setError('');
    setNotice('');
    setBusyAction('save');
    try {
      if (isAddingNew) {
        const res = await api.addDataSource({
          ...connectionPayload(),
          columnMapping,
          makeActive: true,
        });
        applyServerConfig(res.dataSource);
        setAllSources(res.dataSources);
        setNotice('New data source added and activated. Automatic sync runs every 30 minutes.');
      } else {
        const res = await api.saveDataSource({
          ...connectionPayload(),
          clearApiKey,
          columnMapping,
        });
        applyServerConfig(res.dataSource);
        setAllSources(res.dataSources);
        setNotice('Data source configuration and column mappings saved permanently.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncNow = async () => {
    setError('');
    setNotice('');
    setBusyAction('sync');
    try {
      const res = await api.syncNow(config?.id);
      applyServerConfig(res.dataSource);
      setAllSources(res.dataSources);
      setFlaggedRecords(res.flaggedRecords);
      setNotice(
        `Sync complete: ${res.result.inserted} inserted, ${res.result.updated} updated, ${res.result.skipped} skipped, ${res.result.flagged} flagged.`,
      );
      await loadConfig(res.dataSource.id);
      onDataChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Synchronization failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePause = async () => {
    setError('');
    setNotice('');
    setBusyAction('pause');
    try {
      const res = await api.pauseSync(config?.id);
      applyServerConfig(res.dataSource);
      setAllSources(res.dataSources);
      setNotice('Background synchronization paused.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to pause synchronization.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResume = async () => {
    setError('');
    setNotice('');
    setBusyAction('resume');
    try {
      const res = await api.resumeSync(config?.id);
      applyServerConfig(res.dataSource);
      setAllSources(res.dataSources);
      setNotice('Background synchronization resumed (every 30 minutes).');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to resume synchronization.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisconnect = async () => {
    setConfirmDisconnect(false);
    setError('');
    setNotice('');
    setBusyAction('disconnect');
    try {
      const res = await api.disconnectSync(config?.id);
      applyServerConfig(res.dataSource);
      setAllSources(res.dataSources);
      setTestResult(null);
      setPreview(null);
      setNotice('Data source disconnected. Existing bookings and audit records remain preserved.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to disconnect data source.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleActivateSource = async (id: number) => {
    setError('');
    setNotice('');
    setBusyAction('activate');
    try {
      const res = await api.activateDataSource(id);
      applyServerConfig(res.dataSource);
      setAllSources(res.dataSources);
      setNotice(`Switched active data source to "${res.dataSource.name}".`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to switch data source.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResolveFlag = async (flagId: number) => {
    try {
      await api.resolveFlaggedRecord(flagId);
      setFlaggedRecords((prev) => prev.filter((f) => f.id !== flagId));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to resolve flag.');
    }
  };

  if (loading) {
    return (
      <div className="ant-card p-6">
        <div className="h-5 w-48 animate-pulse rounded bg-[#f0f0f0]" />
        <div className="mt-4 h-32 w-full animate-pulse rounded bg-[#f5f5f5]" />
      </div>
    );
  }

  const syncStateLabel = !config?.isEnabled
    ? 'Disconnected'
    : config.isPaused
      ? 'Paused'
      : config.lastSyncStatus === 'error'
        ? 'Error'
        : 'Active';

  const previewColumns =
    previewMode === 'raw'
      ? preview?.headers ?? []
      : ['_derived_category', '_derived_source', ...canonicalFields.map((f) => f.key)];
  const previewRows = previewMode === 'raw' ? preview?.rawPreview ?? [] : preview?.mappedPreview ?? [];

  const displayFields =
    detectedFields.length > 0
      ? detectedFields
      : registeredFields.map((rf) => ({
          fieldPath: rf.fieldPath,
          normalizedName: rf.normalizedName,
          dataType: rf.dataType as DetectedFieldInfo['dataType'],
          sampleValue: rf.sampleValue,
          nullable: false,
          mappedTo: rf.mappedTo,
          ambiguousCandidates: rf.isAmbiguous ? [rf.mappedTo] : [],
        }));

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-[8px] border border-[#ffccc7] bg-[#fff2f0] px-4 py-3 text-[13px] text-[#cf1322]"
        >
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-[8px] border border-[#b7eb8f] bg-[#f6ffed] px-4 py-3 text-[13px] text-[#237804]">
          {notice}
        </div>
      )}

      {allSources.length > 0 && (
        <section className="ant-card flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-medium text-black/[0.55]">Configured sources:</span>
            {allSources.map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => void handleActivateSource(src.id)}
                className={`h-8 rounded-[6px] border px-3 text-[12px] font-medium transition-colors ${
                  !isAddingNew && config?.id === src.id
                    ? 'border-[#1677ff] bg-[#e6f4ff] text-[#0958d9]'
                    : 'border-[#d9d9d9] bg-white text-black/[0.72] hover:border-[#4096ff]'
                }`}
              >
                {src.name} ({src.sourceType.toUpperCase()})
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setIsAddingNew(true);
              setName('New Metabase Source');
              setSourceType('json');
              setUrl('');
              setApiKey('');
              setClearApiKey(false);
              setColumnMapping({});
              setDetectedFields([]);
              setPreview(null);
              setTestResult(null);
            }}
            className="inline-flex h-8 items-center gap-1 rounded-[6px] border border-[#1677ff] bg-white px-3 text-[12px] font-medium text-[#1677ff] hover:bg-[#e6f4ff]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Data Source
          </button>
        </section>
      )}

      <section className="ant-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f0f0] px-5 py-3.5">
          <div>
            <h2 className="m-0 text-[15px] font-semibold text-black/[0.88]">
              Synchronization status
            </h2>
            <small className="text-[12px] text-black/[0.45]">
              Automatic backend sync every {config?.syncIntervalMinutes ?? 30} minutes (runs even with browser closed)
            </small>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!config?.url || busyAction !== null || syncRunning}
              onClick={handleSyncNow}
              className="h-8 whitespace-nowrap rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-3.5 text-[13px] font-medium text-white transition-colors hover:border-[#4096ff] hover:bg-[#4096ff] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busyAction === 'sync' || syncRunning ? 'Syncing…' : 'Sync Now'}
            </button>
            {config?.isEnabled && !config.isPaused && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handlePause}
                className="ant-control h-8 whitespace-nowrap px-3.5 text-[13px] font-medium disabled:opacity-50"
              >
                Pause
              </button>
            )}
            {config?.isEnabled && config.isPaused && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleResume}
                className="ant-control h-8 whitespace-nowrap px-3.5 text-[13px] font-medium disabled:opacity-50"
              >
                Resume
              </button>
            )}
            {config?.isEnabled && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => setConfirmDisconnect(true)}
                className="h-8 whitespace-nowrap rounded-[6px] border border-[#ffccc7] bg-white px-3.5 text-[13px] font-medium text-[#cf1322] transition-colors hover:border-[#ff4d4f] hover:bg-[#fff2f0] disabled:opacity-50"
              >
                Disconnect
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="text-[12px] text-black/[0.45]">Connection status</div>
            <div className="mt-1 text-[15px] font-semibold text-black/[0.88]">{syncStateLabel}</div>
          </div>
          <div>
            <div className="text-[12px] text-black/[0.45]">Last successful sync</div>
            <div className="mt-1 text-[13px] font-medium text-black/[0.88]">
              {formatIstDateTime(config?.lastSuccessfulSyncAt ?? null)}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-black/[0.45]">Next scheduled sync</div>
            <div className="mt-1 text-[13px] font-medium text-black/[0.88]">
              {config?.isEnabled && !config.isPaused
                ? formatIstDateTime(config.nextSyncAt)
                : 'Paused / Off'}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-black/[0.45]">Last run counts</div>
            <div className="mt-1 text-[13px] font-medium text-black/[0.88] tabular-nums">
              +{config?.lastSyncInserted ?? 0} new · {config?.lastSyncUpdated ?? 0} updated ·{' '}
              {config?.lastSyncSkipped ?? 0} skipped · {config?.lastSyncFlagged ?? 0} flagged
            </div>
          </div>
        </div>

        {config?.lastSyncMessage && (
          <div
            className={`border-t border-[#f0f0f0] px-5 py-2.5 text-[12px] ${
              config.lastSyncStatus === 'error'
                ? 'bg-[#fff2f0] text-[#cf1322]'
                : 'bg-[#fafafa] text-black/[0.65]'
            }`}
          >
            {config.lastSyncStatus ? `${config.lastSyncStatus.toUpperCase()}: ` : ''}
            {config.lastSyncMessage}
          </div>
        )}
      </section>

      <section className="ant-card overflow-hidden">
        <div className="border-b border-[#f0f0f0] px-5 py-3.5">
          <h2 className="m-0 text-[15px] font-semibold text-black/[0.88]">
            {isAddingNew ? 'Add new data source' : 'Data source connection'}
          </h2>
          <small className="text-[12px] text-black/[0.45]">
            Supports Metabase Public JSON, Public CSV, Private API, and compatible endpoints
          </small>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
              Source name
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Hoora Metabase Cancellations"
                className="ant-control h-9 px-3 text-[13px] font-normal"
              />
            </label>

            <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
              Source type
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as SourceType)}
                className="ant-control h-9 px-3 text-[13px] font-normal"
              >
                <option value="json">Metabase JSON URL</option>
                <option value="csv">Metabase CSV URL</option>
                <option value="api">Private Metabase API</option>
              </select>
            </label>

            {sourceType === 'api' && (
              <>
                <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
                  HTTP method
                  <select
                    value={httpMethod}
                    onChange={(e) => setHttpMethod(e.target.value as 'GET' | 'POST')}
                    className="ant-control h-9 px-3 text-[13px] font-normal"
                  >
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                  </select>
                </label>

                <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
                  Auth header
                  <select
                    value={authHeaderName}
                    onChange={(e) => setAuthHeaderName(e.target.value as AuthHeaderName)}
                    className="ant-control h-9 px-3 text-[13px] font-normal"
                  >
                    <option value="x-api-key">x-api-key</option>
                    <option value="x-metabase-session">X-Metabase-Session</option>
                    <option value="authorization">Authorization: Bearer</option>
                  </select>
                </label>
              </>
            )}
          </div>

          <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
            Endpoint URL
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://metabase.admin.hoora.in/public/question/..."
              className="ant-control h-9 w-full px-3 text-[13px] font-normal"
            />
          </label>

          <div className="grid grid-cols-1 gap-2 md:max-w-lg">
            <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
              <span>
                API key / session token{' '}
                {!isAddingNew && config?.hasApiKey && !clearApiKey && (
                  <span className="ml-1 font-normal text-[#237804]">(Saved encrypted on server)</span>
                )}
              </span>
              <input
                type="password"
                value={apiKey}
                disabled={clearApiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  !isAddingNew && config?.hasApiKey
                    ? 'Leave blank to keep existing key'
                    : 'Optional for public URLs; required for private API'
                }
                autoComplete="new-password"
                className="ant-control h-9 w-full px-3 text-[13px] font-normal disabled:opacity-50"
              />
            </label>
            {!isAddingNew && config?.hasApiKey && (
              <label className="flex items-center gap-2 text-[12px] text-black/[0.65]">
                <input
                  type="checkbox"
                  checked={clearApiKey}
                  onChange={(e) => setClearApiKey(e.target.checked)}
                />
                Remove saved API key on save
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={!url.trim() || busyAction !== null}
              onClick={handleTest}
              className="ant-control h-9 whitespace-nowrap px-4 text-[13px] font-medium disabled:opacity-50"
            >
              {busyAction === 'test' ? 'Testing…' : 'Test Connection'}
            </button>
            <button
              type="button"
              disabled={!url.trim() || busyAction !== null}
              onClick={handlePreview}
              className="ant-control h-9 whitespace-nowrap px-4 text-[13px] font-medium disabled:opacity-50"
            >
              {busyAction === 'preview' ? 'Loading preview…' : 'Preview & Detect Fields'}
            </button>
            <button
              type="button"
              disabled={!url.trim() || !columnMapping.booking_id || busyAction !== null}
              onClick={handleSave}
              className="h-9 whitespace-nowrap rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-4 text-[13px] font-medium text-white transition-colors hover:border-[#4096ff] hover:bg-[#4096ff] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busyAction === 'save' ? 'Saving…' : isAddingNew ? 'Add & Save Source' : 'Save Configuration'}
            </button>
            {isAddingNew && config && (
              <button
                type="button"
                onClick={() => applyServerConfig(config)}
                className="ant-control h-9 px-3 text-[13px]"
              >
                Cancel
              </button>
            )}
          </div>

          {testResult && (
            <div className="grid grid-cols-2 gap-3 rounded-[6px] border border-[#f0f0f0] bg-[#fafafa] p-3.5 text-[12px] sm:grid-cols-4">
              <div>
                <div className="text-black/[0.45]">Format</div>
                <div className="mt-0.5 font-semibold uppercase text-black/[0.88]">
                  {testResult.detectedFormat}
                </div>
              </div>
              <div>
                <div className="text-black/[0.45]">Rows returned</div>
                <div className="mt-0.5 font-semibold text-black/[0.88] tabular-nums">
                  {testResult.rowCount}
                </div>
              </div>
              <div>
                <div className="text-black/[0.45]">Fields detected</div>
                <div className="mt-0.5 font-semibold text-black/[0.88] tabular-nums">
                  {testResult.headers.length}
                </div>
              </div>
              <div>
                <div className="text-black/[0.45]">Response time</div>
                <div className="mt-0.5 font-semibold text-black/[0.88] tabular-nums">
                  {testResult.latencyMs} ms
                </div>
              </div>
            </div>
          )}

          {mappingFlags.length > 0 && (
            <div className="rounded-[6px] border border-[#ffe58f] bg-[#fffbe6] px-4 py-3 text-[12px] text-[#ad6800]">
              <div className="font-semibold">Mapping verification notices:</div>
              <ul className="mt-1 list-disc pl-4">
                {mappingFlags.map((flag, i) => (
                  <li key={i}>{flag}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      <section className="ant-card overflow-hidden">
        <div className="border-b border-[#f0f0f0] px-5 py-3.5">
          <h2 className="m-0 text-[15px] font-semibold text-black/[0.88]">Automatic & manual column mapping</h2>
          <small className="text-[12px] text-black/[0.45]">
            Recognized fields map automatically. Confirmed mappings are preserved across syncs; extra fields stay stored safely.
          </small>
        </div>

        <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
          {canonicalFields.map((field) => {
            const currentValue = columnMapping[field.key] ?? '';
            return (
              <label key={field.key} className="grid gap-1 text-[12px] font-medium text-black/[0.65]">
                <span>
                  {field.label}
                  {field.required && <span className="ml-0.5 text-[#ff4d4f]">*</span>}
                </span>
                {headerOptions.length > 0 ? (
                  <select
                    value={currentValue}
                    onChange={(e) =>
                      setColumnMapping((prev) => ({
                        ...prev,
                        [field.key]: e.target.value,
                      }))
                    }
                    className="ant-control h-8 px-2.5 text-[12px] font-normal"
                  >
                    <option value="">Not mapped</option>
                    {headerOptions.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={currentValue}
                    onChange={(e) =>
                      setColumnMapping((prev) => ({
                        ...prev,
                        [field.key]: e.target.value,
                      }))
                    }
                    placeholder="Source column name"
                    className="ant-control h-8 px-2.5 text-[12px] font-normal"
                  />
                )}
              </label>
            );
          })}
        </div>
      </section>

      {displayFields.length > 0 && (
        <section className="ant-card overflow-hidden">
          <div className="border-b border-[#f0f0f0] px-5 py-3.5">
            <h2 className="m-0 text-[15px] font-semibold text-black/[0.88]">
              Detected source fields ({displayFields.length})
            </h2>
            <small className="text-[12px] text-black/[0.45]">
              All source columns are registered without creating duplicate audit columns
            </small>
          </div>
          <div className="audit-scroll max-h-[280px] overflow-auto">
            <table className="w-full min-w-[680px] border-separate border-spacing-0 text-left text-[12px]">
              <thead>
                <tr>
                  <th className="sticky top-0 border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5 font-semibold">
                    Source Field
                  </th>
                  <th className="sticky top-0 border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5 font-semibold">
                    Detected Type
                  </th>
                  <th className="sticky top-0 border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5 font-semibold">
                    Mapped To
                  </th>
                  <th className="sticky top-0 border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5 font-semibold">
                    Sample Value
                  </th>
                </tr>
              </thead>
              <tbody>
                {displayFields.map((df) => (
                  <tr key={df.fieldPath} className="hover:bg-[#fafafa]">
                    <td className="border-b border-[#f0f0f0] px-4 py-2 font-mono text-black/[0.85]">
                      {df.fieldPath}
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-2 uppercase text-black/[0.6]">
                      {df.dataType}
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-2">
                      {df.mappedTo ? (
                        <span className="rounded bg-[#e6f4ff] px-2 py-0.5 font-medium text-[#0958d9]">
                          {canonicalFields.find((f) => f.key === df.mappedTo)?.label ?? df.mappedTo}
                        </span>
                      ) : (
                        <span className="text-black/[0.45]">Preserved extra field</span>
                      )}
                    </td>
                    <td className="max-w-[260px] truncate border-b border-[#f0f0f0] px-4 py-2 text-black/[0.65]">
                      {df.sampleValue || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {preview && (
        <section className="ant-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f0f0] px-5 py-3.5">
            <div>
              <h2 className="m-0 text-[15px] font-semibold text-black/[0.88]">Data preview</h2>
              <small className="text-[12px] text-black/[0.45] tabular-nums">
                Showing first {previewRows.length} of {preview.totalRows} rows (
                {preview.detectedFormat.toUpperCase()})
              </small>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewMode('raw')}
                className={`h-8 rounded-[6px] border px-3 text-[12px] font-medium transition-colors ${
                  previewMode === 'raw'
                    ? 'border-[#1677ff] bg-[#1677ff] text-white'
                    : 'border-[#d9d9d9] bg-white text-black/[0.72] hover:border-[#4096ff]'
                }`}
              >
                Source columns
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('mapped')}
                className={`h-8 rounded-[6px] border px-3 text-[12px] font-medium transition-colors ${
                  previewMode === 'mapped'
                    ? 'border-[#1677ff] bg-[#1677ff] text-white'
                    : 'border-[#d9d9d9] bg-white text-black/[0.72] hover:border-[#4096ff]'
                }`}
              >
                Mapped & classified
              </button>
            </div>
          </div>

          <div className="audit-scroll max-h-[380px] overflow-auto">
            <table className="w-max min-w-full border-separate border-spacing-0 text-left text-[12px]">
              <thead>
                <tr>
                  {previewColumns.map((col) => (
                    <th
                      key={col}
                      className="sticky top-0 z-[1] whitespace-nowrap border-b border-[#f0f0f0] bg-[#fafafa] px-3.5 py-2.5 font-semibold text-black/[0.88]"
                    >
                      {previewMode === 'mapped'
                        ? col === '_derived_category'
                          ? 'Derived Category'
                          : col === '_derived_source'
                            ? 'Derived Source'
                            : canonicalFields.find((f) => f.key === col)?.label ?? col
                        : col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={Math.max(1, previewColumns.length)}
                      className="px-4 py-8 text-center text-black/[0.45]"
                    >
                      No rows returned by endpoint.
                    </td>
                  </tr>
                ) : (
                  previewRows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-[#fafafa]">
                      {previewColumns.map((col) => (
                        <td
                          key={col}
                          className="max-w-[240px] truncate border-b border-[#f0f0f0] px-3.5 py-2 text-black/[0.78]"
                          title={row[col] ?? ''}
                        >
                          {row[col] || <span className="text-black/[0.25]">—</span>}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {flaggedRecords.length > 0 && (
        <section className="ant-card overflow-hidden">
          <div className="border-b border-[#f0f0f0] px-5 py-3.5">
            <h2 className="m-0 text-[15px] font-semibold text-black/[0.88]">
              Flagged sync & classification issues ({flaggedRecords.length})
            </h2>
            <small className="text-[12px] text-black/[0.45]">
              Records requiring Admin review (missing IDs, invalid dates, conflicts, unmapped sources)
            </small>
          </div>
          <div className="audit-scroll max-h-[260px] overflow-auto">
            <table className="w-full min-w-[640px] border-separate border-spacing-0 text-left text-[12px]">
              <thead>
                <tr>
                  <th className="sticky top-0 border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5 font-semibold">
                    Issue
                  </th>
                  <th className="sticky top-0 border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5 font-semibold">
                    Booking ID
                  </th>
                  <th className="sticky top-0 border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5 font-semibold">
                    Details
                  </th>
                  <th className="sticky top-0 border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5 text-right font-semibold">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {flaggedRecords.map((flag) => (
                  <tr key={flag.id} className="hover:bg-[#fafafa]">
                    <td className="border-b border-[#f0f0f0] px-4 py-2 font-medium text-[#cf1322]">
                      {flag.issueType}
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-2 font-mono">
                      {flag.bookingId || '—'}
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-2 text-black/[0.75]">
                      {flag.details}
                    </td>
                    <td className="border-b border-[#f0f0f0] px-4 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => void handleResolveFlag(flag.id)}
                        className="ant-control !h-7 px-2.5 text-[11px]"
                      >
                        Dismiss
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirmDisconnect}
        title="Disconnect data source?"
        description="Automatic synchronization will stop and saved connection credentials will be removed. All synced bookings, audit statuses, remarks, and custom columns will remain preserved."
        confirmLabel="Disconnect"
        onConfirm={handleDisconnect}
        onCancel={() => setConfirmDisconnect(false)}
      />
    </div>
  );
}
