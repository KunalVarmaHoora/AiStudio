import { Upload, X } from 'lucide-react';
import { type ChangeEvent, useEffect, useState } from 'react';
import type { ImportMode, ImportSummary } from '../types/audit';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (rawText: string, mode: ImportMode) => ImportSummary;
}

export function ImportModal({ open, onClose, onImport }: ImportModalProps) {
  const [paste, setPaste] = useState('');
  const [mode, setMode] = useState<ImportMode>('append');
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    setPaste(content);
    setSummary(null);
  };

  const handleSubmit = () => {
    try {
      const result = onImport(paste, mode);
      setSummary(result);
    } catch (err) {
      setSummary({
        total: 0,
        skipped: 0,
        missingColumns: [],
        error: err instanceof Error ? err.message : 'Unable to parse imported data.',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111f36]/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-modal-title"
        className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="import-modal-title" className="text-lg font-semibold text-[#18243a]">
              Import booking data
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Paste Google Sheets data with its header row, or select a CSV / TSV file.{' '}
              <span className="font-mono text-xs text-slate-700">BookingId</span> and{' '}
              <span className="font-mono text-xs text-slate-700">booking status</span> are required.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-4 py-3 text-sm text-slate-600 transition-colors hover:border-[#16675b] hover:bg-[#f2f9f7]">
            <span className="flex items-center gap-2.5">
              <Upload className="h-4 w-4 text-[#16675b]" aria-hidden="true" />
              <span>Choose a .csv, .tsv, or .txt file</span>
            </span>
            <span className="text-xs font-medium text-[#16675b]">Browse</span>
            <input
              type="file"
              accept=".csv,.tsv,.txt"
              onChange={handleFile}
              className="sr-only"
            />
          </label>

          <div>
            <label htmlFor="import-paste" className="mb-1.5 block text-xs font-medium text-slate-600">
              Or paste rows directly
            </label>
            <textarea
              id="import-paste"
              value={paste}
              onChange={(e) => {
                setPaste(e.target.value);
                setSummary(null);
              }}
              placeholder="Paste CSV or TSV data with header row here..."
              className="h-44 w-full resize-y rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs text-[#18243a] placeholder:font-sans placeholder:text-slate-400 focus:border-[#16675b] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <label htmlFor="import-mode" className="text-xs font-medium text-slate-600">
                Mode
              </label>
              <select
                id="import-mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as ImportMode)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-[#18243a]"
              >
                <option value="append">Append new IDs</option>
                <option value="update">Update existing + add new</option>
                <option value="replace">Replace dataset</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                className="h-9 whitespace-nowrap rounded-lg bg-[#16675b] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#115249]"
              >
                Import
              </button>
            </div>
          </div>

          {summary && (
            <div
              className={`rounded-lg px-4 py-3 text-sm ${
                summary.error
                  ? 'border border-red-200 bg-red-50 text-red-800'
                  : 'border border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              {summary.error ? (
                <p>{summary.error}</p>
              ) : (
                <p className="leading-relaxed">
                  <span className="font-semibold tabular-nums">{summary.total}</span> unique records ·{' '}
                  <span className="font-semibold tabular-nums">{summary.skipped}</span> skipped.
                  <br />
                  <span className="text-xs text-emerald-800/90">
                    Missing source columns:{' '}
                    {summary.missingColumns.length > 0 ? summary.missingColumns.join(', ') : 'none'}.
                  </span>
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
