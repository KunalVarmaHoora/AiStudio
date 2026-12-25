import { Database, Download, Trash2, Upload, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type AuditPatch, AuditTable } from './components/AuditTable';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CustomColumnModal } from './components/CustomColumnModal';
import { DataSourcesView } from './components/DataSourcesView';
import { DateRangePicker } from './components/DateRangePicker';
import { DistributionChart } from './components/DistributionChart';
import { ImportModal } from './components/ImportModal';
import { LoginView } from './components/LoginView';
import { RecordDetailDrawer } from './components/RecordDetailDrawer';
import { UserManagementView } from './components/UserManagementView';
import { UserProfileMenu } from './components/UserProfileMenu';
import { formatINR, VIEWS } from './data/auditData';
import { logoutCurrentUser, restoreSession } from './lib/authStore';
import {
  clearAllLocalData,
  deleteCustomColumn,
  exportCategoryCsv,
  type ImportResult,
  loadCustomColumns,
  mergeIncomingRecords,
  parseDatasetObjects,
  queryBookingsAndSummary,
  saveCustomColumn,
  updateBookingAudit,
} from './lib/localStore';
import {
  buildNextScheduledSyncIso,
  detectFieldsAndMapping,
  emptySyncSummary,
  fetchMetabaseText,
  isCatchUpSyncDue,
  isScheduledSyncDue,
  loadMetabaseConfig,
  saveMetabaseConfig,
} from './lib/metabaseStore';
import { hasPermission } from './lib/permissions';
import type {
  AuditFilters,
  AuthUser,
  BookingRecord,
  CustomColumn,
  CustomColumnScope,
  CustomColumnType,
  MetabaseConfig,
  PageView,
} from './types/audit';

const EMPTY_FILTERS: AuditFilters = {
  city: '',
  service: '',
  bookingType: '',
  medium: '',
  bookingStatus: '',
  status: '',
  cancellationSource: '',
  from: '',
  to: '',
  cancelledFrom: '',
  cancelledTo: '',
  q: '',
};

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => restoreSession());
  const [pageView, setPageView] = useState<PageView>('Dashboard');
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [refreshTick, setRefreshTick] = useState(0);

  const [cols, setCols] = useState<CustomColumn[]>(() => loadCustomColumns());
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [importOpen, setImportOpen] = useState(false);
  const [customColOpen, setCustomColOpen] = useState(false);
  const [editingCol, setEditingCol] = useState<CustomColumn | null>(null);
  const [pendingDeleteCol, setPendingDeleteCol] = useState<CustomColumn | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [metabaseConfig, setMetabaseConfig] = useState<MetabaseConfig>(() => loadMetabaseConfig());
  const [syncingMetabase, setSyncingMetabase] = useState(false);
  const syncInFlightRef = useRef(false);

  const role = currentUser?.role ?? null;
  const perms = useMemo(
    () => ({
      viewDashboard: hasPermission(role, 'viewDashboard'),
      viewPartner: hasPermission(role, 'viewPartner'),
      viewCustomer: hasPermission(role, 'viewCustomer'),
      viewHoora: hasPermission(role, 'viewHoora'),
      viewChartsAndKpis: hasPermission(role, 'viewChartsAndKpis'),
      applyFilters: hasPermission(role, 'applyFilters'),
      searchRecords: hasPermission(role, 'searchRecords'),
      viewRecordDetails: hasPermission(role, 'viewRecordDetails'),
      createCustomColumns: hasPermission(role, 'createCustomColumns'),
      editCustomColumnValues: hasPermission(role, 'editCustomColumnValues'),
      updateAuditStatus: hasPermission(role, 'updateAuditStatus'),
      editAuditRemarks: hasPermission(role, 'editAuditRemarks'),
      editColumnConfig: hasPermission(role, 'editColumnConfig'),
      deleteCustomColumns: hasPermission(role, 'deleteCustomColumns'),
      importData: hasPermission(role, 'importData'),
      exportCsv: hasPermission(role, 'exportCsv'),
      clearData: hasPermission(role, 'clearData'),
      manageUsers: hasPermission(role, 'manageUsers'),
      overrideClassification: hasPermission(role, 'overrideClassification'),
      accessUnmapped: hasPermission(role, 'accessUnmapped'),
      manageDataSources: hasPermission(role, 'manageDataSources'),
      configureMetabaseUrl: hasPermission(role, 'configureMetabaseUrl'),
      configureColumnMapping: hasPermission(role, 'configureColumnMapping'),
      manualSync: hasPermission(role, 'manualSync'),
      configureAutoSync: hasPermission(role, 'configureAutoSync'),
      logout: hasPermission(role, 'logout'),
    }),
    [role],
  );

  const canAccessView = useCallback(
    (view: PageView): boolean => {
      switch (view) {
        case 'Dashboard':
          return perms.viewDashboard;
        case 'Partner':
          return perms.viewPartner;
        case 'Customer':
          return perms.viewCustomer;
        case 'Hoora':
          return perms.viewHoora;
        case 'Unmapped':
          return perms.accessUnmapped;
        case 'DataSources':
          return perms.manageDataSources;
        case 'UserManagement':
          return perms.manageUsers;
      }
    },
    [perms],
  );

  const effectivePageView: PageView = canAccessView(pageView) ? pageView : 'Dashboard';
  const isUserManagementView = effectivePageView === 'UserManagement';
  const isDataSourcesView = effectivePageView === 'DataSources';
  const isAdminPanelView = isUserManagementView || isDataSourcesView;
  const auditView = isAdminPanelView ? 'Dashboard' : effectivePageView;

  const persistMetabaseConfig = useCallback((next: MetabaseConfig) => {
    saveMetabaseConfig(next);
    setMetabaseConfig(next);
  }, []);

  const handleMetabaseSync = useCallback(
    async (
      overrideConfig?: MetabaseConfig,
    ): Promise<{ ok: boolean; error?: string; config?: MetabaseConfig }> => {
      if (!perms.manualSync && !overrideConfig) return { ok: false, error: 'Not permitted.' };
      if (!perms.manageDataSources) return { ok: false, error: 'Not permitted.' };
      if (syncInFlightRef.current) {
        return { ok: false, error: 'A synchronization is already in progress.' };
      }

      const activeConfig = overrideConfig ?? loadMetabaseConfig();
      if (!activeConfig.connected || !activeConfig.url) {
        return { ok: false, error: 'No Metabase URL is connected.' };
      }

      syncInFlightRef.current = true;
      setSyncingMetabase(true);
      persistMetabaseConfig({
        ...activeConfig,
        lastSyncStatus: 'syncing',
        lastSyncError: null,
      });

      try {
        const fetched = await fetchMetabaseText(activeConfig.url);
        const objects = parseDatasetObjects(fetched.text, fetched.format);
        const nowIso = new Date().toISOString();

        if (objects.length === 0) {
          const updatedConfig: MetabaseConfig = {
            ...activeConfig,
            format: fetched.format,
            fetchMode: fetched.fetchMode,
            lastSyncAt: nowIso,
            nextScheduledSyncAt:
              activeConfig.autoSyncEnabled && !activeConfig.syncPaused
                ? buildNextScheduledSyncIso(nowIso)
                : null,
            lastSyncStatus: 'success',
            lastSyncError: null,
            lastSyncSummary: emptySyncSummary(),
          };
          persistMetabaseConfig(updatedConfig);
          setNotice(
            'Metabase returned 0 records. All existing historical bookings and audit edits were preserved.',
          );
          return { ok: true, config: updatedConfig };
        }

        const detected = detectFieldsAndMapping(objects, activeConfig.mapping);
        const mergeRes = mergeIncomingRecords(objects, detected.mapping);

        const updatedConfig: MetabaseConfig = {
          ...activeConfig,
          format: fetched.format,
          fetchMode: fetched.fetchMode,
          mapping: detected.mapping,
          detectedFields: detected.detectedFields,
          lastSyncAt: nowIso,
          nextScheduledSyncAt:
            activeConfig.autoSyncEnabled && !activeConfig.syncPaused
              ? buildNextScheduledSyncIso(nowIso)
              : null,
          lastSyncStatus: 'success',
          lastSyncError: null,
          lastSyncSummary: {
            ...mergeRes,
            missingRequired: detected.missingRequired,
            ambiguousFields: detected.ambiguousFields,
          },
        };
        persistMetabaseConfig(updatedConfig);
        setRefreshTick((t) => t + 1);
        return { ok: true, config: updatedConfig };
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : 'Unable to synchronize data from Metabase.';
        const failedConfig: MetabaseConfig = {
          ...activeConfig,
          lastSyncStatus: 'error',
          lastSyncError: message,
          nextScheduledSyncAt:
            activeConfig.autoSyncEnabled && !activeConfig.syncPaused
              ? buildNextScheduledSyncIso()
              : null,
        };
        persistMetabaseConfig(failedConfig);
        return { ok: false, error: message, config: failedConfig };
      } finally {
        syncInFlightRef.current = false;
        setSyncingMetabase(false);
      }
    },
    [perms.manualSync, perms.manageDataSources, persistMetabaseConfig],
  );

  const handleDisconnectMetabase = useCallback(() => {
    if (!perms.configureMetabaseUrl) return;
    const current = loadMetabaseConfig();
    persistMetabaseConfig({
      ...current,
      connected: false,
      syncPaused: false,
      nextScheduledSyncAt: null,
      lastSyncStatus: 'idle',
      lastSyncError: null,
    });
  }, [perms.configureMetabaseUrl, persistMetabaseConfig]);

  // Trigger catch-up sync when reopened after 30 minutes & schedule checks while open
  useEffect(() => {
    if (!currentUser || !perms.manageDataSources) return;
    if (!metabaseConfig.connected || !metabaseConfig.autoSyncEnabled || metabaseConfig.syncPaused) {
      return;
    }

    if (isCatchUpSyncDue(metabaseConfig)) {
      void handleMetabaseSync(metabaseConfig);
    }

    const timer = setInterval(() => {
      const latest = loadMetabaseConfig();
      if (isScheduledSyncDue(latest)) {
        void handleMetabaseSync(latest);
      }
    }, 60_000);

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const latest = loadMetabaseConfig();
      if (isScheduledSyncDue(latest)) {
        void handleMetabaseSync(latest);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentUser,
    perms.manageDataSources,
    metabaseConfig.connected,
    metabaseConfig.autoSyncEnabled,
    metabaseConfig.syncPaused,
    handleMetabaseSync,
  ]);

  useEffect(() => {
    if (currentUser && pageView !== effectivePageView) {
      setPageView(effectivePageView);
      setPage(1);
      setSelectedBookingId(null);
    }
  }, [currentUser, pageView, effectivePageView]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) => (prev.q === searchInput ? prev : { ...prev, q: searchInput }));
      setPage(1);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { bookings: bookingsRes, summary } = useMemo(
    () => queryBookingsAndSummary(auditView, filters, page, pageSize),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [auditView, filters, page, pageSize, refreshTick],
  );

  const rows = bookingsRes.items;
  const total = bookingsRes.total;
  const totalPages = bookingsRes.totalPages;
  const filterOptions = bookingsRes.filterOptions;

  const selectedRow = useMemo<BookingRecord | null>(
    () =>
      perms.viewRecordDetails && selectedBookingId
        ? rows.find((r) => r.bookingId === selectedBookingId) ?? null
        : null,
    [perms.viewRecordDetails, selectedBookingId, rows],
  );

  const resetUiOverlays = useCallback(() => {
    setImportOpen(false);
    setCustomColOpen(false);
    setEditingCol(null);
    setPendingDeleteCol(null);
    setConfirmClearOpen(false);
    setSelectedBookingId(null);
    setNotice('');
    setError('');
  }, []);

  const handleAuthenticated = useCallback(
    (user: AuthUser) => {
      setCurrentUser(user);
      setPageView('Dashboard');
      setPage(1);
      resetUiOverlays();
      setCols(loadCustomColumns());
      setRefreshTick((t) => t + 1);
    },
    [resetUiOverlays],
  );

  const handleLogout = useCallback(() => {
    logoutCurrentUser();
    setCurrentUser(null);
    setPageView('Dashboard');
    setPage(1);
    resetUiOverlays();
  }, [resetUiOverlays]);

  const handleNavigate = (nextView: PageView) => {
    if (!canAccessView(nextView)) {
      setError('You do not have permission to access that section.');
      return;
    }
    setError('');
    setPageView(nextView);
    setPage(1);
    setSelectedBookingId(null);
  };

  const updateFilter = (patch: Partial<AuditFilters>) => {
    if (!perms.applyFilters) return;
    setFilters((prev) => ({ ...prev, ...patch }));
    setPage(1);
  };

  const handleResetFilters = () => {
    if (!perms.applyFilters && !perms.searchRecords) return;
    setSearchInput('');
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const handleImported = (res: ImportResult) => {
    if (!perms.importData) {
      setError('Only Admin can import CSV / JSON data.');
      return;
    }
    setError('');
    setNotice(
      `Imported ${res.inserted} new and updated ${res.updated} existing records` +
        (res.duplicatesInBatch > 0 ? ` (${res.duplicatesInBatch} duplicates skipped)` : '') +
        (res.skipped > 0 ? ` · ${res.skipped} rows missing Booking ID skipped` : '') +
        '.',
    );
    setRefreshTick((t) => t + 1);
  };

  const handleUpdateAudit = useCallback(
    async (bookingId: string, patch: AuditPatch): Promise<boolean> => {
      setError('');
      const sanitized: {
        auditStatus?: string;
        auditRemarks?: string;
        customValues?: Record<string, string>;
      } = {};
      if (patch.auditStatus !== undefined && perms.updateAuditStatus) {
        sanitized.auditStatus = patch.auditStatus;
      }
      if (patch.auditRemarks !== undefined && perms.editAuditRemarks) {
        sanitized.auditRemarks = patch.auditRemarks;
      }
      if (patch.customValues !== undefined && perms.editCustomColumnValues) {
        sanitized.customValues = patch.customValues;
      }
      if (Object.keys(sanitized).length === 0) {
        setError('You do not have permission to update this audit field.');
        return false;
      }

      try {
        const updated = updateBookingAudit(bookingId, {
          ...sanitized,
          updatedBy: currentUser?.email,
        });
        if (!updated) {
          setError('Booking record not found.');
          return false;
        }
        setRefreshTick((t) => t + 1);
        return true;
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to save audit update.');
        return false;
      }
    },
    [
      perms.updateAuditStatus,
      perms.editAuditRemarks,
      perms.editCustomColumnValues,
      currentUser?.email,
    ],
  );

  const handleSaveColumn = async (payload: {
    key?: string;
    name: string;
    columnType: CustomColumnType;
    opts: string[];
    scope: CustomColumnScope;
  }) => {
    if (payload.key) {
      if (!perms.editColumnConfig) {
        throw new Error('Only Admin can edit custom column configuration.');
      }
    } else if (!perms.createCustomColumns) {
      throw new Error('You do not have permission to create custom columns.');
    }
    saveCustomColumn(payload);
    setCols(loadCustomColumns());
    setRefreshTick((t) => t + 1);
  };

  const handleConfirmDeleteColumn = () => {
    if (!pendingDeleteCol) return;
    if (!perms.deleteCustomColumns) {
      setPendingDeleteCol(null);
      setError('Only Admin can delete custom columns.');
      return;
    }
    deleteCustomColumn(pendingDeleteCol.key);
    setCols(loadCustomColumns());
    setPendingDeleteCol(null);
    setRefreshTick((t) => t + 1);
  };

  const handleExportCsv = () => {
    if (!perms.exportCsv) {
      setError('Only Admin can export CSV files.');
      return;
    }
    exportCategoryCsv(auditView, filters, cols);
  };

  const handleConfirmClearAll = () => {
    if (!perms.clearData) {
      setConfirmClearOpen(false);
      setError('Only Admin can clear stored data.');
      return;
    }
    clearAllLocalData();
    setCols([]);
    setSelectedBookingId(null);
    setConfirmClearOpen(false);
    setNotice('Cleared all locally stored bookings, custom columns, and audit history.');
    setRefreshTick((t) => t + 1);
  };

  if (!currentUser) {
    return <LoginView onAuthenticated={handleAuthenticated} />;
  }

  const navItems: Array<{ id: PageView; label: string; count: number }> = [
    ...(perms.viewDashboard
      ? [{ id: 'Dashboard' as PageView, label: 'Dashboard', count: summary.navCounts.Dashboard }]
      : []),
    ...VIEWS.filter((v) => canAccessView(v)).map((v) => ({
      id: v as PageView,
      label: v,
      count: summary.navCounts[v],
    })),
    ...(perms.accessUnmapped
      ? [{ id: 'Unmapped' as PageView, label: 'Unmapped', count: summary.navCounts.Unmapped }]
      : []),
  ];

  const kpis: Array<{ label: string; value: string | number; targetView?: PageView }> = [
    { label: 'Bookings in view', value: summary.kpis.totalBookings },
    { label: 'Cancelled bookings', value: summary.kpis.cancelledBookings },
    { label: 'Cancelled service value', value: formatINR(summary.kpis.cancelledValue) },
    { label: 'Audit completed', value: summary.kpis.auditCompleted },
    { label: 'Pending audit', value: summary.kpis.pendingAudit },
    {
      label: 'Partner cancellations',
      value: summary.kpis.partnerCount,
      targetView: perms.viewPartner ? 'Partner' : undefined,
    },
    {
      label: 'Customer cancellations',
      value: summary.kpis.customerCount,
      targetView: perms.viewCustomer ? 'Customer' : undefined,
    },
    {
      label: 'Hoora cancellations',
      value: summary.kpis.hooraCount,
      targetView: perms.viewHoora ? 'Hoora' : undefined,
    },
    {
      label: 'Unmapped cancellations',
      value: summary.kpis.unmappedCount,
      targetView: perms.accessUnmapped ? 'Unmapped' : undefined,
    },
  ];

  const startIndex = total === 0 ? 0 : (bookingsRes.page - 1) * pageSize + 1;
  const endIndex = Math.min(total, bookingsRes.page * pageSize);

  return (
    <div className="min-h-screen bg-[#f5f5f5] text-black/[0.88]">
      <aside className="bg-[#001529] text-white min-[901px]:fixed min-[901px]:inset-y-0 min-[901px]:left-0 min-[901px]:flex min-[901px]:w-[220px] min-[901px]:flex-col">
        <div className="flex h-[64px] items-center border-b border-white/[0.1] px-6">
          <h2 className="m-0 text-[22px] font-semibold tracking-tight text-white">Hoora</h2>
        </div>

        <div className="flex-1 px-3 py-4">
          <small className="mb-2 block px-3 text-[11px] font-medium tracking-wider text-white/[0.45]">
            OPERATIONS / AUDIT
          </small>
          <nav aria-label="Cancellation views" className="flex flex-wrap gap-1 min-[901px]:flex-col">
            {navItems.map((item) => {
              const active = item.id === effectivePageView;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`flex h-[40px] items-center justify-between gap-2 whitespace-nowrap rounded-[8px] border-0 px-3 text-left text-[14px] transition-colors min-[901px]:w-full ${
                    active
                      ? 'bg-[#1677ff] font-medium text-white'
                      : 'bg-transparent text-white/[0.65] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <span>{item.label}</span>
                  <span className={`text-[12px] tabular-nums ${active ? 'text-white' : 'text-white/[0.45]'}`}>
                    {item.count}
                  </span>
                </button>
              );
            })}
          </nav>

          {(perms.manageDataSources || perms.manageUsers) && (
            <div className="mt-5 space-y-1 border-t border-white/[0.1] pt-4">
              <small className="mb-2 block px-3 text-[11px] font-medium tracking-wider text-white/[0.45]">
                ADMINISTRATION
              </small>
              {perms.manageDataSources && (
                <button
                  type="button"
                  onClick={() => handleNavigate('DataSources')}
                  className={`flex h-[40px] w-full items-center gap-2 whitespace-nowrap rounded-[8px] border-0 px-3 text-left text-[14px] transition-colors ${
                    isDataSourcesView
                      ? 'bg-[#1677ff] font-medium text-white'
                      : 'bg-transparent text-white/[0.65] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <Database className="h-4 w-4 shrink-0" />
                  <span>Data Sources</span>
                </button>
              )}
              {perms.manageUsers && (
                <button
                  type="button"
                  onClick={() => handleNavigate('UserManagement')}
                  className={`flex h-[40px] w-full items-center gap-2 whitespace-nowrap rounded-[8px] border-0 px-3 text-left text-[14px] transition-colors ${
                    isUserManagementView
                      ? 'bg-[#1677ff] font-medium text-white'
                      : 'bg-transparent text-white/[0.65] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <Users className="h-4 w-4 shrink-0" />
                  <span>User Management</span>
                </button>
              )}
            </div>
          )}
        </div>
      </aside>

      <div className="min-[901px]:ml-[220px]">
        <header className="border-b border-[#f0f0f0] bg-white px-5 py-4 min-[901px]:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="m-0 text-[12px] text-black/[0.45]">
                Operations <span className="mx-1">/</span>{' '}
                {isUserManagementView
                  ? 'User Management'
                  : isDataSourcesView
                    ? 'Data Sources'
                    : effectivePageView}
              </p>
              <h1 className="m-0 mt-1 text-[20px] font-semibold leading-snug text-black/[0.88]">
                {isUserManagementView
                  ? 'User management'
                  : isDataSourcesView
                    ? 'Data sources'
                    : 'Booking cancellation audit'}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isAdminPanelView && perms.importData && (
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-4 text-[13px] font-medium text-white transition-colors hover:border-[#4096ff] hover:bg-[#4096ff]"
                >
                  <Upload className="h-4 w-4" />
                  Upload CSV / JSON
                </button>
              )}
              {!isAdminPanelView && perms.exportCsv && (
                <button
                  type="button"
                  disabled={total === 0}
                  onClick={handleExportCsv}
                  className="ant-control inline-flex h-9 items-center gap-1.5 whitespace-nowrap px-4 text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  Export CSV
                </button>
              )}
              {!isAdminPanelView && perms.clearData && summary.navCounts.Dashboard > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[6px] border border-[#ffccc7] bg-white px-3 text-[13px] font-medium text-[#cf1322] transition-colors hover:bg-[#fff2f0]"
                  title="Clear locally stored data"
                >
                  <Trash2 className="h-4 w-4" />
                  Clear
                </button>
              )}
              {perms.logout && <UserProfileMenu user={currentUser} onLogout={handleLogout} />}
            </div>
          </div>
        </header>

        <main className="space-y-4 p-4 min-[901px]:p-6">
          {error && (
            <div
              role="alert"
              className="rounded-[8px] border border-[#ffccc7] bg-[#fff2f0] px-4 py-3 text-[13px] text-[#cf1322]"
            >
              {error}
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

          {isUserManagementView && perms.manageUsers ? (
            <UserManagementView
              currentUser={currentUser}
              onCurrentUserUpdated={setCurrentUser}
              onCurrentSessionInvalidated={handleLogout}
            />
          ) : isDataSourcesView && perms.manageDataSources ? (
            <DataSourcesView
              config={metabaseConfig}
              totalRecords={summary.navCounts.Dashboard}
              syncing={syncingMetabase}
              canConfigureUrl={perms.configureMetabaseUrl}
              canConfigureMapping={perms.configureColumnMapping}
              canManualSync={perms.manualSync}
              canConfigureAutoSync={perms.configureAutoSync}
              canImportFallback={perms.importData}
              onSaveConfig={persistMetabaseConfig}
              onSyncNow={handleMetabaseSync}
              onDisconnect={handleDisconnectMetabase}
              onOpenManualImport={() => setImportOpen(true)}
            />
          ) : (
            <>
          {(perms.applyFilters || perms.searchRecords) && (
          <section className="ant-card p-5">
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
                City
                <select
                  value={filters.city}
                  onChange={(e) => updateFilter({ city: e.target.value })}
                  className="ant-control min-w-[135px] px-3 text-[13px] font-normal"
                >
                  <option value="">All</option>
                  {filterOptions.cities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
                Service
                <select
                  value={filters.service}
                  onChange={(e) => updateFilter({ service: e.target.value })}
                  className="ant-control min-w-[145px] px-3 text-[13px] font-normal"
                >
                  <option value="">All</option>
                  {filterOptions.services.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
                Booking type
                <select
                  value={filters.bookingType}
                  onChange={(e) => updateFilter({ bookingType: e.target.value })}
                  className="ant-control min-w-[140px] px-3 text-[13px] font-normal"
                >
                  <option value="">All</option>
                  {filterOptions.bookingTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
                Medium
                <select
                  value={filters.medium}
                  onChange={(e) => updateFilter({ medium: e.target.value })}
                  className="ant-control min-w-[120px] px-3 text-[13px] font-normal"
                >
                  <option value="">All</option>
                  {filterOptions.mediums.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
                Audit status
                <select
                  value={filters.status}
                  onChange={(e) => updateFilter({ status: e.target.value })}
                  className="ant-control min-w-[135px] px-3 text-[13px] font-normal"
                >
                  <option value="">All</option>
                  {filterOptions.statuses.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
                <span>Date Filter</span>
                <DateRangePicker
                  from={filters.from}
                  to={filters.to}
                  onApply={(from, to) => updateFilter({ from, to })}
                  onClear={() => updateFilter({ from: '', to: '' })}
                />
              </div>

              <label className="grid min-w-[180px] flex-1 gap-1.5 text-[12px] font-medium text-black/[0.65]">
                Search
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Booking ID, customer, service, reason…"
                  className="ant-control w-full px-3 text-[13px] font-normal placeholder:text-black/[0.3]"
                />
              </label>

              <button
                type="button"
                onClick={handleResetFilters}
                className="ant-control whitespace-nowrap px-4 text-[13px] font-medium shadow-[0_2px_0_rgba(0,0,0,0.02)]"
              >
                Reset
              </button>
            </div>
          </section>
          )}

          {perms.viewChartsAndKpis && (
            <>
              <div className="grid grid-cols-1 gap-4 min-[551px]:grid-cols-2 min-[901px]:grid-cols-3">
                {kpis.map(({ label, value, targetView }) =>
                  targetView ? (
                    <button
                      key={label}
                      type="button"
                      onClick={() => handleNavigate(targetView)}
                      className={`ant-card px-6 py-5 text-left transition-colors hover:border-[#4096ff] ${
                        effectivePageView === targetView ? 'border-[#1677ff] ring-1 ring-[#1677ff]/25' : ''
                      }`}
                    >
                      <div className="text-[13px] text-black/[0.45]">{label}</div>
                      <div className="mt-1.5 text-[28px] font-semibold leading-tight text-black/[0.88] tabular-nums">
                        {value}
                      </div>
                    </button>
                  ) : (
                    <div key={label} className="ant-card px-6 py-5">
                      <div className="text-[13px] text-black/[0.45]">{label}</div>
                      <div className="mt-1.5 text-[28px] font-semibold leading-tight text-black/[0.88] tabular-nums">
                        {value}
                      </div>
                    </div>
                  ),
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 min-[551px]:grid-cols-2 min-[901px]:grid-cols-3">
                <DistributionChart
                  title="Date-wise cancellations"
                  items={summary.charts.byDate}
                  activeValue={filters.from && filters.from === filters.to ? filters.from : ''}
                  onSelect={(date) => updateFilter({ from: date, to: date })}
                />
                <DistributionChart
                  title="City-wise cancellations"
                  items={summary.charts.byCity}
                  activeValue={filters.city}
                  onSelect={(city) => updateFilter({ city })}
                />
                <DistributionChart
                  title="Service-wise cancellations"
                  items={summary.charts.byService}
                  activeValue={filters.service}
                  onSelect={(service) => updateFilter({ service })}
                />
              </div>
            </>
          )}

          <section className="ant-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f0f0] px-5 py-3.5">
              <div>
                <h3 className="m-0 text-[15px] font-semibold text-black/[0.88]">
                  Booking audit records
                </h3>
                <small className="text-[12px] text-black/[0.45] tabular-nums">
                  {total} matching records
                  {summary.reconciliation.reconciled
                    ? ' · Category totals reconciled'
                    : ` · ${summary.reconciliation.overlapCount} overlap`}
                </small>
              </div>
              {perms.createCustomColumns && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCol(null);
                    setCustomColOpen(true);
                  }}
                  className="whitespace-nowrap rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-4 py-1.5 text-[13px] font-medium text-white shadow-[0_2px_0_rgba(5,145,255,0.1)] transition-colors hover:border-[#4096ff] hover:bg-[#4096ff]"
                >
                  + Custom column
                </button>
              )}
            </div>

            {summary.navCounts.Dashboard === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <Upload className="h-8 w-8 text-[#1677ff]" />
                <p className="mt-3 text-[15px] font-semibold text-black/[0.88]">
                  No booking data loaded yet
                </p>
                <p className="mt-1 max-w-md text-[13px] text-black/[0.45]">
                  {perms.importData
                    ? 'Upload a Metabase CSV or JSON export to view KPIs, charts, and audit cancellation records directly in your browser.'
                    : 'An Admin needs to upload a Metabase CSV or JSON export before records appear here.'}
                </p>
                {perms.importData && (
                  <button
                    type="button"
                    onClick={() => setImportOpen(true)}
                    className="mt-4 h-9 rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-5 text-[13px] font-medium text-white hover:border-[#4096ff] hover:bg-[#4096ff]"
                  >
                    Upload CSV / JSON
                  </button>
                )}
              </div>
            ) : (
              <>
                <AuditTable
                  rows={rows}
                  view={auditView}
                  customCols={cols}
                  canEditColumnConfig={perms.editColumnConfig}
                  canDeleteCustomColumns={perms.deleteCustomColumns}
                  canUpdateAuditStatus={perms.updateAuditStatus}
                  canEditAuditRemarks={perms.editAuditRemarks}
                  canEditCustomColumnValues={perms.editCustomColumnValues}
                  canViewRecordDetails={perms.viewRecordDetails}
                  loading={false}
                  savingIds={{}}
                  onUpdateAudit={handleUpdateAudit}
                  onRequestEditColumn={(col) => {
                    if (!perms.editColumnConfig) return;
                    setEditingCol(col);
                    setCustomColOpen(true);
                  }}
                  onRequestDeleteColumn={(col) => {
                    if (!perms.deleteCustomColumns) return;
                    setPendingDeleteCol(col);
                  }}
                  onSelectRow={(row) => {
                    if (!perms.viewRecordDetails) return;
                    setSelectedBookingId(row.bookingId);
                  }}
                  onResetFilters={handleResetFilters}
                />

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#f0f0f0] bg-white px-5 py-3 text-[12px] text-black/[0.65]">
                  <span className="tabular-nums">
                    Showing {startIndex}–{endIndex} of {total}
                  </span>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5">
                      <span>Rows</span>
                      <select
                        value={pageSize}
                        onChange={(e) => {
                          setPageSize(Number(e.target.value));
                          setPage(1);
                        }}
                        className="ant-control !h-8 px-2 text-[12px]"
                      >
                        {[10, 25, 50, 100].map((size) => (
                          <option key={size} value={size}>
                            {size}
                          </option>
                        ))}
                      </select>
                    </label>

                    <button
                      type="button"
                      disabled={bookingsRes.page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="ant-control !h-8 whitespace-nowrap px-3 text-[12px] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Previous
                    </button>
                    <span className="min-w-[82px] text-center font-medium text-black/[0.88] tabular-nums">
                      Page {bookingsRes.page} of {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={bookingsRes.page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="ant-control !h-8 whitespace-nowrap px-3 text-[12px] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
            </>
          )}
        </main>
      </div>

      {perms.importData && (
        <ImportModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={handleImported}
        />
      )}

      {(perms.createCustomColumns || perms.editColumnConfig) && (
        <CustomColumnModal
          open={customColOpen}
          editingColumn={perms.editColumnConfig ? editingCol : null}
          onClose={() => {
            setCustomColOpen(false);
            setEditingCol(null);
          }}
          onSave={handleSaveColumn}
        />
      )}

      {perms.deleteCustomColumns && (
        <ConfirmDialog
          open={Boolean(pendingDeleteCol)}
          title="Delete this custom column?"
          description={
            pendingDeleteCol
              ? `Remove "${pendingDeleteCol.name}" and its stored values from this browser.`
              : ''
          }
          confirmLabel="Delete column"
          onConfirm={handleConfirmDeleteColumn}
          onCancel={() => setPendingDeleteCol(null)}
        />
      )}

      {perms.clearData && (
        <ConfirmDialog
          open={confirmClearOpen}
          title="Clear all stored audit data?"
          description="This deletes all uploaded bookings, custom columns, audit remarks, and history from this browser. Export a CSV copy first if you want a backup."
          confirmLabel="Clear all data"
          onConfirm={handleConfirmClearAll}
          onCancel={() => setConfirmClearOpen(false)}
        />
      )}

      {perms.viewRecordDetails && (
        <RecordDetailDrawer
          row={selectedRow}
          view={auditView}
          customCols={cols}
          canOverrideClassification={perms.overrideClassification}
          canUpdateAuditStatus={perms.updateAuditStatus}
          canEditAuditRemarks={perms.editAuditRemarks}
          canEditCustomColumnValues={perms.editCustomColumnValues}
          onClose={() => setSelectedBookingId(null)}
          onUpdateAudit={handleUpdateAudit}
          onClassificationUpdated={() => setRefreshTick((t) => t + 1)}
        />
      )}
    </div>
  );
}
