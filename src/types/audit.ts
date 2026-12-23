export type AuditView = 'Partner' | 'Customer' | 'Hoora';

export type AuditStatus = 'Not reviewed' | 'Correct' | 'Incorrect' | 'Needs review';

export interface AuditEntry {
  status?: string;
  remarks?: string;
  [customKey: string]: string | undefined;
}

export interface CustomColumn {
  name: string;
  key: string;
  opts: string[];
}

export interface AuditFilters {
  city: string;
  bookingType: string;
  medium: string;
  status: string;
  from: string;
  to: string;
  q: string;
}

export type ImportMode = 'append' | 'update' | 'replace';

export interface PersistedAuditState {
  rows: string[][];
  audit: Record<string, AuditEntry>;
  cols: CustomColumn[];
  origin: string;
}

export interface ImportSummary {
  total: number;
  skipped: number;
  missingColumns: string[];
  error?: string;
}
