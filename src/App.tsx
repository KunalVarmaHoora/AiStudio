import { Download, Trash2, Upload } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { type AuditPatch, AuditTable } from './components/AuditTable';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CustomColumnModal } from './components/CustomColumnModal';
import { DateRangePicker } from './components/DateRangePicker';
import { DistributionChart } from './components/DistributionChart';
import { ImportModal } from './components/ImportModal';
import { RecordDetailDrawer } from './components/RecordDetailDrawer';
import { formatINR, VIEWS } from './data/auditData';
import {
  clearAllLocalData,
  deleteCustomColumn,
  exportCategoryCsv,
  type ImportResult,
  loadCustomColumns,
  queryBookingsAndSummary,
  saveCustomColumn,
  updateBookingAudit,
} from './lib/localStore';
import type {
  AuditFilters,
  BookingRecord,
  CustomColumn,
  CustomColumnScope,
  CustomColumnType,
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

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) => (prev.q === searchInput ? prev : { ...prev, q: searchInput }));
      setPage(1);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { bookings: bookingsRes, summary } = useMemo(
    () => queryBookingsAndSummary(pageView, filters, page, pageSize),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pageView, filters, page, pageSize, refreshTick],
  );

  const rows = bookingsRes.items;
  const total = bookingsRes.total;
  const totalPages = bookingsRes.totalPages;
  const filterOptions = bookingsRes.filterOptions;

  const selectedRow = useMemo<BookingRecord | null>(
    () => (selectedBookingId ? rows.find((r) => r.bookingId === selectedBookingId) ?? null : null),
    [selectedBookingId, rows],
  );

  const updateFilter = (patch: Partial<AuditFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPage(1);
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const handleImported = (res: ImportResult) => {
    setError('');
    setNotice(
      `Imported ${res.inserted} new and updated ${res.updated} existing records` +
        (res.duplicatesInBatch > 0 ? ` (${res.duplicatesInBatch} duplicates skipped)` : '') +
        (res.skipped > 0 ? ` · ${res.skipped} rows missing Booking ID skipped` : '') +
        '.',
    );
    setRefreshTick((t) => t + 1);
  };

  const handleUpdateAudit = useCallback(async (bookingId: string, patch: AuditPatch): Promise<boolean> => {
    setError('');
    try {
      const updated = updateBookingAudit(bookingId, patch);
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
  }, []);

  const handleSaveColumn = async (payload: {
    key?: string;
    name: string;
    columnType: CustomColumnType;
    opts: string[];
    scope: CustomColumnScope;
  }) => {
    saveCustomColumn(payload);
    setCols(loadCustomColumns());
    setRefreshTick((t) => t + 1);
  };

  const handleConfirmDeleteColumn = () => {
    if (!pendingDeleteCol) return;
    deleteCustomColumn(pendingDeleteCol.key);
    setCols(loadCustomColumns());
    setPendingDeleteCol(null);
    setRefreshTick((t) => t + 1);
  };

  const handleExportCsv = () => {
    exportCategoryCsv(pageView, filters, cols);
  };

  const handleConfirmClearAll = () => {
    clearAllLocalData();
    setCols([]);
    setSelectedBookingId(null);
    setConfirmClearOpen(false);
    setNotice('Cleared all locally stored bookings, custom columns, and audit history.');
    setRefreshTick((t) => t + 1);
  };

  const navItems: Array<{ id: PageView; label: string; count: number }> = [
    { id: 'Dashboard', label: 'Dashboard', count: summary.navCounts.Dashboard },
    ...VIEWS.map((v) => ({ id: v as PageView, label: v, count: summary.navCounts[v] })),
    { id: 'Unmapped', label: 'Unmapped', count: summary.navCounts.Unmapped },
  ];

  const kpis: Array<[string, string | number]> = [
    ['Bookings in view', summary.kpis.totalBookings],
    ['Cancelled bookings', summary.kpis.cancelledBookings],
    ['Cancelled service value', formatINR(summary.kpis.cancelledValue)],
    ['Audit completed', summary.kpis.auditCompleted],
    ['Pending audit', summary.kpis.pendingAudit],
    ['Partner cancellations', summary.kpis.partnerCount],
    ['Customer cancellations', summary.kpis.customerCount],
    ['Hoora cancellations', summary.kpis.hooraCount],
    ['Unmapped cancellations', summary.kpis.unmappedCount],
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
              const active = item.id === pageView;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setPageView(item.id);
                    setPage(1);
                    setSelectedBookingId(null);
                  }}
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
        </div>
      </aside>

      <div className="min-[901px]:ml-[220px]">
        <header className="border-b border-[#f0f0f0] bg-white px-5 py-4 min-[901px]:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="m-0 text-[12px] text-black/[0.45]">
                Operations <span className="mx-1">/</span> {pageView}
              </p>
              <h1 className="m-0 mt-1 text-[20px] font-semibold leading-snug text-black/[0.88]">
                Booking cancellation audit
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-4 text-[13px] font-medium text-white transition-colors hover:border-[#4096ff] hover:bg-[#4096ff]"
              >
                <Upload className="h-4 w-4" />
                Upload CSV / JSON
              </button>
              <button
                type="button"
                disabled={total === 0}
                onClick={handleExportCsv}
                className="ant-control inline-flex h-9 items-center gap-1.5 whitespace-nowrap px-4 text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                Export CSV
              </button>
              {summary.navCounts.Dashboard > 0 && (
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
                  {total} matching records
                  {summary.reconciliation.reconciled
                    ? ' · Category totals reconciled'
                    : ` · ${summary.reconciliation.overlapCount} overlap`}
                </small>
              </div>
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

            {summary.navCounts.Dashboard === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <Upload className="h-8 w-8 text-[#1677ff]" />
                <p className="mt-3 text-[15px] font-semibold text-black/[0.88]">
                  No booking data loaded yet
                </p>
                <p className="mt-1 max-w-md text-[13px] text-black/[0.45]">
                  Upload a Metabase CSV or JSON export to view KPIs, charts, and audit cancellation records directly in your browser.
                </p>
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="mt-4 h-9 rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-5 text-[13px] font-medium text-white hover:border-[#4096ff] hover:bg-[#4096ff]"
                >
                  Upload CSV / JSON
                </button>
              </div>
            ) : (
              <>
                <AuditTable
                  rows={rows}
                  view={pageView}
                  customCols={cols}
                  isAdmin={true}
                  loading={false}
                  savingIds={{}}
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
        </main>
      </div>

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={handleImported}
      />

      <CustomColumnModal
        open={customColOpen}
        editingColumn={editingCol}
        onClose={() => {
          setCustomColOpen(false);
          setEditingCol(null);
        }}
        onSave={handleSaveColumn}
      />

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

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear all stored audit data?"
        description="This deletes all uploaded bookings, custom columns, audit remarks, and history from this browser. Export a CSV copy first if you want a backup."
        confirmLabel="Clear all data"
        onConfirm={handleConfirmClearAll}
        onCancel={() => setConfirmClearOpen(false)}
      />

      <RecordDetailDrawer
        row={selectedRow}
        view={pageView}
        customCols={cols}
        isAdmin={true}
        onClose={() => setSelectedBookingId(null)}
        onUpdateAudit={handleUpdateAudit}
        onClassificationUpdated={() => setRefreshTick((t) => t + 1)}
      />
    </div>
  );
}
