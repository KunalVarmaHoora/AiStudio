export type AuditView = 'Partner' | 'Customer' | 'Hoora';
export type PageView = AuditView | 'DataSources';
export type UserRole = 'admin' | 'user';
export type SourceType = 'csv' | 'json' | 'api';
export type AuthHeaderName = 'x-api-key' | 'x-metabase-session' | 'authorization';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: UserRole;
}

export interface CustomColumn {
  key: string;
  name: string;
  opts: string[];
}

export interface BookingRecord {
  bookingId: string;
  bookingType: string;
  createdDate: string;
  bookingTime: string;
  timelogCreatedAt: string;
  medium: string;
  status: string;
  customerId: string;
  city: string;
  quadrantName: string;
  serviceName: string;
  serviceAmount: string;
  rescheduled: string;
  partnerNote: string;
  partnerComment: string;
  partnerCreatedBy: string;
  partnerCreatedAt: string;
  partnerSource: string;
  customerNote: string;
  customerComment: string;
  customerCreatedAt: string;
  customerCreatedBy: string;
  customerSource: string;
  hooraNote: string;
  hooraComment: string;
  hooraCreatedBy: string;
  hooraCreatedAt: string;
  hooraSource: string;
  auditStatus: string;
  remarks: string;
  customValues: Record<string, string>;
  auditUpdatedBy: string;
  auditUpdatedAt: string;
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

export interface FilterOptions {
  cities: string[];
  bookingTypes: string[];
  mediums: string[];
  statuses: string[];
}

export interface BookingsResponse {
  items: BookingRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filterOptions: FilterOptions;
  cacheHit: boolean;
}

export interface ChartBucket {
  label: string;
  count: number;
}

export interface SummaryResponse {
  navCounts: Record<AuditView, number>;
  kpis: {
    totalBookings: number;
    cancelledBookings: number;
    cancelledValue: number;
    auditCompleted: number;
    pendingAudit: number;
    cancellationShare: number | null;
    partnerNotes: number;
    customerNotes: number;
    hooraNotes: number;
  };
  charts: {
    byDate: ChartBucket[];
    byCity: ChartBucket[];
    byService: ChartBucket[];
  };
  cacheHit: boolean;
}

export interface DataSourceConfig {
  sourceType: SourceType;
  url: string;
  httpMethod: 'GET' | 'POST';
  authHeaderName: AuthHeaderName;
  hasApiKey: boolean;
  columnMapping: Record<string, string>;
  isEnabled: boolean;
  isPaused: boolean;
  syncIntervalMinutes: number;
  lastSyncedAt: string | null;
  lastSyncStatus: string;
  lastSyncMessage: string;
  lastSyncInserted: number;
  lastSyncUpdated: number;
  lastSyncSkipped: number;
  nextSyncAt: string | null;
  updatedAt: string;
}

export interface CanonicalField {
  key: string;
  label: string;
  required: boolean;
}
