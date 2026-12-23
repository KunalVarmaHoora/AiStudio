import { HEADERS } from '../data/auditData';
import type { AuditEntry, CustomColumn, ImportMode, ImportSummary } from '../types/audit';

export function parseDelimitedText(input: string): string[][] {
  if (!input.trim()) return [];
  const firstLine = input.split('\n')[0] ?? '';
  const sep = firstLine.includes('\t') ? '\t' : ',';
  const out: string[][] = [[]];
  let value = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '"') {
      if (inQuotes && input[i + 1] === '"') {
        value += '"';
        i++;
      } else if (inQuotes || !value) {
        inQuotes = !inQuotes;
      } else {
        value += ch;
      }
    } else if (!inQuotes && (ch === sep || ch === '\n')) {
      out[out.length - 1].push(value);
      value = '';
      if (ch === '\n') out.push([]);
    } else if (ch !== '\r' || inQuotes) {
      value += ch;
    }
  }
  if (inQuotes) {
    throw new Error('Unclosed quote in pasted data.');
  }
  out[out.length - 1].push(value);
  return out.filter((row) => row.some((cell) => cell.trim() !== ''));
}

export function mergeImportedRows(
  rawText: string,
  currentRows: string[][],
  mode: ImportMode,
): { rows: string[][]; summary: ImportSummary } {
  const data = parseDelimitedText(rawText);
  if (data.length === 0) {
    throw new Error('No rows found. Paste CSV or TSV data including its header row.');
  }

  const head = data.shift()!.map((x) => x.trim().replace(/^\uFEFF/, ''));
  const idx = HEADERS.map((h) => head.indexOf(h));

  if (idx[0] < 0 || idx[6] < 0) {
    throw new Error('Missing BookingId or booking status header.');
  }

  const map = new Map<string, string[]>((mode === 'replace' ? [] : currentRows).map((r) => [r[0], r]));
  let skipped = 0;

  for (const line of data) {
    const id = (line[idx[0]] ?? '').trim();
    if (!id || !line[idx[6]]) {
      skipped++;
      continue;
    }
    if (map.has(id) && mode === 'append') {
      skipped++;
      continue;
    }
    const old = map.get(id);
    const nextRow = idx.map((colIndex, i) => {
      if (i === 28 || (i >= 13 && i < 23)) return '';
      if (colIndex < 0) return old?.[i] ?? '';
      return line[colIndex] ?? '';
    });
    nextRow[0] = id;
    map.set(id, nextRow);
  }

  const missingColumns = HEADERS.filter((_, i) => (i < 13 || i >= 23) && i !== 28 && idx[i] < 0);
  const rows = [...map.values()];

  return {
    rows,
    summary: {
      total: rows.length,
      skipped,
      missingColumns,
    },
  };
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '')
    .replace(/^[=+@-]/, "'$&")
    .replace(/"/g, '""');
  return `"${str}"`;
}

export function exportAuditCsv(
  rows: string[][],
  audit: Record<string, AuditEntry>,
  cols: CustomColumn[],
  filename = 'booking-audit.csv',
): void {
  const keepIndex = (i: number) => (i < 13 || i >= 23) && i !== 28;
  const headerRow = [
    ...HEADERS.filter((_, i) => keepIndex(i)),
    'Audit status',
    'Remarks',
    ...cols.map((c) => c.name),
  ];
  const keys = ['status', 'remarks', ...cols.map((c) => c.key)];

  const lines = [
    headerRow,
    ...rows.map((r) => [
      ...r.filter((_, i) => keepIndex(i)),
      ...keys.map((k) => audit[r[0]]?.[k] ?? ''),
    ]),
  ].map((row) => row.map(escapeCsvCell).join(','));

  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
