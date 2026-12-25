import { X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import type { CustomColumn, CustomColumnScope, CustomColumnType } from '../types/audit';

interface CustomColumnModalProps {
  open: boolean;
  editingColumn?: CustomColumn | null;
  onClose: () => void;
  onSave: (payload: {
    key?: string;
    name: string;
    columnType: CustomColumnType;
    opts: string[];
    scope: CustomColumnScope;
  }) => Promise<void>;
}

const COLUMN_TYPES: Array<{ value: CustomColumnType; label: string }> = [
  { value: 'text', label: 'Text' },
  { value: 'long_text', label: 'Long Text' },
  { value: 'number', label: 'Number' },
  { value: 'date', label: 'Date' },
  { value: 'dropdown', label: 'Dropdown' },
  { value: 'boolean', label: 'Boolean / Checkbox' },
];

const SCOPES: Array<{ value: CustomColumnScope; label: string }> = [
  { value: 'all', label: 'Shared Workspace (All Categories)' },
  { value: 'Partner', label: 'Partner Only' },
  { value: 'Customer', label: 'Customer Only' },
  { value: 'Hoora', label: 'Hoora Only' },
];

export function CustomColumnModal({
  open,
  editingColumn,
  onClose,
  onSave,
}: CustomColumnModalProps) {
  const [name, setName] = useState('');
  const [columnType, setColumnType] = useState<CustomColumnType>('text');
  const [optionsText, setOptionsText] = useState('');
  const [scope, setScope] = useState<CustomColumnScope>('all');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editingColumn) {
      setName(editingColumn.name);
      setColumnType(editingColumn.columnType || (editingColumn.opts.length > 0 ? 'dropdown' : 'text'));
      setOptionsText((editingColumn.opts || []).join(', '));
      setScope(editingColumn.scope || 'all');
    } else {
      setName('');
      setColumnType('text');
      setOptionsText('');
      setScope('all');
    }
    setError('');
    setSubmitting(false);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, editingColumn, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const opts =
      columnType === 'dropdown'
        ? optionsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

    if (columnType === 'dropdown' && opts.length === 0) {
      setError('Please enter at least one comma-separated option for Dropdown type.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      await onSave({
        key: editingColumn?.key,
        name: trimmed,
        columnType,
        opts,
        scope,
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save custom column.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111f36]/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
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
              {editingColumn ? 'Edit custom audit column' : 'Add custom audit column'}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Custom audit columns are stored permanently and never overwritten by sync.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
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
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Verified reason"
              className="ant-control w-full px-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="custom-col-type" className="mb-1.5 block text-xs font-medium text-slate-600">
                Data type
              </label>
              <select
                id="custom-col-type"
                value={columnType}
                onChange={(e) => setColumnType(e.target.value as CustomColumnType)}
                className="ant-control w-full px-3 text-sm"
              >
                {COLUMN_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="custom-col-scope" className="mb-1.5 block text-xs font-medium text-slate-600">
                Audit scope
              </label>
              <select
                id="custom-col-scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as CustomColumnScope)}
                className="ant-control w-full px-3 text-sm"
              >
                {SCOPES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {columnType === 'dropdown' && (
            <div>
              <label htmlFor="custom-col-opts" className="mb-1.5 block text-xs font-medium text-black/[0.65]">
                Dropdown options (comma separated)
              </label>
              <input
                id="custom-col-opts"
                type="text"
                required
                value={optionsText}
                onChange={(e) => setOptionsText(e.target.value)}
                placeholder="e.g. Approved, Rejected, Escalated, Pending"
                className="ant-control w-full px-3 text-sm"
              />
              <p className="mt-1.5 text-xs text-slate-400">
                Dropdown selections automatically highlight cells for quick scanning.
              </p>
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            Close
          </button>
          <button
            type="submit"
            disabled={!name.trim() || submitting}
            className="h-9 whitespace-nowrap rounded-[6px] bg-[#1677ff] px-4 text-sm font-medium text-white transition-colors hover:bg-[#4096ff] disabled:cursor-not-allowed disabled:bg-black/[0.04] disabled:text-black/[0.25]"
          >
            {submitting ? 'Saving…' : editingColumn ? 'Save changes' : 'Add column'}
          </button>
        </div>
      </form>
    </div>
  );
}
