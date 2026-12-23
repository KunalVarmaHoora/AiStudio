import { X } from 'lucide-react';
import {
  AUDIT_STATUSES,
  formatHeaderLabel,
  getVisibleColumns,
  HEADERS,
  isCancelled,
  isCompleted,
} from '../data/auditData';
import type { AuditEntry, AuditView, CustomColumn } from '../types/audit';

interface AuditTableProps {
  rows: string[][];
  view: AuditView;
  audit: Record<string, AuditEntry>;
  customCols: CustomColumn[];
  onUpdateAudit: (bookingId: string, key: string, value: string) => void;
  onRequestDeleteColumn: (col: CustomColumn) => void;
  onSelectRow: (row: string[]) => void;
  onResetFilters: () => void;
}

const SHADE_CLASSES = [
  'bg-[#dff4e5] text-[#14532d]',
  'bg-[#fbe2e2] text-[#7f1d1d]',
  'bg-[#fdf0b8] text-[#713f12]',
  'bg-[#d8e6fc] text-[#1e3a8a]',
];

const STATUS_SHADE: Record<string, string> = {
  Correct: 'bg-[#dff4e5] text-[#14532d]',
  Incorrect: 'bg-[#fbe2e2] text-[#7f1d1d]',
  'Needs review': 'bg-[#fdf0b8] text-[#713f12]',
};

export function AuditTable({
  rows,
  view,
  audit,
  customCols,
  onUpdateAudit,
  onRequestDeleteColumn,
  onSelectRow,
  onResetFilters,
}: AuditTableProps) {
  const visibleCols = getVisibleColumns(view);

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
        <p className="text-sm font-semibold text-[#18243a]">No matching booking records</p>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          No {view} records match your active filters. Try clearing a filter or switching views in the sidebar.
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-4 h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
        >
          Reset filters
        </button>
      </div>
    );
  }

  return (
    <div className="audit-scroll max-h-[68vh] overflow-auto">
      <table className="w-max min-w-full border-separate border-spacing-0 text-left text-xs">
        <thead>
          <tr>
            {visibleCols.map((colIdx) => (
              <th
                key={colIdx}
                className="sticky top-0 z-10 whitespace-nowrap border-b border-[#115249] bg-[#16675b] px-3 py-3 text-xs font-semibold text-white"
              >
                {colIdx >= 23 ? formatHeaderLabel(HEADERS[colIdx]) : HEADERS[colIdx]}
              </th>
            ))}
            <th className="sticky top-0 z-10 whitespace-nowrap border-b border-[#115249] bg-[#16675b] px-3 py-3 text-xs font-semibold text-white">
              Audit status
            </th>
            <th className="sticky top-0 z-10 whitespace-nowrap border-b border-[#115249] bg-[#16675b] px-3 py-3 text-xs font-semibold text-white">
              Remarks
            </th>
            {customCols.map((col) => (
              <th
                key={col.key}
                className="sticky top-0 z-10 whitespace-nowrap border-b border-[#115249] bg-[#16675b] px-3 py-3 text-xs font-semibold text-white"
              >
                <div className="flex items-center gap-2">
                  <span>{col.name}</span>
                  <button
                    type="button"
                    onClick={() => onRequestDeleteColumn(col)}
                    title={`Delete ${col.name}`}
                    aria-label={`Delete ${col.name} column`}
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-white/15 text-white transition-colors hover:bg-white/30"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </th>
            ))}
            <th className="sticky top-0 z-10 whitespace-nowrap border-b border-[#115249] bg-[#16675b] px-3 py-3 text-xs font-semibold text-white">
              Condition
            </th>
          </tr>
        </thead>

        <tbody className="divide-y divide-slate-200/80">
          {rows.map((row) => {
            const id = row[0];
            const entry = audit[id] ?? {};
            const status = entry.status || 'Not reviewed';
            const cancelled = isCancelled(row);
            const completed = isCompleted(row);

            return (
              <tr key={id} className="group transition-colors hover:bg-slate-50/90">
                {visibleCols.map((colIdx) => {
                  const val = row[colIdx] || '';
                  const isId = colIdx === 0;
                  const isMono =
                    colIdx === 0 || colIdx === 2 || colIdx === 3 || colIdx === 4 || colIdx === 7 || colIdx === 11;

                  return (
                    <td
                      key={colIdx}
                      className={`min-w-[130px] border-b border-slate-200/70 px-3 py-2.5 align-top ${
                        isMono ? 'font-mono text-[11px] tabular-nums' : 'text-xs'
                      }`}
                    >
                      {isId ? (
                        <button
                          type="button"
                          onClick={() => onSelectRow(row)}
                          className="max-w-[220px] truncate text-left font-mono text-[11px] font-medium text-[#16675b] underline-offset-2 hover:underline"
                          title="Open full booking details"
                        >
                          {val}
                        </button>
                      ) : (
                        <div
                          className={`audit-scroll max-h-[54px] max-w-[260px] overflow-auto whitespace-pre-wrap break-words leading-relaxed text-slate-700 ${
                            colIdx === 11 ? 'text-right font-medium text-[#18243a]' : ''
                          }`}
                        >
                          {val || <span className="text-slate-300">—</span>}
                        </div>
                      )}
                    </td>
                  );
                })}

                <td
                  className={`min-w-[150px] border-b border-slate-200/70 px-3 py-2.5 align-top ${
                    STATUS_SHADE[status] ?? ''
                  }`}
                >
                  <select
                    value={status}
                    aria-label={`Audit status for ${id}`}
                    onChange={(e) => onUpdateAudit(id, 'status', e.target.value)}
                    className="h-8 w-full max-w-[165px] rounded-md border border-slate-300/80 bg-white px-2 text-xs font-medium text-[#18243a]"
                  >
                    {AUDIT_STATUSES.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </td>

                <td className="min-w-[180px] border-b border-slate-200/70 px-3 py-2.5 align-top">
                  <input
                    type="text"
                    value={entry.remarks || ''}
                    aria-label={`Remarks for ${id}`}
                    placeholder="Add remarks"
                    onChange={(e) => onUpdateAudit(id, 'remarks', e.target.value)}
                    className="h-8 w-full max-w-[200px] rounded-md border border-slate-200 bg-white px-2.5 text-xs text-[#18243a] placeholder:text-slate-400"
                  />
                </td>

                {customCols.map((col) => {
                  const val = entry[col.key] || '';
                  const optionIndex = col.opts.indexOf(val);
                  const shadeClass =
                    col.opts.length > 0 && optionIndex >= 0
                      ? SHADE_CLASSES[optionIndex % SHADE_CLASSES.length]
                      : '';
                  return (
                    <td
                      key={col.key}
                      className={`min-w-[150px] border-b border-slate-200/70 px-3 py-2.5 align-top ${shadeClass}`}
                    >
                      {col.opts.length > 0 ? (
                        <select
                          value={val}
                          aria-label={`${col.name} for ${id}`}
                          onChange={(e) => onUpdateAudit(id, col.key, e.target.value)}
                          className="h-8 w-full max-w-[165px] rounded-md border border-slate-300/80 bg-white px-2 text-xs font-medium text-[#18243a]"
                        >
                          <option value="">Select</option>
                          {col.opts.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={val}
                          aria-label={`${col.name} for ${id}`}
                          placeholder={`Add ${col.name}`}
                          onChange={(e) => onUpdateAudit(id, col.key, e.target.value)}
                          className="h-8 w-full max-w-[180px] rounded-md border border-slate-200 bg-white px-2.5 text-xs text-[#18243a] placeholder:text-slate-400"
                        />
                      )}
                    </td>
                  );
                })}

                <td
                  className={`min-w-[115px] whitespace-nowrap border-b border-slate-200/70 px-3 py-2.5 align-top font-medium ${
                    cancelled
                      ? 'bg-[#fbe2e2] text-[#7f1d1d]'
                      : completed
                        ? 'bg-[#dff4e5] text-[#14532d]'
                        : 'text-slate-700'
                  }`}
                >
                  {row[6]}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
