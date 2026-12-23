import { Download, Plus, RotateCcw, Search, Upload } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuditTable } from './components/AuditTable';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CustomColumnModal } from './components/CustomColumnModal';
import { DateRangePicker } from './components/DateRangePicker';
import { DistributionChart } from './components/DistributionChart';
import { ImportModal } from './components/ImportModal';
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
import { exportAuditCsv, mergeImportedRows } from './lib/csv';
import type {
  AuditEntry,
  AuditFilters,
  AuditView,
  CustomColumn,
  ImportMode,
  ImportSummary,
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
  const [rows, setRows] = useState<string[][]>(initial.rows);
  const [audit, setAudit] = useState<Record<string, AuditEntry>>(initial.audit);
  const [cols, setCols] = useState<CustomColumn[]>(initial.cols);
  const [origin, setOrigin] = useState<string>(initial.origin);
  const [view, setView] = useState<AuditView>('Partner');
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS);
  const [saveWarning, setSaveWarning] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [customColOpen, setCustomColOpen] = useState(false);
  const [pendingDeleteCol, setPendingDeleteCol] = useState<CustomColumn | null>(null);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);

  useEffect(() => {
    const ok = saveState({ rows, audit, cols, origin });
    setSaveWarning(!ok);
  }, [rows, audit, cols, origin]);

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

  const kpis = [
    { label: 'Bookings in dataset', value: visibleRows.length.toLocaleString('en-IN') },
    { label: 'Cancelled bookings', value: cancelledRows.length.toLocaleString('en-IN') },
    { label: 'Cancelled service value', value: formatINR(cancelledValue) },
    { label: 'Audit completed', value: auditDoneCount.toLocaleString('en-IN') },
    { label: 'Pending audit', value: (cancelledRows.length - auditDoneCount).toLocaleString('en-IN') },
    {
      label: 'Cancellation share (loaded data)',
      value: visibleRows.length ? `${((100 * cancelledRows.length) / visibleRows.length).toFixed(1)}%` : '—',
    },
    { label: 'Partner cancellation notes', value: noteCounts.Partner.toLocaleString('en-IN') },
    { label: 'Customer cancellation notes', value: noteCounts.Customer.toLocaleString('en-IN') },
    { label: 'Hoora cancellation notes', value: noteCounts.Hoora.toLocaleString('en-IN') },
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

  const handleImport = (rawText: string, mode: ImportMode): ImportSummary => {
    const { rows: nextRows, summary } = mergeImportedRows(rawText, rows, mode);
    setRows(nextRows);
    setOrigin('Imported dataset');
    return summary;
  };

  const handleExport = () => {
    exportAuditCsv(visibleRows, audit, cols, 'booking-audit.csv');
  };

  const hasActiveFilters = Object.values(filters).some(Boolean);
  const selectedRow = useMemo(
    () => (selectedBookingId ? rows.find((r) => r[0] === selectedBookingId) ?? null : null),
    [selectedBookingId, rows],
  );

  return (
    <div className="min-h-screen bg-[#f4f6f9] text-[#18243a]">
      <aside className="bg-[#111f36] text-white lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-[232px] lg:flex-col">
        <div className="flex items-center justify-between px-5 py-4 lg:block lg:px-6 lg:py-7">
          <div className="flex items-baseline justify-between lg:block">
            <a href="#top" className="text-[26px] font-bold tracking-tight text-white">
              hoora<span className="text-[#5fd4b6]">.</span>
            </a>
            <p className="mt-1 hidden text-xs text-slate-400 lg:block">Operations audit</p>
          </div>

          <nav aria-label="Cancellation note groups" className="flex items-center gap-1.5 lg:mt-9 lg:flex-col lg:items-stretch lg:gap-1">
            {VIEWS.map((group) => {
              const active = group === view;
              return (
                <button
                  key={group}
                  type="button"
                  onClick={() => setView(group)}
                  className={`flex h-9 items-center justify-between gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors lg:h-10 lg:px-3.5 ${
                    active
                      ? 'bg-[#273a59] text-white'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <span>{group}</span>
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active ? 'text-[#5fd4b6]' : 'text-slate-400'
                    }`}
                  >
                    {navCounts[group]}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="mt-auto hidden border-t border-white/10 px-6 py-5 text-xs leading-relaxed text-slate-400 lg:block">
          {saveWarning
            ? 'Local save failed. Export a copy for backup.'
            : 'Audit edits are stored in this browser. Export a copy for backup.'}
        </div>
      </aside>

      <main id="top" className="min-w-0 px-4 py-6 sm:px-6 lg:ml-[232px] lg:px-8 lg:py-7">
        <div className="mx-auto max-w-[1440px] space-y-5">
          <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">Operations / Bookings</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#18243a] sm:text-[28px]">
                Booking cancellation audit
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                {origin}
                <span aria-hidden="true"> · </span>
                <span className="tabular-nums">{rows.length} unique booking IDs</span>
                <span aria-hidden="true"> · </span>
                <span>UTC dates</span>
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-[#18243a] transition-colors hover:bg-slate-50"
              >
                <Download className="h-4 w-4 text-slate-500" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-lg bg-[#16675b] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#115249]"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Import data</span>
              </button>
            </div>
          </header>

          <section
            aria-label="Filters"
            className="rounded-xl border border-slate-200/90 bg-white p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid min-w-[140px] flex-1 gap-1.5 text-xs font-medium text-slate-500 sm:flex-none">
                City
                <select
                  value={filters.city}
                  onChange={(e) => setFilters((prev) => ({ ...prev, city: e.target.value }))}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-[#18243a] sm:w-[150px]"
                >
                  <option value="">All</option>
                  {filterOptions.cities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid min-w-[150px] flex-1 gap-1.5 text-xs font-medium text-slate-500 sm:flex-none">
                Booking type
                <select
                  value={filters.bookingType}
                  onChange={(e) => setFilters((prev) => ({ ...prev, bookingType: e.target.value }))}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-[#18243a] sm:w-[165px]"
                >
                  <option value="">All</option>
                  {filterOptions.bookingTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid min-w-[130px] flex-1 gap-1.5 text-xs font-medium text-slate-500 sm:flex-none">
                Medium
                <select
                  value={filters.medium}
                  onChange={(e) => setFilters((prev) => ({ ...prev, medium: e.target.value }))}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-[#18243a] sm:w-[135px]"
                >
                  <option value="">All</option>
                  {filterOptions.mediums.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid min-w-[140px] flex-1 gap-1.5 text-xs font-medium text-slate-500 sm:flex-none">
                Audit status
                <select
                  value={filters.status}
                  onChange={(e) => setFilters((prev) => ({ ...prev, status: e.target.value }))}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-[#18243a] sm:w-[150px]"
                >
                  <option value="">All</option>
                  {filterOptions.statuses.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid gap-1.5 text-xs font-medium text-slate-500">
                <span>Date Filter</span>
                <DateRangePicker
                  from={filters.from}
                  to={filters.to}
                  onApply={(from, to) => setFilters((prev) => ({ ...prev, from, to }))}
                  onClear={() => setFilters((prev) => ({ ...prev, from: '', to: '' }))}
                />
              </div>

              <label className="grid min-w-[190px] flex-1 gap-1.5 text-xs font-medium text-slate-500">
                Search
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={filters.q}
                    onChange={(e) => setFilters((prev) => ({ ...prev, q: e.target.value }))}
                    placeholder="Booking ID, service, notes"
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm font-normal text-[#18243a] placeholder:text-slate-400"
                  />
                </div>
              </label>

              <button
                type="button"
                disabled={!hasActiveFilters}
                onClick={() => setFilters(EMPTY_FILTERS)}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>
          </section>

          <section aria-label="Summary metrics" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {kpis.map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-slate-200/90 bg-white px-5 py-4"
              >
                <p className="text-xs font-medium text-slate-500">{item.label}</p>
                <p className="mt-2 font-mono text-[26px] font-semibold leading-tight tracking-tight text-[#18243a] tabular-nums">
                  {item.value}
                </p>
              </div>
            ))}
          </section>

          <section aria-label="Cancellation breakdowns" className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <DistributionChart
              title="Date-wise cancellations"
              rows={cancelledRows}
              getKey={(r) => (r[2] ?? '').slice(0, 10)}
              activeValue={filters.from && filters.from === filters.to ? filters.from : ''}
              onSelect={(date) =>
                setFilters((prev) => ({
                  ...prev,
                  from: date,
                  to: date,
                }))
              }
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
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200/90 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-[#18243a]">Booking audit records</h2>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {visibleRows.length} matching records · {view} view
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomColOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-[#18243a] transition-colors hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Custom column</span>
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

          <p className="pb-2 text-xs text-slate-500 lg:hidden">
            {saveWarning
              ? 'Local save failed. Export a copy for backup.'
              : 'Audit edits are stored in this browser. Export a copy for backup.'}
          </p>
        </div>
      </main>

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImport={handleImport}
      />

      <CustomColumnModal
        open={customColOpen}
        onClose={() => setCustomColOpen(false)}
        onAdd={handleAddColumn}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteCol)}
        title="Delete custom column?"
        description={
          pendingDeleteCol
            ? `Remove the "${pendingDeleteCol.name}" column from the table and CSV exports. Existing booking records stay intact.`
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
