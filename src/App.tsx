import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type AuditPatch, AuditTable } from './components/AuditTable';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CustomColumnModal } from './components/CustomColumnModal';
import { DataSourcesView } from './components/DataSourcesView';
import { DateRangePicker } from './components/DateRangePicker';
import { DistributionChart } from './components/DistributionChart';
import { LoginView } from './components/LoginView';
import { RecordDetailDrawer } from './components/RecordDetailDrawer';
import { formatINR, VIEWS } from './data/auditData';
import { api, setAuthToken, setUnauthorizedHandler } from './lib/api';
import type {
  AuditFilters,
  AuditView,
  AuthUser,
  BookingRecord,
  BookingsResponse,
  CustomColumn,
  PageView,
  SummaryResponse,
} from './types/audit';

const EMPTY_FILTERS: AuditFilters = {
  city: '',
  bookingType: '',
  medium: '',
  status: '',
  from: '',
  to: '',
  q: '',
};

const EMPTY_FILTER_OPTIONS = {
  cities: [] as string[],
  bookingTypes: [] as string[],
  mediums: [] as string[],
  statuses: [] as string[],
};

const EMPTY_SUMMARY: SummaryResponse = {
  navCounts: { Partner: 0, Customer: 0, Hoora: 0 },
  kpis: {
    totalBookings: 0,
    cancelledBookings: 0,
    cancelledValue: 0,
    auditCompleted: 0,
    pendingAudit: 0,
    cancellationShare: null,
    partnerNotes: 0,
    customerNotes: 0,
    hooraNotes: 0,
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
  const [pageView, setPageView] = useState<PageView>('Partner');
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [refreshTick, setRefreshTick] = useState(0);

  const [bookingsRes, setBookingsRes] = useState<BookingsResponse | null>(null);
  const [summary, setSummary] = useState<SummaryResponse>(EMPTY_SUMMARY);
  const [cols, setCols] = useState<CustomColumn[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [apiError, setApiError] = useState('');

  const [customColOpen, setCustomColOpen] = useState(false);
  const [pendingDeleteCol, setPendingDeleteCol] = useState<CustomColumn | null>(null);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const isAdmin = user?.role === 'admin';
  const activeAuditView: AuditView = pageView === 'DataSources' ? 'Partner' : pageView;

  const handleSignOutLocal = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    setPageView('Partner');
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
    if (!user || pageView === 'DataSources') return;
    const reqId = ++reqIdRef.current;
    setLoadingData(true);
    setApiError('');

    Promise.all([
      api.getBookings(activeAuditView, filters, page, pageSize),
      api.getSummary(activeAuditView, filters),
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
  }, [user, pageView, activeAuditView, filters, page, pageSize, refreshTick]);

  const handleAuthenticated = (nextUser: AuthUser, token: string) => {
    setAuthToken(token);
    setUser(nextUser);
    setPageView('Partner');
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

  const handleUpdateAudit = async (bookingId: string, patch: AuditPatch) => {
    if (!isAdmin) return;
    setApiError('');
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
                      customValues: updated.customValues,
                      auditUpdatedBy: updated.updatedBy,
                      auditUpdatedAt: updated.updatedAt,
                    }
                  : item,
              ),
            }
          : prev,
      );
      // Refresh summary KPIs after audit status changes
      if (patch.auditStatus !== undefined) {
        const sRes = await api.getSummary(activeAuditView, filters);
        setSummary(sRes);
      }
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Failed to save audit update.');
    }
  };

  const handleAddColumn = async (name: string, opts: string[]) => {
    if (!isAdmin) return;
    setApiError('');
    try {
      const res = await api.createColumn(name, opts);
      setCols((prev) => [...prev, res.column]);
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : 'Failed to add custom column.');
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

  const rows = bookingsRes?.items ?? [];
  const total = bookingsRes?.total ?? 0;
  const totalPages = Math.max(1, bookingsRes?.totalPages ?? 1);
  const filterOptions = bookingsRes?.filterOptions ?? EMPTY_FILTER_OPTIONS;

  const selectedRow = useMemo<BookingRecord | null>(
    () => (selectedBookingId ? rows.find((r) => r.bookingId === selectedBookingId) ?? null : null),
    [selectedBookingId, rows],
  );

  if (!user) {
    return <LoginView onAuthenticated={handleAuthenticated} />;
  }

  const kpis: Array<[string, string | number]> = [
    ['Bookings in dataset', summary.kpis.totalBookings],
    ['Cancelled bookings', summary.kpis.cancelledBookings],
    ['Cancelled service value', formatINR(summary.kpis.cancelledValue)],
    ['Audit completed', summary.kpis.auditCompleted],
    ['Pending audit', summary.kpis.pendingAudit],
    [
      'Cancellation share (loaded data)',
      summary.kpis.cancellationShare !== null ? `${summary.kpis.cancellationShare.toFixed(1)}%` : '—',
    ],
    ['Partner cancellation notes', summary.kpis.partnerNotes],
    ['Customer cancellation notes', summary.kpis.customerNotes],
    ['Hoora cancellation notes', summary.kpis.hooraNotes],
  ];

  const startIndex = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIndex = Math.min(total, page * pageSize);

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
            {VIEWS.map((group) => {
              const active = group === pageView;
              return (
                <button
                  key={group}
                  type="button"
                  onClick={() => {
                    setPageView(group);
                    setPage(1);
                    setSelectedBookingId(null);
                  }}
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
            </div>
          )}
        </div>

        <div className="border-t border-white/[0.1] px-4 py-3.5">
          <div className="truncate text-[13px] font-medium text-white">{user.name || user.email}</div>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-white/[0.5]">
            <span className="truncate">{isAdmin ? 'Admin' : 'Read-only user'}</span>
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
                Operations <span className="mx-1">/</span>{' '}
                {pageView === 'DataSources' ? 'Data Sources' : 'Bookings'}
              </p>
              <h1 className="m-0 mt-1 text-[20px] font-semibold leading-snug text-black/[0.88]">
                {pageView === 'DataSources' ? 'Metabase data sources' : 'Booking cancellation audit'}
              </h1>
            </div>
          </div>
        </header>

        <main className="space-y-4 p-4 min-[901px]:p-6">
          {pageView === 'DataSources' && isAdmin ? (
            <DataSourcesView onDataChanged={() => setRefreshTick((t) => t + 1)} />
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
                  <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
                    City
                    <select
                      value={filters.city}
                      onChange={(e) => updateFilter({ city: e.target.value })}
                      className="ant-control min-w-[140px] px-3 text-[13px] font-normal"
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
                    Booking type
                    <select
                      value={filters.bookingType}
                      onChange={(e) => updateFilter({ bookingType: e.target.value })}
                      className="ant-control min-w-[155px] px-3 text-[13px] font-normal"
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
                      className="ant-control min-w-[125px] px-3 text-[13px] font-normal"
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
                      className="ant-control min-w-[140px] px-3 text-[13px] font-normal"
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

                  <label className="grid min-w-[190px] flex-1 gap-1.5 text-[12px] font-medium text-black/[0.65]">
                    Search
                    <input
                      type="search"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="Booking ID, customer, service, note…"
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

              <div className="grid grid-cols-1 gap-4 min-[551px]:grid-cols-2 min-[901px]:grid-cols-3">
                {kpis.map(([label, value]) => (
                  <div key={label} className="ant-card px-6 py-5">
                    <div className="text-[13px] text-black/[0.45]">{label}</div>
                    <div className="mt-1.5 text-[28px] font-semibold leading-tight text-black/[0.88] tabular-nums">
                      {value}
                    </div>
                  </div>
                ))}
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
                  activeValue={filters.q}
                  onSelect={(q) => {
                    setSearchInput(q);
                    updateFilter({ q });
                  }}
                />
              </div>

              <section className="ant-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f0f0] px-5 py-3.5">
                  <div>
                    <h3 className="m-0 text-[15px] font-semibold text-black/[0.88]">
                      Booking audit records
                    </h3>
                    <small className="text-[12px] text-black/[0.45] tabular-nums">
                      {total} matching records
                    </small>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setCustomColOpen(true)}
                      className="whitespace-nowrap rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-4 py-1.5 text-[13px] font-medium text-white shadow-[0_2px_0_rgba(5,145,255,0.1)] transition-colors hover:border-[#4096ff] hover:bg-[#4096ff]"
                    >
                      + Custom column
                    </button>
                  )}
                </div>

                <AuditTable
                  rows={rows}
                  view={activeAuditView}
                  customCols={cols}
                  readOnly={!isAdmin}
                  loading={loadingData}
                  onUpdateAudit={handleUpdateAudit}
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

      {isAdmin && (
        <>
          <CustomColumnModal
            open={customColOpen}
            onClose={() => setCustomColOpen(false)}
            onAdd={handleAddColumn}
          />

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
        </>
      )}

      <RecordDetailDrawer
        row={selectedRow}
        view={activeAuditView}
        customCols={cols}
        readOnly={!isAdmin}
        onClose={() => setSelectedBookingId(null)}
        onUpdateAudit={handleUpdateAudit}
      />
    </div>
  );
}
