import { Check, Copy, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  AUDIT_STATUSES,
  BASE_COLUMNS,
  formatAmountString,
  formatINR,
} from '../data/auditData';
import { api } from '../lib/api';
import type {
  AuditHistoryEntry,
  AuditView,
  BookingRecord,
  CustomColumn,
} from '../types/audit';
import type { AuditPatch } from './AuditTable';

interface RecordDetailDrawerProps {
  row: BookingRecord | null;
  view: 'Dashboard' | AuditView | 'Unmapped';
  customCols: CustomColumn[];
  isAdmin: boolean;
  onClose: () => void;
  onUpdateAudit: (bookingId: string, patch: AuditPatch) => Promise<boolean>;
  onClassificationUpdated: () => void;
}

const MONO_KEYS = new Set([
  'createdAtIst',
  'bookingTimeIst',
  'timelogCreatedAtIst',
  'customerId',
  'serviceAmount',
]);

export function RecordDetailDrawer({
  row,
  view,
  customCols,
  isAdmin,
  onClose,
  onUpdateAudit,
  onClassificationUpdated,
}: RecordDetailDrawerProps) {
  const [copied, setCopied] = useState(false);
  const [auditStatus, setAuditStatus] = useState('Not reviewed');
  const [auditRemarks, setAuditRemarks] = useState('');
  const [statusRemarks, setStatusRemarks] = useState('');
  const [generalRemarks, setGeneralRemarks] = useState('');
  const [customDraft, setCustomDraft] = useState<Record<string, string>>({});

  const [savingAudit, setSavingAudit] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showUnsavedPrompt, setShowUnsavedPrompt] = useState(false);

  const [overrideCategory, setOverrideCategory] = useState<'' | AuditView>('');
  const [overrideReason, setOverrideReason] = useState('');
  const [savingOverride, setSavingOverride] = useState(false);

  const [history, setHistory] = useState<AuditHistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadHistory = useCallback(async (bookingId: string) => {
    setLoadingHistory(true);
    try {
      const res = await api.getBookingHistory(bookingId);
      setHistory(res.history);
    } catch {
      setHistory([]);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    if (!row) return;
    setCopied(false);
    setAuditStatus(row.auditStatus || 'Not reviewed');
    setAuditRemarks(row.auditRemarks || '');
    setStatusRemarks(row.statusRemarks || '');
    setGeneralRemarks(row.generalRemarks || '');
    setCustomDraft({ ...(row.customValues || {}) });
    setOverrideCategory(row.classificationOverride || '');
    setOverrideReason(row.classificationOverrideReason || '');
    setSaveMessage(null);
    setShowUnsavedPrompt(false);
    void loadHistory(row.bookingId);
  }, [row, loadHistory]);

  const isDirty = Boolean(
    row &&
      (auditStatus !== (row.auditStatus || 'Not reviewed') ||
        auditRemarks !== (row.auditRemarks || '') ||
        statusRemarks !== (row.statusRemarks || '') ||
        generalRemarks !== (row.generalRemarks || '') ||
        customCols.some((c) => (customDraft[c.key] || '') !== (row.customValues?.[c.key] || ''))),
  );

  const attemptClose = useCallback(() => {
    if (isDirty) {
      setShowUnsavedPrompt(true);
    } else {
      onClose();
    }
  }, [isDirty, onClose]);

  useEffect(() => {
    if (!row) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') attemptClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [row, attemptClose]);

  if (!row) return null;

  const bookingId = row.bookingId;
  const coreCols = BASE_COLUMNS.filter((c) => c.key !== 'bookingId');
  const scopedCustomCols = customCols.filter(
    (c) => c.scope === 'all' || view === 'Dashboard' || view === 'Unmapped' || c.scope === view,
  );

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(bookingId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API may be blocked in restricted contexts
    }
  };

  const handleSaveAudit = async () => {
    setSavingAudit(true);
    setSaveMessage(null);
    const customValuesPatch: Record<string, string> = {};
    for (const col of scopedCustomCols) {
      const nextVal = customDraft[col.key] ?? '';
      const prevVal = row.customValues?.[col.key] ?? '';
      if (nextVal !== prevVal) {
        customValuesPatch[col.key] = nextVal;
      }
    }

    const ok = await onUpdateAudit(bookingId, {
      auditStatus,
      auditRemarks,
      statusRemarks,
      generalRemarks,
      customValues: Object.keys(customValuesPatch).length > 0 ? customValuesPatch : undefined,
      expectedVersion: row.auditVersion,
    });
    setSavingAudit(false);

    if (ok) {
      setSaveMessage({ type: 'ok', text: 'Audit changes saved to database.' });
      setShowUnsavedPrompt(false);
      await loadHistory(bookingId);
    } else {
      setSaveMessage({ type: 'err', text: 'Failed to save changes. Your draft is preserved.' });
    }
  };

  const handleSaveClassification = async () => {
    if (!isAdmin) return;
    setSavingOverride(true);
    setSaveMessage(null);
    try {
      await api.updateClassification(bookingId, {
        category: overrideCategory,
        reason: overrideReason,
      });
      setSaveMessage({ type: 'ok', text: 'Classification verification saved.' });
      onClassificationUpdated();
      await loadHistory(bookingId);
    } catch (err: unknown) {
      setSaveMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update classification.',
      });
    } finally {
      setSavingOverride(false);
    }
  };

  const extraEntries = Object.entries(row.extraFields || {}).filter(
    ([, v]) => v !== '' && v !== 'null',
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      onClick={(e) => {
        if (e.target === e.currentTarget) attemptClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Booking audit details"
        className="flex h-full w-full max-w-xl flex-col border-l border-[#f0f0f0] bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#f0f0f0] px-6 py-5">
          <div className="min-w-0">
            <p className="text-xs text-black/[0.45]">
              {row.effectiveCategory} cancellation · {row.city || 'Unspecified city'} ·{' '}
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
            onClick={attemptClose}
            aria-label="Close details"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] text-black/[0.45] transition-colors hover:bg-[#f5f5f5] hover:text-black/[0.88]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {showUnsavedPrompt && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ffe58f] bg-[#fffbe6] px-6 py-3 text-[12px] text-[#ad6800]">
            <span>You have unsaved audit edits.</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowUnsavedPrompt(false)}
                className="rounded-[4px] border border-[#d9d9d9] bg-white px-2.5 py-1 text-[12px] text-black/[0.75]"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-[4px] bg-[#ff4d4f] px-2.5 py-1 text-[12px] font-medium text-white"
              >
                Discard & close
              </button>
            </div>
          </div>
        )}

        <div className="audit-scroll flex-1 overflow-y-auto px-6 py-5">
          {saveMessage && (
            <div
              role="status"
              className={`mb-4 rounded-[6px] border px-3 py-2 text-[12px] ${
                saveMessage.type === 'ok'
                  ? 'border-[#b7eb8f] bg-[#f6ffed] text-[#237804]'
                  : 'border-[#ffccc7] bg-[#fff2f0] text-[#cf1322]'
              }`}
            >
              {saveMessage.text}
            </div>
          )}

          <section className="space-y-3 border-b border-[#f0f0f0] pb-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-black/[0.88]">Audit decision</h3>
              {isDirty && (
                <span className="text-[11px] font-medium text-[#d46b08]">Unsaved changes</span>
              )}
            </div>

            <div className="grid gap-3">
              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                Audit status
                <select
                  value={auditStatus}
                  onChange={(e) => setAuditStatus(e.target.value)}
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
                Audit remarks
                <textarea
                  value={auditRemarks}
                  onChange={(e) => setAuditRemarks(e.target.value)}
                  placeholder="Add audit remarks"
                  rows={2}
                  className="w-full resize-y rounded-[6px] border border-[#d9d9d9] bg-white px-3 py-2 text-sm font-normal text-black/[0.88] transition-colors hover:border-[#4096ff] focus:border-[#1677ff] focus:shadow-[0_0_0_2px_rgba(5,145,255,0.12)] focus:outline-none"
                />
              </label>

              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                Status remarks
                <textarea
                  value={statusRemarks}
                  onChange={(e) => setStatusRemarks(e.target.value)}
                  placeholder="Add status remarks"
                  rows={2}
                  className="w-full resize-y rounded-[6px] border border-[#d9d9d9] bg-white px-3 py-2 text-sm font-normal text-black/[0.88] transition-colors hover:border-[#4096ff] focus:border-[#1677ff] focus:shadow-[0_0_0_2px_rgba(5,145,255,0.12)] focus:outline-none"
                />
              </label>

              <label className="grid gap-1 text-xs font-medium text-black/[0.65]">
                General remarks
                <textarea
                  value={generalRemarks}
                  onChange={(e) => setGeneralRemarks(e.target.value)}
                  placeholder="Add general remarks"
                  rows={2}
                  className="w-full resize-y rounded-[6px] border border-[#d9d9d9] bg-white px-3 py-2 text-sm font-normal text-black/[0.88] transition-colors hover:border-[#4096ff] focus:border-[#1677ff] focus:shadow-[0_0_0_2px_rgba(5,145,255,0.12)] focus:outline-none"
                />
              </label>

              {scopedCustomCols.map((col) => {
                const opts = Array.isArray(col.opts) ? col.opts : [];
                const currentVal = customDraft[col.key] ?? '';
                if (col.columnType === 'boolean') {
                  return (
                    <label
                      key={col.key}
                      className="flex items-center justify-between rounded-[6px] border border-[#f0f0f0] px-3 py-2 text-xs font-medium text-black/[0.75]"
                    >
                      <span>{col.name}</span>
                      <input
                        type="checkbox"
                        checked={currentVal === 'true'}
                        onChange={(e) =>
                          setCustomDraft((prev) => ({
                            ...prev,
                            [col.key]: e.target.checked ? 'true' : 'false',
                          }))
                        }
                        className="h-4 w-4 accent-[#1677ff]"
                      />
                    </label>
                  );
                }
                return (
                  <label key={col.key} className="grid gap-1 text-xs font-medium text-black/[0.65]">
                    {col.name}
                    {col.columnType === 'dropdown' && opts.length > 0 ? (
                      <select
                        value={currentVal}
                        onChange={(e) =>
                          setCustomDraft((prev) => ({ ...prev, [col.key]: e.target.value }))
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
                    ) : col.columnType === 'long_text' ? (
                      <textarea
                        value={currentVal}
                        rows={2}
                        onChange={(e) =>
                          setCustomDraft((prev) => ({ ...prev, [col.key]: e.target.value }))
                        }
                        placeholder={`Add ${col.name}`}
                        className="w-full resize-y rounded-[6px] border border-[#d9d9d9] bg-white px-3 py-2 text-sm font-normal text-black/[0.88] transition-colors hover:border-[#4096ff] focus:border-[#1677ff] focus:outline-none"
                      />
                    ) : (
                      <input
                        type={
                          col.columnType === 'number'
                            ? 'number'
                            : col.columnType === 'date'
                              ? 'date'
                              : 'text'
                        }
                        step={col.columnType === 'number' ? 'any' : undefined}
                        value={currentVal}
                        onChange={(e) =>
                          setCustomDraft((prev) => ({ ...prev, [col.key]: e.target.value }))
                        }
                        placeholder={`Add ${col.name}`}
                        className="ant-control h-9 px-3 text-sm font-normal"
                      />
                    )}
                  </label>
                );
              })}

              <div className="flex items-center justify-between gap-2 pt-1">
                {row.auditUpdatedAt ? (
                  <p className="text-[11px] text-black/[0.45]">
                    Last updated {row.auditUpdatedAtIst || row.auditUpdatedAt}
                    {row.auditUpdatedByName || row.auditUpdatedBy
                      ? ` by ${row.auditUpdatedByName || row.auditUpdatedBy}`
                      : ''}
                  </p>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  disabled={!isDirty || savingAudit}
                  onClick={() => void handleSaveAudit()}
                  className="h-9 whitespace-nowrap rounded-[6px] bg-[#1677ff] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[#4096ff] disabled:cursor-not-allowed disabled:bg-black/[0.06] disabled:text-black/[0.3]"
                >
                  {savingAudit ? 'Saving…' : 'Save audit changes'}
                </button>
              </div>
            </div>
          </section>

          <section className="space-y-3 border-b border-[#f0f0f0] py-5">
            <h3 className="text-xs font-semibold text-black/[0.88]">Classification & cancellation event</h3>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-black/[0.45]">Effective category</dt>
                <dd className="mt-0.5 text-sm font-semibold text-black/[0.88]">{row.effectiveCategory}</dd>
              </div>
              <div>
                <dt className="text-xs text-black/[0.45]">Actual cancellation source</dt>
                <dd className="mt-0.5 text-sm text-black/[0.88]">{row.cancellationSource || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-black/[0.45]">Note group</dt>
                <dd className="mt-0.5 text-sm capitalize text-black/[0.88]">{row.sourceNoteGroup || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-black/[0.45]">Cancelled by / at (IST)</dt>
                <dd className="mt-0.5 text-sm text-black/[0.88]">
                  {row.cancelledBy || '—'}
                  {row.cancelledAtIst ? ` · ${row.cancelledAtIst}` : ''}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-black/[0.45]">Classification rule</dt>
                <dd className="mt-0.5 text-xs text-black/[0.65]">{row.classificationReason || '—'}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-black/[0.45]">Cancellation reason</dt>
                <dd className="mt-0.5 whitespace-pre-wrap break-words text-sm text-black/[0.88]">
                  {row.cancellationReason || '—'}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-black/[0.45]">Cancellation comment</dt>
                <dd className="mt-0.5 whitespace-pre-wrap break-words text-sm text-black/[0.88]">
                  {row.cancellationComment || '—'}
                </dd>
              </div>
            </dl>

            {isAdmin && (
              <div className="mt-3 rounded-[6px] border border-[#f0f0f0] bg-[#fafafa] p-3.5">
                <div className="text-xs font-semibold text-black/[0.82]">
                  Admin classification verification
                </div>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <select
                    value={overrideCategory}
                    onChange={(e) => setOverrideCategory(e.target.value as '' | AuditView)}
                    className="ant-control h-8 px-2.5 text-xs"
                  >
                    <option value="">Use automatic source rule ({row.cancellationCategory})</option>
                    <option value="Partner">Verify as Partner</option>
                    <option value="Customer">Verify as Customer</option>
                    <option value="Hoora">Verify as Hoora</option>
                  </select>
                  <input
                    type="text"
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Verification reason"
                    className="ant-control h-8 px-2.5 text-xs"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingOverride}
                  onClick={() => void handleSaveClassification()}
                  className="mt-2 h-8 rounded-[6px] border border-[#1677ff] bg-white px-3 text-xs font-medium text-[#1677ff] hover:bg-[#e6f4ff] disabled:opacity-50"
                >
                  {savingOverride ? 'Updating…' : 'Save classification verification'}
                </button>
              </div>
            )}
          </section>

          <section className="space-y-3 border-b border-[#f0f0f0] py-5">
            <h3 className="text-xs font-semibold text-black/[0.88]">Audit history</h3>
            {loadingHistory ? (
              <div className="text-xs text-black/[0.45]">Loading history…</div>
            ) : history.length === 0 ? (
              <div className="text-xs text-black/[0.45]">No audit edits recorded yet for this booking.</div>
            ) : (
              <div className="space-y-2.5">
                {history.map((h) => (
                  <div key={h.id} className="rounded-[6px] border border-[#f0f0f0] bg-[#fafafa] px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-black/[0.85]">
                        {h.userName || h.userEmail} · {h.changedField}
                      </span>
                      <span className="text-[11px] text-black/[0.45] tabular-nums">{h.createdAtIst}</span>
                    </div>
                    <div className="mt-1 text-black/[0.65]">
                      <span className="line-through opacity-75">{h.previousValue || '—'}</span>
                      {' → '}
                      <span className="font-medium text-black/[0.88]">{h.newValue || '—'}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3 border-b border-[#f0f0f0] py-5">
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
              {row.partnerEvidence && row.partnerEvidence !== '[]' && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-black/[0.45]">Partner evidence</dt>
                  <dd className="mt-0.5 break-words text-xs font-mono text-black/[0.82]">
                    {row.partnerEvidence}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {extraEntries.length > 0 && (
            <section className="space-y-3 pt-5">
              <h3 className="text-xs font-semibold text-black/[0.88]">Preserved source fields</h3>
              <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2">
                {extraEntries.map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-[11px] text-black/[0.45]">{k}</dt>
                    <dd className="mt-0.5 break-words text-xs text-black/[0.78]">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
