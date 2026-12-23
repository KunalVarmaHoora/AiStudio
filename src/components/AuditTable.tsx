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
      <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
        <p className="text-[14px] font-medium text-black/[0.88]">No matching records</p>
        <p className="mt-1 text-[13px] text-black/[0.45]">
          Try clearing filters or switching between Partner, Customer, and Hoora views.
        </p>
        <button
          type="button"
          onClick={onResetFilters}
          className="ant-control mt-4 px-4 text-[13px] font-medium"
        >
          Reset filters
        </button>
      </div>
    );
  }

  return (
    <div className="audit-scroll max-h-[68vh] overflow-auto">
      <table className="w-max min-w-full border-separate border-spacing-0 text-left text-[13px]">
        <thead>
          <tr>
            {visibleCols.map((colIdx) => (
              <th
                key={colIdx}
                className="sticky top-0 z-[1] min-w-[140px] whitespace-nowrap border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-left text-[12px] font-semibold text-black/[0.88]"
              >
                {HEADERS[colIdx]}
              </th>
            ))}
            <th className="sticky top-0 z-[1] min-w-[155px] whitespace-nowrap border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-left text-[12px] font-semibold text-black/[0.88]">
              Audit status
            </th>
            <th className="sticky top-0 z-[1] min-w-[190px] whitespace-nowrap border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-left text-[12px] font-semibold text-black/[0.88]">
              Remarks
            </th>
            {customCols.map((col) => (
              <th
                key={col.key}
                className="sticky top-0 z-[1] min-w-[155px] whitespace-nowrap border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-left text-[12px] font-semibold text-black/[0.88]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>{col.name}</span>
                  <button
                    type="button"
                    onClick={() => onRequestDeleteColumn(col)}
                    title="Delete column"
                    aria-label={`Delete ${col.name} column`}
                    className="inline-flex h-5 w-5 items-center justify-center rounded-[4px] border border-[#d9d9d9] bg-white text-[12px] text-black/[0.65] hover:border-[#ff4d4f] hover:text-[#ff4d4f]"
                  >
                    ×
                  </button>
                </span>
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
              <tr key={id} className="transition-colors hover:bg-[#fafafa]">
                {visibleCols.map((colIdx) => {
                  const val = row[colIdx] || '';
                  if (colIdx === 0) {
                    return (
                      <td
                        key={colIdx}
                        className="min-w-[140px] border-b border-[#f0f0f0] px-4 py-3 align-top"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectRow(row)}
                          className="max-w-[260px] break-all text-left font-mono text-[12px] font-medium text-[#1677ff] hover:text-[#4096ff] hover:underline"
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
                      className="min-w-[140px] border-b border-[#f0f0f0] px-4 py-3 align-top text-[12px] text-black/[0.82]"
                    >
                      <div className="audit-scroll max-h-[54px] max-w-[260px] overflow-auto whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]">
                        {val || <span className="text-black/[0.25]">—</span>}
                      </div>
                    </td>
                  );
                })}

                <td className="min-w-[155px] border-b border-[#f0f0f0] px-4 py-3 align-top">
                  <select
                    value={status}
                    aria-label={`Audit status for ${id}`}
                    onChange={(e) => onUpdateAudit(id, 'status', e.target.value)}
                    className="ant-control !h-8 w-full max-w-[170px] px-2 text-[12px]"
                  >
                    {AUDIT_STATUSES.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </td>

                <td className="min-w-[190px] border-b border-[#f0f0f0] px-4 py-3 align-top">
                  <input
                    type="text"
                    value={entry.remarks || ''}
                    aria-label={`Remarks for ${id}`}
                    placeholder="Add remarks"
                    onChange={(e) => onUpdateAudit(id, 'remarks', e.target.value)}
                    className="ant-control !h-8 w-full max-w-[190px] px-2.5 text-[12px] placeholder:text-black/[0.3]"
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
                      className={`min-w-[155px] border-b border-[#f0f0f0] px-4 py-3 align-top ${shadeClass}`}
                    >
                      {col.opts.length > 0 ? (
                        <select
                          value={val}
                          aria-label={`${col.name} for ${id}`}
                          onChange={(e) => onUpdateAudit(id, col.key, e.target.value)}
                          className="ant-control !h-8 w-full max-w-[170px] px-2 text-[12px]"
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
                          className="ant-control !h-8 w-full max-w-[180px] px-2.5 text-[12px] placeholder:text-black/[0.3]"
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
