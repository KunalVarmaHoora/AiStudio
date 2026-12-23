import { Check, Copy, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  AUDIT_STATUSES,
  formatHeaderLabel,
  formatINR,
  getVisibleColumns,
  HEADERS,
  parseAmount,
} from '../data/auditData';
import type { AuditEntry, AuditView, CustomColumn } from '../types/audit';

interface RecordDetailDrawerProps {
  row: string[] | null;
  view: AuditView;
  entry: AuditEntry;
  customCols: CustomColumn[];
  onClose: () => void;
  onUpdateAudit: (bookingId: string, key: string, value: string) => void;
}

export function RecordDetailDrawer({
  row,
  view,
  entry,
  customCols,
  onClose,
  onUpdateAudit,
}: RecordDetailDrawerProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!row) return;
    setCopied(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [row, onClose]);

  if (!row) return null;

  const bookingId = row[0];
  const visibleCols = getVisibleColumns(view);
  const coreCols = visibleCols.filter((i) => i < 13 && i !== 0);
  const noteCols = visibleCols.filter((i) => i >= 23);

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(bookingId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API may be blocked in restricted contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111f36]/40"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Booking audit details"
        className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div className="min-w-0">
            <p className="text-xs text-slate-500">
              {view} cancellation · {row[8] || 'Unspecified city'} · {formatINR(parseAmount(row))}
            </p>
            <div className="mt-1 flex items-center gap-2">
              <h2 className="truncate font-mono text-sm font-semibold text-[#18243a]">
                {bookingId}
              </h2>
              <button
                type="button"
                onClick={handleCopyId}
                aria-label="Copy booking ID"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#1677ff]" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="audit-scroll flex-1 overflow-y-auto px-6 py-5">
          <section className="space-y-3 border-b border-slate-100 pb-5">
            <h3 className="text-xs font-semibold text-[#18243a]">Audit decision</h3>
            <div className="grid gap-3">
              <label className="grid gap-1 text-xs font-medium text-slate-500">
                Audit status
                <select
                  value={entry.status || 'Not reviewed'}
                  onChange={(e) => onUpdateAudit(bookingId, 'status', e.target.value)}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-[#18243a]"
                >
                  {AUDIT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-1 text-xs font-medium text-slate-500">
                Remarks
                <textarea
                  value={entry.remarks || ''}
                  onChange={(e) => onUpdateAudit(bookingId, 'remarks', e.target.value)}
                  placeholder="Add audit remarks"
                  rows={3}
                  className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-[#18243a]"
                />
              </label>

              {customCols.map((col) => (
                <label key={col.key} className="grid gap-1 text-xs font-medium text-slate-500">
                  {col.name}
                  {col.opts.length > 0 ? (
                    <select
                      value={entry[col.key] || ''}
                      onChange={(e) => onUpdateAudit(bookingId, col.key, e.target.value)}
                      className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-[#18243a]"
                    >
                      <option value="">Select option</option>
                      {col.opts.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={entry[col.key] || ''}
                      onChange={(e) => onUpdateAudit(bookingId, col.key, e.target.value)}
                      placeholder={`Add ${col.name}`}
                      className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-[#18243a]"
                    />
                  )}
                </label>
              ))}
            </div>
          </section>

          <section className="space-y-3 border-b border-slate-100 py-5">
            <h3 className="text-xs font-semibold text-[#18243a]">{view} cancellation notes</h3>
            <dl className="space-y-3">
              {noteCols.map((idx) => (
                <div key={idx}>
                  <dt className="text-xs text-slate-400">{formatHeaderLabel(HEADERS[idx])}</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-[#18243a]">
                    {row[idx] || '—'}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="space-y-3 pt-5">
            <h3 className="text-xs font-semibold text-[#18243a]">Booking fields</h3>
            <dl className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
              {coreCols.map((idx) => (
                <div key={idx} className={idx === 10 ? 'sm:col-span-2' : ''}>
                  <dt className="text-xs text-slate-400">{HEADERS[idx]}</dt>
                  <dd
                    className={`mt-0.5 break-words text-sm text-[#18243a] ${
                      idx === 2 || idx === 3 || idx === 4 || idx === 7 || idx === 11
                        ? 'font-mono text-xs tabular-nums'
                        : ''
                    }`}
                  >
                    {row[idx] || '—'}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </aside>
    </div>
  );
}
