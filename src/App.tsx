import { Download } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type AuditPatch, AuditTable } from './components/AuditTable';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CustomColumnModal } from './components/CustomColumnModal';
import { DataSourcesView } from './components/DataSourcesView';
import { DateRangePicker } from './components/DateRangePicker';
import { DistributionChart } from './components/DistributionChart';
import { LoginView } from './components/LoginView';
import { RecordDetailDrawer } from './components/RecordDetailDrawer';
import { UserManagementView } from './components/UserManagementView';
import { formatINR, VIEWS } from './data/auditData';
import { api, setAuthToken, setUnauthorizedHandler, toQueryView } from './lib/api';
import type {
  AuditFilters,
  AuditView,
  AuthUser,
  BookingRecord,
  BookingsResponse,
  CustomColumn,
  CustomColumnScope,
  CustomColumnType,
  PageView,
  SummaryResponse,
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

const EMPTY_FILTER_OPTIONS = {
  cities: [] as string[],
  services: [] as string[],
  bookingTypes: [] as string[],
  mediums: [] as string[],
  bookingStatuses: [] as string[],
  cancellationSources: [] as string[],
  statuses: [] as string[],
};

const EMPTY_SUMMARY: SummaryResponse = {
  navCounts: { Dashboard: 0, Partner: 0, Customer: 0, Hoora: 0, Unmapped: 0 },
  kpis: {
    totalBookings: 0,
    cancelledBookings: 0,
    cancelledValue: 0,
    auditCompleted: 0,
    pendingAudit: 0,
    cancellationShare: null,
    partnerCount: 0,
    customerCount: 0,
    hooraCount: 0,
    unmappedCount: 0,
  },
  reconciliation: {
    totalUniqueCancelled: 0,
    partnerCount: 0,
    customerCount: 0,
    hooraCount: 0,
    unmappedCount: 0,
    sumOfCategories: 0,
    reconciled: true,
    overlapCount: 0,
  },
  charts: {
    byDate: [],
    byCity: [],
    byService: [],
  },
  cacheHit: false,
};

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [pageView, setPageView] = useState<PageView>('Dashboard');
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [refreshTick, setRefreshTick] = useState(0);

  const [bookingsRes, setBookingsRes] = useState<BookingsResponse | null>(null);
  const [summary, setSummary] = useState<SummaryResponse>(EMPTY_SUMMARY);
  const [cols, setCols] = useState<CustomColumn[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [savingIds, setSavingIds] = useState<Record<string, boolean>>({});
  const [exportingCsv, setExportingCsv] = useState(false);
  const [apiError, setApiError] = useState('');

  const [customColOpen, setCustomColOpen] = useState(false);
  const [editingCol, setEditingCol] = useState<CustomColumn | null>(null);
  const [pendingDeleteCol, setPendingDeleteCol] = useState<CustomColumn | null>(null);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const isAdmin = user?.role === 'admin';
  const queryView = toQueryView(pageView);
  const isAuditPage = pageView !== 'DataSources' && pageView !== 'UserManagement';

  const handleSignOutLocal = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    setPageView('Dashboard');
    setBookingsRes(null);
    setSummary(EMPTY_SUMMARY);
    setCols([]);
    setSelectedBookingId(null);
    setFilters(EMPTY_FILTERS);
    setSearchInput('');
    setPage(1);
    setApiError('');
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(handleSignOutLocal);
    return () => setUnauthorizedHandler(null);
  }, [handleSignOutLocal]);

  // Restore active session via HttpOnly cookie on page reload
  useEffect(() => {
    let active = true;
    api
      .me()
      .then((res) => {
        if (active) setUser(res.user);
      })
      .catch(() => {
        // Not signed in yet
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Debounce server-side search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) => (prev.q === searchInput ? prev : { ...prev, q: searchInput }));
      setPage(1);
    }, 280);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Load custom columns whenever signed in
  useEffect(() => {
    if (!user) return;
    let active = true;
    api
      .getColumns()
      .then((res) => {
        if (active) setCols(res.columns);
      })
      .catch((err: unknown) => {
        if (active) setApiError(err instanceof Error ? err.message : 'Failed to load custom columns.');
      });
    return () => {
      active = false;
    };
  }, [user, refreshTick]);

  // Load bookings & summary from backend database
  useEffect(() => {
    if (!user || !isAuditPage) return;
    const reqId = ++reqIdRef.current;
    setLoadingData(true);
    setApiError('');

    Promise.all([
      api.getBookings(queryView, filters, page, pageSize),
      api.getSummary(queryView, filters),
    ])
      .then(([bRes, sRes]) => {
        if (reqId !== reqIdRef.current) return;
        setBookingsRes(bRes);
        setSummary(sRes);
        if (bRes.page !== page) {
          setPage(bRes.page);
        }
      })
      .catch((err: unknown) => {
        if (reqId !== reqIdRef.current) return;
        setApiError(err instanceof Error ? err.message : 'Failed to load booking records.');
      })
      .finally(() => {
        if (reqId === reqIdRef.current) setLoadingData(false);
      });
  }, [user, isAuditPage, queryView, filters, page, pageSize, refreshTick]);

  const handleAuthenticated = (nextUser: AuthUser, token: string) => {
    setAuthToken(token);
    setUser(nextUser);
    setPageView('Dashboard');
    setPage(1);
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Clear local session state even if network call fails
    }
    handleSignOutLocal();
  };

  const updateFilter = (patch: Partial<AuditFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPage(1);
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const handleSwitchCategory = (target: 'Dashboard' | AuditView | 'Unmapped') => {
    if (target === 'Unmapped' && !isAdmin) return;
    setPageView(target);
    setPage(1);
    setSelectedBookingId(null);
  };

  const handleUpdateAudit = async (bookingId: string, patch: AuditPatch): Promise<boolean> => {
    setApiError('');
    setSavingIds((prev) => ({ ...prev, [bookingId]: true }));
    try {
      const updated = await api.updateAudit(bookingId, patch);
      setBookingsRes((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) =>
                item.bookingId === bookingId
                  ? {
                      ...item,
                      auditStatus: updated.auditStatus,
                      remarks: updated.remarks,
                      auditRemarks: updated.auditRemarks,
                      statusRemarks: updated.statusRemarks,
                      generalRemarks: updated.generalRemarks,
                      customValues: updated.customValues,
                      auditUpdatedBy: updated.updatedBy,
                      auditUpdatedByName: updated.updatedByName,
                      auditUpdatedAt: updated.updatedAt,
                      auditUpdatedAtIst: updated.updatedAtIst,
                      auditVersion: updated.auditVersion,
                    }
                  : item,
              ),
            }
          : prev,
      );
      if (patch.auditStatus !== undefined) {
        const sRes = await api.getSummary(queryView, filters);
        setSummary(sRes);
      }
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save audit update.';
      setApiError(msg);
      if (msg.includes('modified by another user')) {
        setRefreshTick((t) => t + 1);
      }
      return false;
    } finally {
      setSavingIds((prev) => {
        const copy = { ...prev };
        delete copy[bookingId];
        return copy;
      });
    }
  };

  const handleSaveColumn = async (payload: {
    key?: string;
    name: string;
    columnType: CustomColumnType;
    opts: string[];
    scope: CustomColumnScope;
  }) => {
    setApiError('');
    if (payload.key) {
      if (!isAdmin) return;
      const res = await api.updateColumn(payload.key, {
        name: payload.name,
        columnType: payload.columnType,
        opts: payload.opts,
        scope: payload.scope,
      });
      setCols((prev) => prev.map((c) => (c.key === res.column.key ? res.column : c)));
    } else {
      const res = await api.createColumn({
        name: payload.name,
        columnType: payload.columnType,
        opts: payload.opts,
        scope: payload.scope,
      });
      setCols((prev) => [...prev, res.column]);
    }
  };

  const handleConfirmDeleteColumn = async () => {
    if (!pendingDeleteCol || !isAdmin) return;
    const colToDelete = pendingDeleteCol;
    setPendingDeleteCol(null);
    setApiError('');
    try {
      await api.deleteColumn(colToDelete.key);
      setCols((prev) => prev.filter((c) => c.key !== colToDelete.key));
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Failed to delete custom column.');
    }
  };

  const handleExportCsv = async () => {
    if (!isAdmin || exportingCsv) return;
    setExportingCsv(true);
    setApiError('');
    try {
      await api.exportCsv(queryView, filters);
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Failed to export CSV.');
    } finally {
      setExportingCsv(false);
    }
  };

  const rows = bookingsRes?.items ?? [];
  const total = bookingsRes?.total ?? 0;
  const totalPages = Math.max(1, bookingsRes?.totalPages ?? 1);
  const filterOptions = bookingsRes?.filterOptions ?? EMPTY_FILTER_OPTIONS;

  const selectedRow = useMemo<BookingRecord | null>(
    () => (selectedBookingId ? rows.find((r) => r.bookingId === selectedBookingId) ?? null : null),
    [selectedBookingId, rows],
  );

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f5f5f5]">
        <div className="text-[13px] text-black/[0.45]">Loading Hoora audit workspace…</div>
      </div>
    );
  }

  if (!user) {
    return <LoginView onAuthenticated={handleAuthenticated} />;
  }

  const primaryCards: Array<{
    key: AuditView;
    label: string;
    subtitle: string;
    count: number;
  }> = [
    {
      key: 'Partner',
      label: 'Partner',
      subtitle: 'Partner App cancellations',
      count: summary.kpis.partnerCount,
    },
    {
      key: 'Customer',
      label: 'Customer',
      subtitle: 'Customer App & Website cancellations',
      count: summary.kpis.customerCount,
    },
    {
      key: 'Hoora',
      label: 'Hoora',
      subtitle: 'Admin Panel & Auto Cancel Cron',
      count: summary.kpis.hooraCount,
    },
  ];

  const startIndex = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIndex = Math.min(total, page * pageSize);

  const pageTitle =
    pageView === 'DataSources'
      ? 'Metabase data sources'
      : pageView === 'UserManagement'
        ? 'User management'
        : pageView === 'Unmapped'
          ? 'Unmapped cancellation verification'
          : pageView === 'Dashboard'
            ? 'Booking cancellation audit'
            : `${pageView} cancellations`;

  const breadcrumbTail =
    pageView === 'DataSources'
      ? 'Data Sources'
      : pageView === 'UserManagement'
        ? 'User Management'
        : 'Bookings';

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
            <button
              type="button"
              onClick={() => handleSwitchCategory('Dashboard')}
              className={`flex h-[40px] items-center justify-between gap-2 whitespace-nowrap rounded-[8px] border-0 px-3 text-left text-[14px] transition-colors min-[901px]:w-full ${
                pageView === 'Dashboard'
                  ? 'bg-[#1677ff] font-medium text-white'
                  : 'bg-transparent text-white/[0.65] hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <span>Dashboard</span>
              <span
                className={`text-[12px] tabular-nums ${
                  pageView === 'Dashboard' ? 'text-white' : 'text-white/[0.45]'
                }`}
              >
                {summary.navCounts.Dashboard}
              </span>
            </button>

            {VIEWS.map((group) => {
              const active = group === pageView;
              return (
                <button
                  key={group}
                  type="button"
                  onClick={() => handleSwitchCategory(group)}
                  className={`flex h-[40px] items-center justify-between gap-2 whitespace-nowrap rounded-[8px] border-0 px-3 text-left text-[14px] transition-colors min-[901px]:w-full ${
                    active
                      ? 'bg-[#1677ff] font-medium text-white'
                      : 'bg-transparent text-white/[0.65] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <span>{group}</span>
                  <span className={`text-[12px] tabular-nums ${active ? 'text-white' : 'text-white/[0.45]'}`}>
                    {summary.navCounts[group]}
                  </span>
                </button>
              );
            })}
          </nav>

          {isAdmin && (
            <div className="mt-5">
              <small className="mb-2 block px-3 text-[11px] font-medium tracking-wider text-white/[0.45]">
                ADMIN
              </small>
              <div className="flex flex-wrap gap-1 min-[901px]:flex-col">
                <button
                  type="button"
                  onClick={() => {
                    setPageView('DataSources');
                    setSelectedBookingId(null);
                  }}
                  className={`flex h-[40px] items-center justify-between gap-2 whitespace-nowrap rounded-[8px] border-0 px-3 text-left text-[14px] transition-colors min-[901px]:w-full ${
                    pageView === 'DataSources'
                      ? 'bg-[#1677ff] font-medium text-white'
                      : 'bg-transparent text-white/[0.65] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <span>Data Sources</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPageView('UserManagement');
                    setSelectedBookingId(null);
                  }}
                  className={`flex h-[40px] items-center justify-between gap-2 whitespace-nowrap rounded-[8px] border-0 px-3 text-left text-[14px] transition-colors min-[901px]:w-full ${
                    pageView === 'UserManagement'
                      ? 'bg-[#1677ff] font-medium text-white'
                      : 'bg-transparent text-white/[0.65] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <span>User Management</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-white/[0.1] px-4 py-3.5">
          <div className="truncate text-[13px] font-medium text-white">{user.name || user.email}</div>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-white/[0.5]">
            <span className="truncate">{isAdmin ? 'Admin' : 'Audit User'}</span>
            <button
              type="button"
              onClick={handleLogout}
              className="shrink-0 whitespace-nowrap text-[12px] font-medium text-white/[0.75] hover:text-white"
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>

      <div className="min-[901px]:ml-[220px]">
        <header className="border-b border-[#f0f0f0] bg-white px-5 py-4 min-[901px]:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="m-0 text-[12px] text-black/[0.45]">
                Operations <span className="mx-1">/</span> {breadcrumbTail}
              </p>
              <h1 className="m-0 mt-1 text-[20px] font-semibold leading-snug text-black/[0.88]">
                {pageTitle}
              </h1>
            </div>
            {isAdmin && isAuditPage && (
              <button
                type="button"
                disabled={exportingCsv}
                onClick={() => void handleExportCsv()}
                className="ant-control inline-flex h-9 items-center gap-2 whitespace-nowrap px-4 text-[13px] font-medium disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {exportingCsv ? 'Exporting…' : 'Export CSV'}
              </button>
            )}
          </div>
        </header>

        <main className="space-y-4 p-4 min-[901px]:p-6">
          {pageView === 'DataSources' && isAdmin ? (
            <DataSourcesView onDataChanged={() => setRefreshTick((t) => t + 1)} />
          ) : pageView === 'UserManagement' && isAdmin ? (
            <UserManagementView />
          ) : (
            <>
              {apiError && (
                <div
                  role="alert"
                  className="rounded-[8px] border border-[#ffccc7] bg-[#fff2f0] px-4 py-3 text-[13px] text-[#cf1322]"
                >
                  {apiError}
                </div>
              )}

              <section className="ant-card p-5">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
                    <span>Date (Created At IST)</span>
                    <DateRangePicker
                      from={filters.from}
                      to={filters.to}
                      onApply={(from, to) => updateFilter({ from, to })}
                      onClear={() => updateFilter({ from: '', to: '' })}
                    />
                  </div>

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
                      className="ant-control max-w-[210px] min-w-[155px] px-3 text-[13px] font-normal"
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
                    Booking status
                    <select
                      value={filters.bookingStatus}
                      onChange={(e) => updateFilter({ bookingStatus: e.target.value })}
                      className="ant-control min-w-[135px] px-3 text-[13px] font-normal"
                    >
                      <option value="">Cancelled</option>
                      {filterOptions.bookingStatuses.map((s) => (
                        <option key={s} value={s}>
                          {s}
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

                  <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
                    Cancellation source
                    <select
                      value={filters.cancellationSource}
                      onChange={(e) => updateFilter({ cancellationSource: e.target.value })}
                      className="ant-control min-w-[150px] px-3 text-[13px] font-normal"
                    >
                      <option value="">All</option>
                      {filterOptions.cancellationSources.map((src) => (
                        <option key={src} value={src}>
                          {src}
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
                      className="ant-control min-w-[115px] px-3 text-[13px] font-normal"
                    >
                      <option value="">All</option>
                      {filterOptions.mediums.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
                    <span>Cancelled At (IST)</span>
                    <DateRangePicker
                      from={filters.cancelledFrom}
                      to={filters.cancelledTo}
                      onApply={(cancelledFrom, cancelledTo) =>
                        updateFilter({ cancelledFrom, cancelledTo })
                      }
                      onClear={() => updateFilter({ cancelledFrom: '', cancelledTo: '' })}
                    />
                  </div>

                  <label className="grid min-w-[190px] flex-1 gap-1.5 text-[12px] font-medium text-black/[0.65]">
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

              {/* Three Primary Category KPI Cards */}
              <div className="grid grid-cols-1 gap-4 min-[551px]:grid-cols-3">
                {primaryCards.map((card) => {
                  const active = pageView === card.key;
                  return (
                    <button
                      key={card.key}
                      type="button"
                      onClick={() => handleSwitchCategory(card.key)}
                      className={`ant-card cursor-pointer px-6 py-5 text-left transition-all ${
                        active
                          ? '!border-[#1677ff] ring-1 ring-[#1677ff]'
                          : 'hover:border-[#91caff]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-semibold text-black/[0.88]">{card.label}</span>
                        <span className="text-[11px] text-[#1677ff]">
                          {active ? 'Viewing records' : 'View records →'}
                        </span>
                      </div>
                      <div className="mt-1.5 text-[30px] font-semibold leading-tight text-black/[0.88] tabular-nums">
                        {card.count}
                      </div>
                      <div className="mt-1 text-[12px] text-black/[0.45]">{card.subtitle}</div>
                    </button>
                  );
                })}
              </div>

              {/* Operational Summary & Reconciliation Strip */}
              <div className="ant-card flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 text-[13px]">
                <div className="flex flex-wrap items-center gap-6">
                  <div>
                    <span className="text-black/[0.45]">Total unique cancelled: </span>
                    <strong className="font-semibold text-black/[0.88] tabular-nums">
                      {summary.reconciliation.totalUniqueCancelled}
                    </strong>
                  </div>
                  <div>
                    <span className="text-black/[0.45]">Cancelled value ({queryView}): </span>
                    <strong className="font-semibold text-black/[0.88] tabular-nums">
                      {formatINR(summary.kpis.cancelledValue)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-black/[0.45]">Audit completed: </span>
                    <strong className="font-semibold text-black/[0.88] tabular-nums">
                      {summary.kpis.auditCompleted}
                    </strong>
                  </div>
                  <div>
                    <span className="text-black/[0.45]">Pending audit: </span>
                    <strong className="font-semibold text-black/[0.88] tabular-nums">
                      {summary.kpis.pendingAudit}
                    </strong>
                  </div>
                </div>

                {isAdmin && summary.kpis.unmappedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => handleSwitchCategory('Unmapped')}
                    className={`rounded-[6px] border px-3 py-1 text-[12px] font-medium transition-colors ${
                      pageView === 'Unmapped'
                        ? 'border-[#cf1322] bg-[#fff2f0] text-[#cf1322]'
                        : 'border-[#ffccc7] bg-[#fff2f0] text-[#cf1322] hover:border-[#ff4d4f]'
                    }`}
                  >
                    Unmapped verification needed: {summary.kpis.unmappedCount}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 min-[551px]:grid-cols-2 min-[901px]:grid-cols-3">
                <DistributionChart
                  title="Top 5 cancellations by date"
                  items={summary.charts.byDate}
                  activeValue={filters.from && filters.from === filters.to ? filters.from : ''}
                  onSelect={(date) => updateFilter({ from: date, to: date })}
                />
                <DistributionChart
                  title="Top 5 cancellations by city"
                  items={summary.charts.byCity}
                  activeValue={filters.city}
                  onSelect={(city) => updateFilter({ city })}
                />
                <DistributionChart
                  title="Top 5 cancellations by service"
                  items={summary.charts.byService}
                  activeValue={filters.service}
                  onSelect={(service) => updateFilter({ service })}
                />
              </div>

              <section className="ant-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f0f0] px-5 py-3.5">
                  <div>
                    <h3 className="m-0 text-[15px] font-semibold text-black/[0.88]">
                      Booking audit records
                    </h3>
                    <small className="text-[12px] text-black/[0.45] tabular-nums">
                      {total} unique matching records · sorted by Created At (newest first)
                    </small>
                  </div>
                  <div className="flex items-center gap-2">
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
                  </div>
                </div>

                <AuditTable
                  rows={rows}
                  view={queryView}
                  customCols={cols}
                  isAdmin={isAdmin}
                  loading={loadingData}
                  savingIds={savingIds}
                  onUpdateAudit={handleUpdateAudit}
                  onRequestEditColumn={(col) => {
                    setEditingCol(col);
                    setCustomColOpen(true);
                  }}
                  onRequestDeleteColumn={setPendingDeleteCol}
                  onSelectRow={(row) => setSelectedBookingId(row.bookingId)}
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
                      disabled={page <= 1 || loadingData}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="ant-control !h-8 whitespace-nowrap px-3 text-[12px] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Previous
                    </button>
                    <span className="min-w-[82px] text-center font-medium text-black/[0.88] tabular-nums">
                      Page {page} of {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={page >= totalPages || loadingData}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="ant-control !h-8 whitespace-nowrap px-3 text-[12px] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}
        </main>
      </div>

      <CustomColumnModal
        open={customColOpen}
        editingColumn={editingCol}
        onClose={() => {
          setCustomColOpen(false);
          setEditingCol(null);
        }}
        onSave={handleSaveColumn}
      />

      {isAdmin && (
        <ConfirmDialog
          open={Boolean(pendingDeleteCol)}
          title="Delete this custom column?"
          description={
            pendingDeleteCol
              ? `Remove "${pendingDeleteCol.name}" and its stored values from the database.`
              : ''
          }
          confirmLabel="Delete column"
          onConfirm={handleConfirmDeleteColumn}
          onCancel={() => setPendingDeleteCol(null)}
        />
      )}

      <RecordDetailDrawer
        row={selectedRow}
        view={queryView}
        customCols={cols}
        isAdmin={isAdmin}
        onClose={() => setSelectedBookingId(null)}
        onUpdateAudit={handleUpdateAudit}
        onClassificationUpdated={() => setRefreshTick((t) => t + 1)}
      />
    </div>
  );
}
