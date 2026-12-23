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
  const [origin] = useState<string>(initial.origin);
  const [view, setView] = useState<AuditView>('Partner');
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS);
  const [saveWarning, setSaveWarning] = useState(false);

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
    <div className="min-h-screen bg-[#f4f6fa] text-[#18243a]">
      <aside className="bg-[#14233b] p-[24px] text-white min-[901px]:fixed min-[901px]:inset-y-0 min-[901px]:left-0 min-[901px]:h-screen min-[901px]:w-[210px]">
        <h2 className="m-0 mb-[35px] text-[26px] font-bold leading-tight">
          hoora<span className="text-[#65d6b9]">.</span>
        </h2>
        <small className="block text-[11px] tracking-wide text-[#94a3b8]">OPERATIONS / AUDIT</small>
        <nav aria-label="Cancellation views" className="mt-2">
          {VIEWS.map((group) => {
            const active = group === view;
            return (
              <button
                key={group}
                type="button"
                onClick={() => setView(group)}
                className={`my-[8px] mr-2 inline-block w-auto rounded-[7px] border-0 px-[9px] py-[9px] text-left text-[14px] min-[901px]:mr-0 min-[901px]:block min-[901px]:w-full ${
                  active
                    ? 'bg-[#344965] text-white'
                    : 'bg-transparent text-[#cbd5e1] hover:bg-white/10 hover:text-white'
                }`}
              >
                {group} ({navCounts[group]})
              </button>
            );
          })}
        </nav>
      </aside>

      <main className="p-[15px] min-[901px]:ml-[210px] min-[901px]:p-[28px]">
        <header className="flex flex-wrap items-center justify-between gap-[10px]">
          <div>
            <small className="text-[12px] text-[#64748b]">Operations / Bookings</small>
            <h1 className="m-0 text-[27px] font-bold leading-tight">Booking cancellation audit</h1>
            <p className="mt-1 mb-0 text-[#64748b]">
              {origin} · {rows.length} unique booking IDs · UTC dates
            </p>
          </div>
          <div className="flex items-center gap-[6px]">
            <button
              type="button"
              onClick={handleExport}
              className="whitespace-nowrap rounded-[7px] border border-[#d8e0ea] bg-white p-[9px] text-[14px] text-[#18243a] hover:bg-slate-50"
            >
              Export CSV
            </button>
          </div>
        </header>

        <section className="mt-[16px] flex flex-wrap items-end gap-[10px] rounded-[12px] border border-[#e1e6ee] bg-white p-[18px]">
          <label className="grid gap-[5px] text-[12px] text-[#64748b]">
            City
            <select
              value={filters.city}
              onChange={(e) => setFilters((prev) => ({ ...prev, city: e.target.value }))}
              className="rounded-[7px] border border-[#d8e0ea] bg-white p-[9px] text-[14px] text-[#18243a]"
            >
              <option value="">All</option>
              {filterOptions.cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-[5px] text-[12px] text-[#64748b]">
            Booking type
            <select
              value={filters.bookingType}
              onChange={(e) => setFilters((prev) => ({ ...prev, bookingType: e.target.value }))}
              className="rounded-[7px] border border-[#d8e0ea] bg-white p-[9px] text-[14px] text-[#18243a]"
            >
              <option value="">All</option>
              {filterOptions.bookingTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-[5px] text-[12px] text-[#64748b]">
            Medium
            <select
              value={filters.medium}
              onChange={(e) => setFilters((prev) => ({ ...prev, medium: e.target.value }))}
              className="rounded-[7px] border border-[#d8e0ea] bg-white p-[9px] text-[14px] text-[#18243a]"
            >
              <option value="">All</option>
              {filterOptions.mediums.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-[5px] text-[12px] text-[#64748b]">
            Audit status
            <select
              value={filters.status}
              onChange={(e) => setFilters((prev) => ({ ...prev, status: e.target.value }))}
              className="rounded-[7px] border border-[#d8e0ea] bg-white p-[9px] text-[14px] text-[#18243a]"
            >
              <option value="">All</option>
              {filterOptions.statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>

          <div className="grid gap-[5px] text-[12px] text-[#64748b]">
            <span>Date Filter</span>
            <DateRangePicker
              from={filters.from}
              to={filters.to}
              onApply={(from, to) => setFilters((prev) => ({ ...prev, from, to }))}
              onClear={() => setFilters((prev) => ({ ...prev, from: '', to: '' }))}
            />
          </div>

          <label className="grid gap-[5px] text-[12px] text-[#64748b]">
            Search
            <input
              type="text"
              value={filters.q}
              onChange={(e) => setFilters((prev) => ({ ...prev, q: e.target.value }))}
              placeholder="Booking ID / service"
              className="rounded-[7px] border border-[#d8e0ea] bg-white p-[9px] text-[14px] text-[#18243a]"
            />
          </label>

          <button
            type="button"
            onClick={() => setFilters(EMPTY_FILTERS)}
            className="whitespace-nowrap rounded-[7px] border border-[#d8e0ea] bg-white p-[9px] text-[14px] text-[#18243a] hover:bg-slate-50"
          >
            Reset
          </button>
        </section>

        <div className="mt-[16px] grid grid-cols-1 gap-[12px] min-[551px]:grid-cols-2 min-[901px]:grid-cols-3">
          {kpis.map(([label, value]) => (
            <div
              key={label}
              className="rounded-[12px] border border-[#e1e6ee] bg-white p-[18px]"
            >
              <small className="text-[12px] text-[#64748b]">{label}</small>
              <b className="my-[8px] block text-[29px] font-bold leading-tight tabular-nums">
                {value}
              </b>
            </div>
          ))}
        </div>

        <div className="mt-[16px] grid grid-cols-1 gap-[12px] min-[551px]:grid-cols-2 min-[901px]:grid-cols-3">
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

        <section className="mt-[16px] rounded-[12px] border border-[#e1e6ee] bg-white p-[18px]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-[10px]">
            <div>
              <h3 className="m-0 mb-[4px] text-[15px] font-semibold">Booking audit records</h3>
              <small className="text-[12px] text-[#64748b] tabular-nums">
                {visibleRows.length} matching records
              </small>
            </div>
            <button
              type="button"
              onClick={() => setCustomColOpen(true)}
              className="whitespace-nowrap rounded-[7px] border border-[#d8e0ea] bg-white p-[9px] text-[14px] text-[#18243a] hover:bg-slate-50"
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

        <p className="mt-4 text-[#64748b]">
          {saveWarning
            ? 'Local save failed. Export your data.'
            : 'Audit edits are stored in this browser. Export a copy for backup.'}
        </p>
      </main>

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
