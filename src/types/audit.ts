export type AuditView = 'Partner' | 'Customer' | 'Hoora';
export type PageView = 'Dashboard' | AuditView | 'Unmapped' | 'DataSources' | 'UserManagement';
export type UserRole = 'admin' | 'user';
export type SourceType = 'csv' | 'json' | 'api';
export type AuthHeaderName = 'x-api-key' | 'x-metabase-session' | 'authorization';
export type CustomColumnType = 'text' | 'long_text' | 'number' | 'date' | 'dropdown' | 'boolean';
export type CustomColumnScope = 'all' | AuditView;
export type CancellationCategory = AuditView | 'Unmapped';

export interface AuthUser {
  id: number;
  email: string;
  username?: string;
  name: string;
  role: UserRole;
  isActive?: boolean;
}

export interface UserAccount {
  id: number;
  email: string;
  username: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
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
  userId: number | null;
  userName: string;
  userEmail: string;
  changedField: string;
  previousValue: string;
  newValue: string;
  actionType: string;
  createdAt: string;
  createdAtIst: string;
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
  remarks: string;
  auditRemarks: string;
  statusRemarks: string;
  generalRemarks: string;
  customValues: Record<string, string>;
  auditUpdatedBy: string;
  auditUpdatedByName: string;
  auditUpdatedAt: string;
  auditUpdatedAtIst: string;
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
  cacheHit: boolean;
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
  cacheHit: boolean;
}

export interface DetectedFieldInfo {
  fieldPath: string;
  normalizedName: string;
  dataType: 'string' | 'number' | 'boolean' | 'date' | 'json' | 'null';
  sampleValue: string;
  nullable: boolean;
  mappedTo: string;
  ambiguousCandidates: string[];
}

export interface DataSourceConfig {
  id: number;
  name: string;
  sourceType: SourceType;
  url: string;
  httpMethod: 'GET' | 'POST';
  authHeaderName: AuthHeaderName;
  hasApiKey: boolean;
  columnMapping: Record<string, string>;
  confirmedMapping: Record<string, string>;
  mappingFlags: string[];
  detectedFields: DetectedFieldInfo[];
  isActive: boolean;
  isEnabled: boolean;
  isPaused: boolean;
  syncIntervalMinutes: number;
  lastSyncedAt: string | null;
  lastSuccessfulSyncAt: string | null;
  lastSyncStatus: string;
  lastSyncMessage: string;
  lastSyncInserted: number;
  lastSyncUpdated: number;
  lastSyncSkipped: number;
  lastSyncFlagged: number;
  nextSyncAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CanonicalField {
  key: string;
  label: string;
  required: boolean;
  category: 'core' | 'cancellation' | 'party';
}

export interface SyncFlaggedRecord {
  id: number;
  bookingId: string;
  issueType: string;
  details: string;
  resolved: boolean;
  createdAt: string;
}
