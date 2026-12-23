import { X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';

interface CustomColumnModalProps {
  open: boolean;
  onClose: () => void;
  onAdd: (name: string, options: string[]) => void;
}

export function CustomColumnModal({ open, onClose, onAdd }: CustomColumnModalProps) {
  const [name, setName] = useState('');
  const [optionsText, setOptionsText] = useState('');

  useEffect(() => {
    if (!open) return;
    setName('');
    setOptionsText('');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const opts = optionsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    onAdd(trimmed, opts);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111f36]/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="custom-col-title"
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="custom-col-title" className="text-lg font-semibold text-[#18243a]">
              Add custom audit column
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Leave options empty for free text, or separate dropdown choices with commas.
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
          <div>
            <label htmlFor="custom-col-name" className="mb-1.5 block text-xs font-medium text-slate-600">
              Column name
            </label>
            <input
              id="custom-col-name"
              type="text"
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Verified reason"
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-[#18243a] focus:border-[#16675b] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="custom-col-opts" className="mb-1.5 block text-xs font-medium text-slate-600">
              Dropdown options
            </label>
            <input
              id="custom-col-opts"
              type="text"
              value={optionsText}
              onChange={(e) => setOptionsText(e.target.value)}
              placeholder="e.g. Approved, Rejected, Escalated, Pending"
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-[#18243a] focus:border-[#16675b] focus:outline-none"
            />
            <p className="mt-1.5 text-xs text-slate-400">
              Dropdown selections automatically highlight cells for quick scanning.
            </p>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            Close
          </button>
          <button
            type="submit"
            disabled={!name.trim()}
            className="h-9 whitespace-nowrap rounded-lg bg-[#16675b] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#115249] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Add column
          </button>
        </div>
      </form>
    </div>
  );
}
