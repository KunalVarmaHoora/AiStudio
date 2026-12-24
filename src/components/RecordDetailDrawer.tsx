import { Check, Copy, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  AUDIT_STATUSES,
  BASE_COLUMNS,
  formatAmountString,
  formatINR,
  GROUP_COLUMNS,
} from '../data/auditData';
import type { AuditView, BookingRecord, CustomColumn } from '../types/audit';
import type { AuditPatch } from './AuditTable';

interface RecordDetailDrawerProps {
  row: BookingRecord | null;
  view: AuditView;
  customCols: CustomColumn[];
  readOnly: boolean;
  onClose: () => void;
  onUpdateAudit: (bookingId: string, patch: AuditPatch) => void;
}

const MONO_KEYS = new Set([
  'createdDate',
  'bookingTime',
  'timelogCreatedAt',
  'customerId',
  'serviceAmount',
]);

export function RecordDetailDrawer({
  row,
  view,
  customCols,
  readOnly,
  onClose,
  onUpdateAudit,
}: RecordDetailDrawerProps) {
  const [copied, setCopied] = useState(false);
  const [remarksDraft, setRemarksDraft] = useState('');

  useEffect(() => {
    if (!row) return;
    setCopied(false);
    setRemarksDraft(row.remarks || '');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [row, onClose]);

  if (!row) return null;

  const bookingId = row.bookingId;
  const coreCols = BASE_COLUMNS.filter((c) => c.key !== 'bookingId');
  const noteCols = GROUP_COLUMNS[view];

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(bookingId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API may be blocked in restricted contexts
    }
  };

  const commitRemarks = () => {
    if (!readOnly && remarksDraft !== (row.remarks || '')) {
      onUpdateAudit(bookingId, { remarks: remarksDraft });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Booking audit details"
        className="flex h-full w-full max-w-lg flex-col border-l border-[#f0f0f0] bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#f0f0f0] px-6 py-5">
          <div className="min-w-0">
            <p className="text-xs text-black/[0.45]">
              {view} cancellation · {row.city || 'Unspecified city'} ·{' '}
              {formatINR(formatAmountString(row.serviceAmount))}
            </p>
            <div className="mt-1 flex items-center gap-2">
              <h2 className="truncate font-mono text-sm font-semibold text-black/[0.88]">
                {bookingId}
              </h2>
              <button
                type="button"
                onClick={handleCopyId}
                aria-label="Copy booking ID"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] text-black/[0.45] transition-colors hover:bg-[#f5f5f5] hover:text-black/[0.88]"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#1677ff]" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] text-black/[0.45] transition-colors hover:bg-[#f5f5f5] hover:text-black/[0.88]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="audit-scroll flex-1 overflow-y-auto px-6 py-5">
          <section className="space-y-3 border-b border-[#f0f0f0] pb-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-black/[0.88]">Audit decision</h3>
              {readOnly && (
                <span className="text-[11px] text-black/[0.45]">Read-only</span>
              )}
            </div>

            <div className="grid gap-3">
              {readOnly ? (
                <>
                  <div>
                    <div className="text-xs text-black/[0.45]">Audit status</div>
                    <div className="mt-0.5 text-sm font-medium text-black/[0.88]">
                      {row.auditStatus || 'Not reviewed'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-black/[0.45]">Remarks</div>
                    <div className="mt-0.5 whitespace-pre-wrap break-words text-sm text-black/[0.82]">
                      {row.remarks || '—'}
                    </div>
                  </div>
                  {customCols.map((col) => (
                    <div key={col.key}>
                      <div className="text-xs text-black/[0.45]">{col.name}</div>
                      <div className="mt-0.5 text-sm text-black/[0.82]">
                        {row.customValues?.[col.key] || '—'}
                      </div>
                    </div>
                  ))}
                </>
              ) : (
                <>
                  <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                    Audit status
                    <select
                      value={row.auditStatus || 'Not reviewed'}
                      onChange={(e) => onUpdateAudit(bookingId, { auditStatus: e.target.value })}
                      className="ant-control h-9 px-3 text-sm font-normal"
                    >
                      {AUDIT_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                    Remarks
                    <textarea
                      value={remarksDraft}
                      onChange={(e) => setRemarksDraft(e.target.value)}
                      onBlur={commitRemarks}
                      placeholder="Add audit remarks"
                      rows={3}
                      className="w-full resize-y rounded-[6px] border border-[#d9d9d9] bg-white px-3 py-2 text-sm font-normal text-black/[0.88] transition-colors hover:border-[#4096ff] focus:border-[#1677ff] focus:shadow-[0_0_0_2px_rgba(5,145,255,0.12)] focus:outline-none"
                    />
                  </label>

                  {customCols.map((col) => {
                    const opts = Array.isArray(col.opts) ? col.opts : [];
                    const currentVal = row.customValues?.[col.key] || '';
                    return (
                      <label key={col.key} className="grid gap-1 text-xs font-medium text-black/[0.65]">
                        {col.name}
                        {opts.length > 0 ? (
                          <select
                            value={currentVal}
                            onChange={(e) =>
                              onUpdateAudit(bookingId, { customValues: { [col.key]: e.target.value } })
                            }
                            className="ant-control h-9 px-3 text-sm font-normal"
                          >
                            <option value="">Select option</option>
                            {opts.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            defaultValue={currentVal}
                            key={`${bookingId}:${col.key}:${currentVal}`}
                            onBlur={(e) => {
                              if (e.target.value !== currentVal) {
                                onUpdateAudit(bookingId, {
                                  customValues: { [col.key]: e.target.value },
                                });
                              }
                            }}
                            placeholder={`Add ${col.name}`}
                            className="ant-control h-9 px-3 text-sm font-normal"
                          />
                        )}
                      </label>
                    );
                  })}
                </>
              )}

              {row.auditUpdatedAt && (
                <p className="text-[11px] text-black/[0.45]">
                  Last updated {new Date(row.auditUpdatedAt).toLocaleString('en-IN')}
                  {row.auditUpdatedBy ? ` by ${row.auditUpdatedBy}` : ''}
                </p>
              )}
            </div>
          </section>

          <section className="space-y-3 border-b border-[#f0f0f0] py-5">
            <h3 className="text-xs font-semibold text-black/[0.88]">{view} cancellation notes</h3>
            <dl className="space-y-3">
              {noteCols.map((col) => {
                const raw = row[col.key];
                const val = typeof raw === 'string' ? raw : '';
                return (
                  <div key={col.key}>
                    <dt className="text-xs text-black/[0.45]">{col.label}</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-black/[0.88]">
                      {val || '—'}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>

          <section className="space-y-3 pt-5">
            <h3 className="text-xs font-semibold text-black/[0.88]">Booking fields</h3>
            <dl className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
              {coreCols.map((col) => {
                const raw = row[col.key];
                const val = typeof raw === 'string' ? raw : '';
                return (
                  <div key={col.key} className={col.key === 'serviceName' ? 'sm:col-span-2' : ''}>
                    <dt className="text-xs text-black/[0.45]">{col.label}</dt>
                    <dd
                      className={`mt-0.5 break-words text-sm text-black/[0.88] ${
                        MONO_KEYS.has(col.key) ? 'font-mono text-xs tabular-nums' : ''
                      }`}
                    >
                      {val || '—'}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        </div>
      </aside>
    </div>
  );
}
