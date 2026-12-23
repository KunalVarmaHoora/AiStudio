import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuditTable } from './components/AuditTable';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CustomColumnModal } from './components/CustomColumnModal';
import { DateRangePicker } from './components/DateRangePicker';
import { DistributionChart } from './components/DistributionChart';
import { RecordDetailDrawer } from './components/RecordDetailDrawer';
import {
  formatINR,
  hasGroupNote,
  isCancelled,
  loadInitialState,
  parseAmount,
  saveState,
  VIEWS,
} from './data/auditData';
import { exportAuditCsv } from './lib/csv';
import type {
  AuditEntry,
  AuditFilters,
  AuditView,
  CustomColumn,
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

export default function App() {
  const initial = useMemo(() => loadInitialState(), []);
  const [rows] = useState<string[][]>(initial.rows);
  const [audit, setAudit] = useState<Record<string, AuditEntry>>(initial.audit);
  const [cols, setCols] = useState<CustomColumn[]>(initial.cols);
  const [view, setView] = useState<AuditView>('Partner');
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS);

  const [customColOpen, setCustomColOpen] = useState(false);
  const [pendingDeleteCol, setPendingDeleteCol] = useState<CustomColumn | null>(null);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);

  useEffect(() => {
    saveState({ rows, audit, cols, origin: initial.origin });
  }, [rows, audit, cols, initial.origin]);

  const getAuditEntry = useCallback(
    (row: string[]): AuditEntry => audit[row[0]] ?? {},
    [audit],
  );

  const filterOptions = useMemo(() => {
    const uniqueSorted = (values: string[]) => [...new Set(values.filter(Boolean))].sort();
    return {
      cities: uniqueSorted(rows.map((r) => r[8] ?? '')),
      bookingTypes: uniqueSorted(rows.map((r) => r[1] ?? '')),
      mediums: uniqueSorted(rows.map((r) => r[5] ?? '')),
      statuses: uniqueSorted(rows.map((r) => getAuditEntry(r).status || 'Not reviewed')),
    };
  }, [rows, getAuditEntry]);

  const filterRowsForView = useCallback(
    (targetView: AuditView) => {
      const needle = filters.q.trim().toLowerCase();
      return rows.filter((row) => {
        if (!hasGroupNote(row, targetView)) return false;
        if (filters.city && row[8] !== filters.city) return false;
        if (filters.bookingType && row[1] !== filters.bookingType) return false;
        if (filters.medium && row[5] !== filters.medium) return false;
        const rowStatus = getAuditEntry(row).status || 'Not reviewed';
        if (filters.status && rowStatus !== filters.status) return false;
        const createdDate = (row[2] ?? '').slice(0, 10);
        if (filters.from && createdDate < filters.from) return false;
        if (filters.to && createdDate > filters.to) return false;
        if (needle) {
          const searchable = row
            .filter((_, i) => (i < 13 || i >= 23) && i !== 28)
            .join(' ')
            .toLowerCase();
          if (!searchable.includes(needle)) return false;
        }
        return true;
      });
    },
    [rows, filters, getAuditEntry],
  );

  const visibleRows = useMemo(() => filterRowsForView(view), [filterRowsForView, view]);
  const cancelledRows = useMemo(() => visibleRows.filter(isCancelled), [visibleRows]);

  const noteCounts = useMemo(() => {
    const counts: Record<AuditView, number> = { Partner: 0, Customer: 0, Hoora: 0 };
    for (const group of VIEWS) {
      counts[group] = new Set(
        filterRowsForView(group)
          .filter((r) => isCancelled(r) && hasGroupNote(r, group))
          .map((r) => r[0]),
      ).size;
    }
    return counts;
  }, [filterRowsForView]);

  const navCounts = useMemo(() => {
    const counts: Record<AuditView, number> = { Partner: 0, Customer: 0, Hoora: 0 };
    for (const group of VIEWS) {
      counts[group] = rows.filter((r) => hasGroupNote(r, group)).length;
    }
    return counts;
  }, [rows]);

  const auditDoneCount = useMemo(
    () =>
      cancelledRows.filter((r) =>
        ['Correct', 'Incorrect'].includes(getAuditEntry(r).status ?? ''),
      ).length,
    [cancelledRows, getAuditEntry],
  );

  const cancelledValue = useMemo(
    () => cancelledRows.reduce((sum, r) => sum + parseAmount(r), 0),
    [cancelledRows],
  );

  const kpis: Array<[string, string | number]> = [
    ['Bookings in dataset', visibleRows.length],
    ['Cancelled bookings', cancelledRows.length],
    ['Cancelled service value', formatINR(cancelledValue)],
    ['Audit completed', auditDoneCount],
    ['Pending audit', cancelledRows.length - auditDoneCount],
    [
      'Cancellation share (loaded data)',
      visibleRows.length ? `${((100 * cancelledRows.length) / visibleRows.length).toFixed(1)}%` : '—',
    ],
    ['Partner cancellation notes', noteCounts.Partner],
    ['Customer cancellation notes', noteCounts.Customer],
    ['Hoora cancellation notes', noteCounts.Hoora],
  ];

  const handleUpdateAudit = (bookingId: string, key: string, value: string) => {
    setAudit((prev) => ({
      ...prev,
      [bookingId]: {
        ...(prev[bookingId] ?? {}),
        [key]: value,
      },
    }));
  };

  const handleAddColumn = (name: string, opts: string[]) => {
    setCols((prev) => [...prev, { name, key: `custom_${Date.now()}`, opts }]);
  };

  const handleConfirmDeleteColumn = () => {
    if (!pendingDeleteCol) return;
    setCols((prev) => prev.filter((c) => c.key !== pendingDeleteCol.key));
    setPendingDeleteCol(null);
  };

  const handleExport = () => {
    exportAuditCsv(visibleRows, audit, cols, 'booking-audit.csv');
  };

  const selectedRow = useMemo(
    () => (selectedBookingId ? rows.find((r) => r[0] === selectedBookingId) ?? null : null),
    [selectedBookingId, rows],
  );

  return (
    <div className="min-h-screen bg-[#f5f5f5] text-black/[0.88]">
      <aside className="bg-[#001529] text-white min-[901px]:fixed min-[901px]:inset-y-0 min-[901px]:left-0 min-[901px]:flex min-[901px]:w-[220px] min-[901px]:flex-col">
        <div className="flex h-[64px] items-center border-b border-white/[0.1] px-6">
          <h2 className="m-0 text-[22px] font-semibold tracking-tight text-white">Hoora</h2>
        </div>

        <div className="px-3 py-4">
          <small className="mb-2 block px-3 text-[11px] font-medium tracking-wider text-white/[0.45]">
            OPERATIONS / AUDIT
          </small>
          <nav aria-label="Cancellation views" className="flex flex-wrap gap-1 min-[901px]:flex-col">
            {VIEWS.map((group) => {
              const active = group === view;
              return (
                <button
                  key={group}
                  type="button"
                  onClick={() => setView(group)}
                  className={`flex h-[40px] items-center justify-between gap-2 whitespace-nowrap rounded-[8px] border-0 px-3 text-left text-[14px] transition-colors min-[901px]:w-full ${
                    active
                      ? 'bg-[#1677ff] font-medium text-white'
                      : 'bg-transparent text-white/[0.65] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <span>{group}</span>
                  <span className={`text-[12px] tabular-nums ${active ? 'text-white' : 'text-white/[0.45]'}`}>
                    {navCounts[group]}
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
                Operations <span className="mx-1">/</span> Bookings
              </p>
              <h1 className="m-0 mt-1 text-[20px] font-semibold leading-snug text-black/[0.88]">
                Booking cancellation audit
              </h1>
            </div>
            <button
              type="button"
              onClick={handleExport}
              className="ant-control whitespace-nowrap px-4 text-[14px] font-medium shadow-[0_2px_0_rgba(0,0,0,0.02)]"
            >
              Export CSV
            </button>
          </div>
        </header>

        <main className="space-y-4 p-4 min-[901px]:p-6">
          <section className="ant-card p-5">
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid gap-1.5 text-[12px] font-medium text-black/[0.65]">
                City
                <select
                  value={filters.city}
                  onChange={(e) => setFilters((prev) => ({ ...prev, city: e.target.value }))}
                  className="ant-control min-w-[145px] px-3 text-[13px] font-normal"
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
                  onChange={(e) => setFilters((prev) => ({ ...prev, bookingType: e.target.value }))}
                  className="ant-control min-w-[160px] px-3 text-[13px] font-normal"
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
                  onChange={(e) => setFilters((prev) => ({ ...prev, medium: e.target.value }))}
                  className="ant-control min-w-[130px] px-3 text-[13px] font-normal"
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
                  onChange={(e) => setFilters((prev) => ({ ...prev, status: e.target.value }))}
                  className="ant-control min-w-[145px] px-3 text-[13px] font-normal"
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
                  onApply={(from, to) => setFilters((prev) => ({ ...prev, from, to }))}
                  onClear={() => setFilters((prev) => ({ ...prev, from: '', to: '' }))}
                />
              </div>

              <button
                type="button"
                onClick={() => setFilters(EMPTY_FILTERS)}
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
              rows={cancelledRows}
              getKey={(r) => (r[2] ?? '').slice(0, 10)}
              activeValue={filters.from && filters.from === filters.to ? filters.from : ''}
              onSelect={(date) => setFilters((prev) => ({ ...prev, from: date, to: date }))}
            />
            <DistributionChart
              title="City-wise cancellations"
              rows={cancelledRows}
              getKey={(r) => r[8] ?? ''}
              activeValue={filters.city}
              onSelect={(city) => setFilters((prev) => ({ ...prev, city }))}
            />
            <DistributionChart
              title="Service-wise cancellations"
              rows={cancelledRows}
              getKey={(r) => r[10] ?? ''}
              activeValue={filters.q}
              onSelect={(q) => setFilters((prev) => ({ ...prev, q }))}
            />
          </div>

          <section className="ant-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f0f0] px-5 py-3.5">
              <div>
                <h3 className="m-0 text-[15px] font-semibold text-black/[0.88]">
                  Booking audit records
                </h3>
                <small className="text-[12px] text-black/[0.45] tabular-nums">
                  {visibleRows.length} matching records
                </small>
              </div>
              <button
                type="button"
                onClick={() => setCustomColOpen(true)}
                className="whitespace-nowrap rounded-[6px] border border-[#1677ff] bg-[#1677ff] px-4 py-1.5 text-[13px] font-medium text-white shadow-[0_2px_0_rgba(5,145,255,0.1)] transition-colors hover:border-[#4096ff] hover:bg-[#4096ff]"
              >
                + Custom column
              </button>
            </div>

            <AuditTable
              rows={visibleRows}
              view={view}
              audit={audit}
              customCols={cols}
              onUpdateAudit={handleUpdateAudit}
              onRequestDeleteColumn={setPendingDeleteCol}
              onSelectRow={(row) => setSelectedBookingId(row[0])}
              onResetFilters={() => setFilters(EMPTY_FILTERS)}
            />
          </section>
        </main>
      </div>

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
            ? `Remove "${pendingDeleteCol.name}" from the table and CSV exports.`
            : ''
        }
        confirmLabel="Delete column"
        onConfirm={handleConfirmDeleteColumn}
        onCancel={() => setPendingDeleteCol(null)}
      />

      <RecordDetailDrawer
        row={selectedRow}
        view={view}
        entry={selectedRow ? getAuditEntry(selectedRow) : {}}
        customCols={cols}
        onClose={() => setSelectedBookingId(null)}
        onUpdateAudit={handleUpdateAudit}
      />
    </div>
  );
}
