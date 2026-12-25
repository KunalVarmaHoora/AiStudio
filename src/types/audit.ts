export type AuditView = 'Partner' | 'Customer' | 'Hoora';
export type PageView = 'Dashboard' | AuditView | 'Unmapped' | 'DataSources' | 'UserManagement';
export type CustomColumnType = 'text' | 'long_text' | 'number' | 'date' | 'dropdown' | 'boolean';
export type CustomColumnScope = 'all' | AuditView;
export type CancellationCategory = AuditView | 'Unmapped';
export type UserRole = 'admin' | 'user';
export type UserAccountStatus = 'active' | 'inactive';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: UserAccountStatus;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface LocalUserRecord extends AuthUser {
  passwordHash: string;
  sessionVersion: number;
  updatedAt: string;
}

export interface AuthSession {
  token: string;
  userId: string;
  sessionVersion: number;
  rememberMe: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface CustomColumn {
  key: string;
  name: string;
  columnType: CustomColumnType;
  opts: string[];
  scope: CustomColumnScope;
  createdBy?: string;
  createdAt?: string;
}

export interface AuditHistoryEntry {
  id: number;
  bookingId: string;
  changedField: string;
  previousValue: string;
  newValue: string;
  actionType: string;
  createdAt: string;
  createdAtIst: string;
  updatedBy?: string;
}

export interface BookingRecord {
  bookingId: string;
  bookingType: string;
  createdDate: string;
  createdAtUtc: string;
  createdAtIst: string;
  createdDateIst: string;
  dateParseFlag: string;
  bookingTime: string;
  bookingTimeIst: string;
  timelogCreatedAt: string;
  timelogCreatedAtIst: string;
  medium: string;
  status: string;
  isCancelled: boolean;
  customerId: string;
  customerName: string;
  customerNumber: string;
  partnerId: string;
  partnerName: string;
  city: string;
  quadrantName: string;
  serviceName: string;
  serviceAmount: string;
  serviceAmountNum: number;
  rescheduled: string;
  cancellationCategory: CancellationCategory;
  effectiveCategory: CancellationCategory;
  classificationOverride: '' | AuditView;
  classificationOverrideReason: string;
  classificationStatus: string;
  classificationReason: string;
  cancellationSource: string;
  cancellationReason: string;
  cancellationComment: string;
  cancelledBy: string;
  cancelledAt: string;
  cancelledAtIst: string;
  sourceNoteGroup: string;
  partnerNote: string;
  partnerComment: string;
  partnerCreatedBy: string;
  partnerCreatedAt: string;
  partnerSource: string;
  partnerEvidence: string;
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
  extraFields: Record<string, string>;
  syncedAt: string;
  syncedAtIst: string;
  auditStatus: string;
  auditRemarks: string;
  customValues: Record<string, string>;
  auditUpdatedAt: string;
  auditUpdatedAtIst: string;
  auditUpdatedBy?: string;
  auditVersion: number;
}

export interface AuditFilters {
  city: string;
  service: string;
  bookingType: string;
  medium: string;
  bookingStatus: string;
  status: string;
  cancellationSource: string;
  from: string;
  to: string;
  cancelledFrom: string;
  cancelledTo: string;
  q: string;
}

export interface FilterOptions {
  cities: string[];
  services: string[];
  bookingTypes: string[];
  mediums: string[];
  bookingStatuses: string[];
  cancellationSources: string[];
  statuses: string[];
}

export interface BookingsResponse {
  items: BookingRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filterOptions: FilterOptions;
}

export interface ChartBucket {
  label: string;
  count: number;
}

export interface SummaryResponse {
  navCounts: {
    Dashboard: number;
    Partner: number;
    Customer: number;
    Hoora: number;
    Unmapped: number;
  };
  kpis: {
    totalBookings: number;
    cancelledBookings: number;
    cancelledValue: number;
    auditCompleted: number;
    pendingAudit: number;
    cancellationShare: number | null;
    partnerCount: number;
    customerCount: number;
    hooraCount: number;
    unmappedCount: number;
  };
  reconciliation: {
    totalUniqueCancelled: number;
    partnerCount: number;
    customerCount: number;
    hooraCount: number;
    unmappedCount: number;
    sumOfCategories: number;
    reconciled: boolean;
    overlapCount: number;
  };
  charts: {
    byDate: ChartBucket[];
    byCity: ChartBucket[];
    byService: ChartBucket[];
  };
}

export type MappingTargetKey =
  | 'bookingId'
  | 'createdDate'
  | 'bookingType'
  | 'bookingTime'
  | 'timelogCreatedAt'
  | 'medium'
  | 'status'
  | 'customerId'
  | 'customerName'
  | 'customerNumber'
  | 'partnerId'
  | 'partnerName'
  | 'city'
  | 'quadrantName'
  | 'serviceName'
  | 'serviceAmount'
  | 'rescheduled'
  | 'partnerSource'
  | 'partnerNote'
  | 'partnerComment'
  | 'partnerCreatedBy'
  | 'partnerCreatedAt'
  | 'partnerEvidence'
  | 'customerSource'
  | 'customerNote'
  | 'customerComment'
  | 'customerCreatedBy'
  | 'customerCreatedAt'
  | 'hooraSource'
  | 'hooraNote'
  | 'hooraComment'
  | 'hooraCreatedBy'
  | 'hooraCreatedAt'
  | 'cancellationSource'
  | 'cancellationReason'
  | 'cancellationComment'
  | 'cancelledBy'
  | 'cancelledAt';

export type ColumnMapping = Partial<Record<MappingTargetKey, string>>;

export interface DetectedFieldInfo {
  field: string;
  type: 'string' | 'number' | 'boolean' | 'date' | 'array' | 'object' | 'empty';
  nonNullCount: number;
  samplePreview: string;
  mappedTo: MappingTargetKey | null;
  ambiguous: boolean;
}

export interface SyncRunSummary {
  fetched: number;
  inserted: number;
  updated: number;
  skipped: number;
  duplicatesInBatch: number;
  conflicts: number;
  emptyResponse: boolean;
  missingRequired: string[];
  ambiguousFields: string[];
}

export interface MetabaseConfig {
  url: string;
  format: 'json' | 'csv';
  connected: boolean;
  mapping: ColumnMapping;
  detectedFields: DetectedFieldInfo[];
  autoSyncEnabled: boolean;
  syncPaused: boolean;
  autoSyncIntervalMs: number;
  lastSyncAt: string | null;
  nextScheduledSyncAt: string | null;
  lastSyncStatus: 'idle' | 'syncing' | 'success' | 'error';
  lastSyncError: string | null;
  lastSyncSummary: SyncRunSummary | null;
  fetchMode: 'direct' | 'proxy' | null;
}
