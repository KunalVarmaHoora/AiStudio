import { Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { importDatasetText, type ImportResult } from '../lib/localStore';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (result: ImportResult) => void;
}

export function ImportModal({ open, onClose, onImported }: ImportModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setBusy(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const text = await file.text();
      const result = importDatasetText(text, file.name);
      onImported(result);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to parse file.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-modal-title"
        className="w-full max-w-md rounded-[8px] border border-[#f0f0f0] bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="import-modal-title" className="text-[16px] font-semibold text-black/[0.88]">
              Upload CSV or JSON
            </h2>
            <p className="mt-1 text-[13px] text-black/[0.5]">
              Upload a Metabase CSV or JSON export. Duplicate Booking IDs are skipped and existing audit remarks are preserved.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] text-black/[0.45] hover:bg-[#f5f5f5] hover:text-black/[0.88]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-[6px] border border-[#ffccc7] bg-[#fff2f0] px-3 py-2 text-[12px] text-[#cf1322]"
          >
            {error}
          </div>
        )}

        <div className="mt-5">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.json,text/csv,application/json"
            disabled={busy}
            onChange={(e) => void handleFile(e.target.files?.[0])}
            className="hidden"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="flex w-full flex-col items-center justify-center gap-2 rounded-[8px] border-2 border-dashed border-[#d9d9d9] bg-[#fafafa] px-6 py-10 text-center transition-colors hover:border-[#1677ff] hover:bg-[#e6f4ff]/40 disabled:opacity-50"
          >
            <Upload className="h-6 w-6 text-[#1677ff]" />
            <span className="text-[14px] font-medium text-black/[0.88]">
              {busy ? 'Importing records…' : 'Choose CSV or JSON file'}
            </span>
            <span className="text-[12px] text-black/[0.45]">
              Supports standard CSV, JSON arrays, and Metabase native JSON exports
            </span>
          </button>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="ant-control h-8 px-4 text-[13px] font-medium"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
