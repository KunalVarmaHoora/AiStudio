import { Pencil, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AUDIT_STATUSES, BASE_COLUMNS, CANCELLATION_COLUMNS } from '../data/auditData';
import type { AuditView, BookingRecord, CustomColumn } from '../types/audit';

export interface AuditPatch {
  auditStatus?: string;
  auditRemarks?: string;
  statusRemarks?: string;
  generalRemarks?: string;
  customValues?: Record<string, string>;
  expectedVersion?: number;
}

interface AuditTableProps {
  rows: BookingRecord[];
  view: 'Dashboard' | AuditView | 'Unmapped';
  customCols: CustomColumn[];
  isAdmin: boolean;
  loading: boolean;
  savingIds: Record<string, boolean>;
  onUpdateAudit: (bookingId: string, patch: AuditPatch) => Promise<boolean>;
  onRequestEditColumn: (col: CustomColumn) => void;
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

function CategoryBadge({ category }: { category: string }) {
  const styles: Record<string, string> = {
    Partner: 'border-[#ffd591] bg-[#fff7e6] text-[#d46b08]',
    Customer: 'border-[#91caff] bg-[#e6f4ff] text-[#0958d9]',
    Hoora: 'border-[#b7eb8f] bg-[#f6ffed] text-[#237804]',
    Unmapped: 'border-[#ffccc7] bg-[#fff2f0] text-[#cf1322]',
  };
  const cls = styles[category] ?? 'border-[#d9d9d9] bg-[#fafafa] text-black/[0.65]';
  return (
    <span className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[11px] font-medium ${cls}`}>
      {category}
    </span>
  );
}

function DeferredInput({
  value,
  inputType = 'text',
  ariaLabel,
  placeholder,
  className,
  onCommit,
}: {
  value: string;
  inputType?: 'text' | 'number' | 'date';
  ariaLabel: string;
  placeholder: string;
  className: string;
  onCommit: (next: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(value);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setDraft(value);
    setFailed(false);
  }, [value]);

  const commit = async () => {
    if (draft === value) return;
    const ok = await onCommit(draft);
    setFailed(!ok);
  };

  return (
    <input
      type={inputType}
      step={inputType === 'number' ? 'any' : undefined}
      value={draft}
      aria-label={ariaLabel}
      placeholder={placeholder}
      onChange={(e) => {
        setDraft(e.target.value);
        if (failed) setFailed(false);
      }}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(value);
          setFailed(false);
          e.currentTarget.blur();
        }
      }}
      className={`${className} ${failed ? 'border-[#ff4d4f] bg-[#fff2f0]' : ''}`}
    />
  );
}

export function AuditTable({
  rows,
  view,
  customCols,
  isAdmin,
  loading,
  savingIds,
  onUpdateAudit,
  onRequestEditColumn,
  onRequestDeleteColumn,
  onSelectRow,
  onResetFilters,
}: AuditTableProps) {
  const visibleCols = [...BASE_COLUMNS, ...CANCELLATION_COLUMNS];
  const scopedCustomCols = customCols.filter(
    (c) => c.scope === 'all' || view === 'Dashboard' || view === 'Unmapped' || c.scope === view,
  );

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
            <th className="sticky top-0 z-[1] min-w-[180px] whitespace-nowrap border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-left text-[12px] font-semibold text-black/[0.88]">
              Audit remarks
            </th>
            <th className="sticky top-0 z-[1] min-w-[180px] whitespace-nowrap border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-left text-[12px] font-semibold text-black/[0.88]">
              Status remarks
            </th>
            <th className="sticky top-0 z-[1] min-w-[180px] whitespace-nowrap border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-left text-[12px] font-semibold text-black/[0.88]">
              General remarks
            </th>
            {scopedCustomCols.map((col) => (
              <th
                key={col.key}
                className="sticky top-0 z-[1] min-w-[155px] whitespace-nowrap border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-3 text-left text-[12px] font-semibold text-black/[0.88]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>{col.name}</span>
                  {isAdmin && (
                    <span className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onRequestEditColumn(col)}
                        title="Edit column"
                        aria-label={`Edit ${col.name} column`}
                        className="inline-flex h-5 w-5 items-center justify-center rounded-[4px] border border-[#d9d9d9] bg-white text-[11px] text-black/[0.55] hover:border-[#1677ff] hover:text-[#1677ff]"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestDeleteColumn(col)}
                        title="Delete column"
                        aria-label={`Delete ${col.name} column`}
                        className="inline-flex h-5 w-5 items-center justify-center rounded-[4px] border border-[#d9d9d9] bg-white text-[11px] text-black/[0.55] hover:border-[#ff4d4f] hover:text-[#ff4d4f]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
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
            const isSaving = Boolean(savingIds[id]);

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
                          title="Click to inspect full record and audit history"
                        >
                          {val}
                        </button>
                        {row.dateParseFlag && (
                          <span className="mt-1 block text-[10px] font-medium text-[#cf1322]">
                            Invalid date flagged
                          </span>
                        )}
                      </td>
                    );
                  }
                  if (col.key === 'effectiveCategory') {
                    return (
                      <td key={col.key} className="min-w-[120px] border-b border-[#f0f0f0] px-4 py-3 align-top">
                        <CategoryBadge category={row.effectiveCategory} />
                        {row.classificationOverride && (
                          <span className="mt-1 block text-[10px] text-black/[0.45]">Admin verified</span>
                        )}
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
                  <div className="flex items-center gap-1.5">
                    <select
                      value={status}
                      disabled={isSaving}
                      aria-label={`Audit status for ${id}`}
                      onChange={(e) =>
                        void onUpdateAudit(id, {
                          auditStatus: e.target.value,
                          expectedVersion: row.auditVersion,
                        })
                      }
                      className="ant-control !h-8 w-full max-w-[160px] px-2 text-[12px] disabled:opacity-60"
                    >
                      {AUDIT_STATUSES.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                </td>

                <td className="min-w-[180px] border-b border-[#f0f0f0] px-4 py-3 align-top">
                  <DeferredInput
                    value={row.auditRemarks || ''}
                    ariaLabel={`Audit remarks for ${id}`}
                    placeholder="Add audit remarks"
                    onCommit={(auditRemarks) =>
                      onUpdateAudit(id, {
                        auditRemarks,
                        expectedVersion: row.auditVersion,
                      })
                    }
                    className="ant-control !h-8 w-full max-w-[185px] px-2.5 text-[12px] placeholder:text-black/[0.3]"
                  />
                </td>

                <td className="min-w-[180px] border-b border-[#f0f0f0] px-4 py-3 align-top">
                  <DeferredInput
                    value={row.statusRemarks || ''}
                    ariaLabel={`Status remarks for ${id}`}
                    placeholder="Add status remarks"
                    onCommit={(statusRemarks) =>
                      onUpdateAudit(id, {
                        statusRemarks,
                        expectedVersion: row.auditVersion,
                      })
                    }
                    className="ant-control !h-8 w-full max-w-[185px] px-2.5 text-[12px] placeholder:text-black/[0.3]"
                  />
                </td>

                <td className="min-w-[180px] border-b border-[#f0f0f0] px-4 py-3 align-top">
                  <DeferredInput
                    value={row.generalRemarks || ''}
                    ariaLabel={`General remarks for ${id}`}
                    placeholder="Add general remarks"
                    onCommit={(generalRemarks) =>
                      onUpdateAudit(id, {
                        generalRemarks,
                        expectedVersion: row.auditVersion,
                      })
                    }
                    className="ant-control !h-8 w-full max-w-[185px] px-2.5 text-[12px] placeholder:text-black/[0.3]"
                  />
                </td>

                {scopedCustomCols.map((col) => {
                  const val = row.customValues?.[col.key] || '';
                  const opts = Array.isArray(col.opts) ? col.opts : [];
                  const optionIndex = opts.indexOf(val);
                  const shadeClass =
                    col.columnType === 'dropdown' && optionIndex >= 0
                      ? SHADE_CLASSES[optionIndex % SHADE_CLASSES.length]
                      : '';

                  return (
                    <td
                      key={col.key}
                      className={`min-w-[155px] border-b border-[#f0f0f0] px-4 py-3 align-top ${shadeClass}`}
                    >
                      {col.columnType === 'dropdown' && opts.length > 0 ? (
                        <select
                          value={val}
                          disabled={isSaving}
                          aria-label={`${col.name} for ${id}`}
                          onChange={(e) =>
                            void onUpdateAudit(id, {
                              customValues: { [col.key]: e.target.value },
                              expectedVersion: row.auditVersion,
                            })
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
                      ) : col.columnType === 'boolean' ? (
                        <label className="inline-flex h-8 cursor-pointer items-center gap-2 text-[12px] text-black/[0.78]">
                          <input
                            type="checkbox"
                            checked={val === 'true'}
                            disabled={isSaving}
                            aria-label={`${col.name} for ${id}`}
                            onChange={(e) =>
                              void onUpdateAudit(id, {
                                customValues: { [col.key]: e.target.checked ? 'true' : 'false' },
                                expectedVersion: row.auditVersion,
                              })
                            }
                            className="h-4 w-4 accent-[#1677ff]"
                          />
                          <span>{val === 'true' ? 'Yes' : 'No'}</span>
                        </label>
                      ) : col.columnType === 'number' ? (
                        <DeferredInput
                          value={val}
                          inputType="number"
                          ariaLabel={`${col.name} for ${id}`}
                          placeholder={`Add ${col.name}`}
                          onCommit={(next) =>
                            onUpdateAudit(id, {
                              customValues: { [col.key]: next },
                              expectedVersion: row.auditVersion,
                            })
                          }
                          className="ant-control !h-8 w-full max-w-[150px] px-2.5 text-[12px] tabular-nums placeholder:text-black/[0.3]"
                        />
                      ) : col.columnType === 'date' ? (
                        <DeferredInput
                          value={val}
                          inputType="date"
                          ariaLabel={`${col.name} for ${id}`}
                          placeholder=""
                          onCommit={(next) =>
                            onUpdateAudit(id, {
                              customValues: { [col.key]: next },
                              expectedVersion: row.auditVersion,
                            })
                          }
                          className="ant-control !h-8 w-full max-w-[165px] px-2 text-[12px]"
                        />
                      ) : (
                        <DeferredInput
                          value={val}
                          ariaLabel={`${col.name} for ${id}`}
                          placeholder={`Add ${col.name}`}
                          onCommit={(next) =>
                            onUpdateAudit(id, {
                              customValues: { [col.key]: next },
                              expectedVersion: row.auditVersion,
                            })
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
