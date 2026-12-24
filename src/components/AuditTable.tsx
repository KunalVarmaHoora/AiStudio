import { useEffect, useState } from 'react';
import { AUDIT_STATUSES, BASE_COLUMNS, GROUP_COLUMNS } from '../data/auditData';
import type { AuditView, BookingRecord, CustomColumn } from '../types/audit';

export interface AuditPatch {
  auditStatus?: string;
  remarks?: string;
  customValues?: Record<string, string>;
}

interface AuditTableProps {
  rows: BookingRecord[];
  view: AuditView;
  customCols: CustomColumn[];
  readOnly: boolean;
  loading: boolean;
  onUpdateAudit: (bookingId: string, patch: AuditPatch) => void;
  onRequestDeleteColumn: (col: CustomColumn) => void;
  onSelectRow: (row: BookingRecord) => void;
  onResetFilters: () => void;
}

const SHADE_CLASSES = [
  'bg-[#d9f2df]',
  'bg-[#f9dada]',
  'bg-[#fbe9a6]',
  'bg-[#cfe0fb]',
];

function DeferredTextInput({
  value,
  ariaLabel,
  placeholder,
  className,
  onCommit,
}: {
  value: string;
  ariaLabel: string;
  placeholder: string;
  className: string;
  onCommit: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commit = () => {
    if (draft !== value) {
      onCommit(draft);
    }
  };

  return (
    <input
      type="text"
      value={draft}
      aria-label={ariaLabel}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(value);
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
}

export function AuditTable({
  rows,
  view,
  customCols,
  readOnly,
  loading,
  onUpdateAudit,
  onRequestDeleteColumn,
  onSelectRow,
  onResetFilters,
}: AuditTableProps) {
  const visibleCols = [...BASE_COLUMNS, ...GROUP_COLUMNS[view]];

  if (loading && rows.length === 0) {
    return (
      <div className="space-y-3 px-5 py-6">
        <div className="h-9 w-full animate-pulse rounded bg-[#f5f5f5]" />
        <div className="h-9 w-full animate-pulse rounded bg-[#fafafa]" />
        <div className="h-9 w-full animate-pulse rounded bg-[#f5f5f5]" />
        <div className="h-9 w-full animate-pulse rounded bg-[#fafafa]" />
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
        <p className="text-[14px] font-medium text-black/[0.88]">No matching records</p>
        <p className="mt-1 text-[13px] text-black/[0.45]">
          Try clearing filters, adjusting search, or switching between Partner, Customer, and Hoora views.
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
    <div className={`audit-scroll max-h-[68vh] overflow-auto ${loading ? 'opacity-65 transition-opacity' : ''}`}>
      <table className="w-max min-w-full border-separate border-spacing-0 text-left text-[13px]">
        <thead>
          <tr>
            {visibleCols.map((col) => (
              <th
                key={col.key}
                className="sticky top-0 z-[1] min-w-[140px] whitespace-nowrap border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-left text-[12px] font-semibold text-black/[0.88]"
              >
                {col.label}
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
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => onRequestDeleteColumn(col)}
                      title="Delete column"
                      aria-label={`Delete ${col.name} column`}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-[4px] border border-[#d9d9d9] bg-white text-[12px] text-black/[0.65] hover:border-[#ff4d4f] hover:text-[#ff4d4f]"
                    >
                      ×
                    </button>
                  )}
                </span>
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {rows.map((row) => {
            const id = row.bookingId;
            const status = row.auditStatus || 'Not reviewed';

            return (
              <tr key={id} className="transition-colors hover:bg-[#fafafa]">
                {visibleCols.map((col) => {
                  const raw = row[col.key];
                  const val = typeof raw === 'string' ? raw : '';
                  if (col.key === 'bookingId') {
                    return (
                      <td
                        key={col.key}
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
                      key={col.key}
                      className="min-w-[140px] border-b border-[#f0f0f0] px-4 py-3 align-top text-[12px] text-black/[0.82]"
                    >
                      <div className="audit-scroll max-h-[54px] max-w-[260px] overflow-auto whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]">
                        {val || <span className="text-black/[0.25]">—</span>}
                      </div>
                    </td>
                  );
                })}

                <td className="min-w-[155px] border-b border-[#f0f0f0] px-4 py-3 align-top">
                  {readOnly ? (
                    <span className="inline-block text-[12px] font-medium text-black/[0.82]">
                      {status}
                    </span>
                  ) : (
                    <select
                      value={status}
                      aria-label={`Audit status for ${id}`}
                      onChange={(e) => onUpdateAudit(id, { auditStatus: e.target.value })}
                      className="ant-control !h-8 w-full max-w-[170px] px-2 text-[12px]"
                    >
                      {AUDIT_STATUSES.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  )}
                </td>

                <td className="min-w-[190px] border-b border-[#f0f0f0] px-4 py-3 align-top">
                  {readOnly ? (
                    <div className="audit-scroll max-h-[54px] max-w-[190px] overflow-auto whitespace-pre-wrap text-[12px] text-black/[0.82] [overflow-wrap:anywhere]">
                      {row.remarks || <span className="text-black/[0.25]">—</span>}
                    </div>
                  ) : (
                    <DeferredTextInput
                      value={row.remarks || ''}
                      ariaLabel={`Remarks for ${id}`}
                      placeholder="Add remarks"
                      onCommit={(remarks) => onUpdateAudit(id, { remarks })}
                      className="ant-control !h-8 w-full max-w-[190px] px-2.5 text-[12px] placeholder:text-black/[0.3]"
                    />
                  )}
                </td>

                {customCols.map((col) => {
                  const val = row.customValues?.[col.key] || '';
                  const opts = Array.isArray(col.opts) ? col.opts : [];
                  const optionIndex = opts.indexOf(val);
                  const shadeClass =
                    optionIndex >= 0 ? SHADE_CLASSES[optionIndex % SHADE_CLASSES.length] : '';

                  return (
                    <td
                      key={col.key}
                      className={`min-w-[155px] border-b border-[#f0f0f0] px-4 py-3 align-top ${shadeClass}`}
                    >
                      {readOnly ? (
                        <span className="text-[12px] text-black/[0.82]">
                          {val || <span className="text-black/[0.25]">—</span>}
                        </span>
                      ) : opts.length > 0 ? (
                        <select
                          value={val}
                          aria-label={`${col.name} for ${id}`}
                          onChange={(e) =>
                            onUpdateAudit(id, { customValues: { [col.key]: e.target.value } })
                          }
                          className="ant-control !h-8 w-full max-w-[170px] px-2 text-[12px]"
                        >
                          <option value="">Select</option>
                          {opts.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <DeferredTextInput
                          value={val}
                          ariaLabel={`${col.name} for ${id}`}
                          placeholder={`Add ${col.name}`}
                          onCommit={(next) =>
                            onUpdateAudit(id, { customValues: { [col.key]: next } })
                          }
                          className="ant-control !h-8 w-full max-w-[170px] px-2.5 text-[12px] placeholder:text-black/[0.3]"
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
