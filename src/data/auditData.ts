import type { AuditView, BookingRecord } from '../types/audit';

export const AUDIT_STATUSES = [
  'Not reviewed',
  'Correct',
  'Incorrect',
  'Needs review',
] as const;

export const VIEWS: AuditView[] = ['Partner', 'Customer', 'Hoora'];

export interface TableColumnDef {
  key: keyof BookingRecord;
  label: string;
}

export const BASE_COLUMNS: TableColumnDef[] = [
  { key: 'bookingId', label: 'Booking ID' },
  { key: 'bookingType', label: 'Booking Type' },
  { key: 'createdAtIst', label: 'Created At (IST)' },
  { key: 'bookingTimeIst', label: 'Service Date & Time' },
  { key: 'timelogCreatedAtIst', label: 'Original Created At' },
  { key: 'medium', label: 'Medium' },
  { key: 'status', label: 'Booking Status' },
  { key: 'customerId', label: 'Customer ID' },
  { key: 'city', label: 'City' },
  { key: 'quadrantName', label: 'Quadrant' },
  { key: 'serviceName', label: 'Service Name' },
  { key: 'serviceAmount', label: 'Service Amount' },
];

export const CANCELLATION_COLUMNS: TableColumnDef[] = [
  { key: 'effectiveCategory', label: 'Category' },
  { key: 'cancellationSource', label: 'Cancellation Source' },
  { key: 'cancellationReason', label: 'Cancellation Reason' },
  { key: 'cancellationComment', label: 'Cancellation Comment' },
  { key: 'cancelledBy', label: 'Cancelled By' },
  { key: 'cancelledAtIst', label: 'Cancelled At (IST)' },
  { key: 'sourceNoteGroup', label: 'Note Group' },
];

export const GROUP_COLUMNS: Record<AuditView, TableColumnDef[]> = {
  Partner: CANCELLATION_COLUMNS,
  Customer: CANCELLATION_COLUMNS,
  Hoora: CANCELLATION_COLUMNS,
};

export function formatAmountString(raw: string): number {
  const cleaned = String(raw ?? '').replace(/[,₹$\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function formatINR(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

