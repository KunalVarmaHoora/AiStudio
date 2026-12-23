import {
  AUDIT_STATUSES,
  getVisibleColumns,
  HEADERS,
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
  'bg-[#d9f2df]',
  'bg-[#f9dada]',
  'bg-[#fbe9a6]',
  'bg-[#cfe0fb]',
];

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
      <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
        <p className="text-sm font-medium text-[#18243a]">No matching records</p>
        <p className="mt-1 text-xs text-[#64748b]">
          Try clearing filters or switching between Partner, Customer, and Hoora views.
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-3 rounded-[7px] border border-[#d8e0ea] bg-white px-3 py-1.5 text-xs text-[#18243a] hover:bg-slate-50"
        >
          Reset filters
        </button>
      </div>
    );
  }

  return (
    <div className="audit-scroll max-h-[70vh] overflow-auto">
      <table className="w-max min-w-full border-separate border-spacing-0 text-left text-[12px]">
        <thead>
          <tr>
            {visibleCols.map((colIdx) => (
              <th
                key={colIdx}
                className="sticky top-0 z-[1] min-w-[130px] whitespace-nowrap border-b border-[#e6ebf1] bg-[#16675b] px-[10px] py-[7px] text-left font-semibold text-white"
              >
                {HEADERS[colIdx]}
              </th>
            ))}
            <th className="sticky top-0 z-[1] min-w-[130px] whitespace-nowrap border-b border-[#e6ebf1] bg-[#16675b] px-[10px] py-[7px] text-left font-semibold text-white">
              Audit status
            </th>
            <th className="sticky top-0 z-[1] min-w-[130px] whitespace-nowrap border-b border-[#e6ebf1] bg-[#16675b] px-[10px] py-[7px] text-left font-semibold text-white">
              Remarks
            </th>
            {customCols.map((col) => (
              <th
                key={col.key}
                className="sticky top-0 z-[1] min-w-[130px] whitespace-nowrap border-b border-[#e6ebf1] bg-[#16675b] px-[10px] py-[7px] text-left font-semibold text-white"
              >
                {col.name}{' '}
                <button
                  type="button"
                  onClick={() => onRequestDeleteColumn(col)}
                  title="Delete column"
                  aria-label={`Delete ${col.name} column`}
                  className="ml-1 rounded-[5px] border border-[#d8e0ea] bg-white px-[6px] py-[2px] text-[#18243a]"
                >
                  ×
                </button>
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {rows.map((row) => {
            const id = row[0];
            const entry = audit[id] ?? {};
            const status = entry.status || 'Not reviewed';

            return (
              <tr key={id} className="hover:bg-[#f8fafc]">
                {visibleCols.map((colIdx) => {
                  const val = row[colIdx] || '';
                  if (colIdx === 0) {
                    return (
                      <td
                        key={colIdx}
                        className="min-w-[130px] border-b border-[#e6ebf1] px-[10px] py-[7px] align-top"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectRow(row)}
                          className="max-w-[260px] break-all text-left text-[12px] text-[#18243a] hover:text-[#16675b] hover:underline"
                          title="Click to inspect full record"
                        >
                          {val}
                        </button>
                      </td>
                    );
                  }
                  return (
                    <td
                      key={colIdx}
                      className="min-w-[130px] border-b border-[#e6ebf1] px-[10px] py-[7px] align-top"
                    >
                      <div className="audit-scroll max-h-[52px] max-w-[260px] overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]">
                        {val}
                      </div>
                    </td>
                  );
                })}

                <td className="min-w-[130px] border-b border-[#e6ebf1] px-[10px] py-[7px] align-top">
                  <select
                    value={status}
                    aria-label={`Audit status for ${id}`}
                    onChange={(e) => onUpdateAudit(id, 'status', e.target.value)}
                    className="max-w-[180px] rounded-[7px] border border-[#d8e0ea] bg-white p-[9px] text-[12px] text-[#18243a]"
                  >
                    {AUDIT_STATUSES.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </td>

                <td className="min-w-[130px] border-b border-[#e6ebf1] px-[10px] py-[7px] align-top">
                  <input
                    type="text"
                    value={entry.remarks || ''}
                    aria-label={`Remarks for ${id}`}
                    placeholder="Add remarks"
                    onChange={(e) => onUpdateAudit(id, 'remarks', e.target.value)}
                    className="max-w-[180px] rounded-[7px] border border-[#d8e0ea] bg-white p-[9px] text-[12px] text-[#18243a]"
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
                      className={`min-w-[130px] border-b border-[#e6ebf1] px-[10px] py-[7px] align-top ${shadeClass}`}
                    >
                      {col.opts.length > 0 ? (
                        <select
                          value={val}
                          aria-label={`${col.name} for ${id}`}
                          onChange={(e) => onUpdateAudit(id, col.key, e.target.value)}
                          className="max-w-[180px] rounded-[7px] border border-[#d8e0ea] bg-white p-[9px] text-[12px] text-[#18243a]"
                        >
                          <option value=""></option>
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
                          className="max-w-[180px] rounded-[7px] border border-[#d8e0ea] bg-white p-[9px] text-[12px] text-[#18243a]"
                        />
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
