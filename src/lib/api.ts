import type {
  AuditFilters,
  AuditHistoryEntry,
  AuditView,
  AuthHeaderName,
  AuthUser,
  BookingsResponse,
  CanonicalField,
  CustomColumn,
  CustomColumnScope,
  CustomColumnType,
  DataSourceConfig,
  DetectedFieldInfo,
  PageView,
  SourceType,
  SummaryResponse,
  SyncFlaggedRecord,
  UserAccount,
} from '../types/audit';

// Bearer token is also kept in memory alongside the HttpOnly session cookie
let memoryToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedCallback = handler;
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }

  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

  if (
    res.status === 401 &&
    path !== '/api/auth/login' &&
    path !== '/api/auth/setup-admin' &&
    path !== '/api/auth/me'
  ) {
    memoryToken = null;
    onUnauthorizedCallback?.();
    throw new Error(String(data.error || 'Session expired. Please sign in again.'));
  }

  if (!res.ok) {
    throw new Error(String(data.error || `Request failed (${res.status})`));
  }

  return data as T;
}

export function buildFilterQuery(
  view: 'Dashboard' | AuditView | 'Unmapped',
  filters: AuditFilters,
): URLSearchParams {
  const qs = new URLSearchParams();
  qs.set('view', view);
  if (filters.city) qs.set('city', filters.city);
  if (filters.service) qs.set('service', filters.service);
  if (filters.bookingType) qs.set('bookingType', filters.bookingType);
  if (filters.medium) qs.set('medium', filters.medium);
  if (filters.bookingStatus) qs.set('bookingStatus', filters.bookingStatus);
  if (filters.status) qs.set('status', filters.status);
  if (filters.cancellationSource) qs.set('cancellationSource', filters.cancellationSource);
  if (filters.from) qs.set('from', filters.from);
  if (filters.to) qs.set('to', filters.to);
  if (filters.cancelledFrom) qs.set('cancelledFrom', filters.cancelledFrom);
  if (filters.cancelledTo) qs.set('cancelledTo', filters.cancelledTo);
  if (filters.q.trim()) qs.set('q', filters.q.trim());
  return qs;
}

export function toQueryView(pageView: PageView): 'Dashboard' | AuditView | 'Unmapped' {
  if (pageView === 'DataSources' || pageView === 'UserManagement') return 'Dashboard';
  return pageView;
}

export const api = {
  authStatus: () =>
    apiRequest<{ hasAdmin: boolean; envAdminConfigured: boolean }>('/api/auth/status'),

  me: () => apiRequest<{ user: AuthUser }>('/api/auth/me'),

  setupAdmin: (payload: {
    identifier: string;
    name: string;
    password: string;
    confirmPassword: string;
  }) =>
    apiRequest<{ user: AuthUser; token: string; expiresAt: string }>('/api/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify({
        identifier: payload.identifier,
        email: payload.identifier,
        name: payload.name,
        fullName: payload.name,
        password: payload.password,
        confirmPassword: payload.confirmPassword,
      }),
    }),

  login: (payload: { identifier: string; password: string }) =>
    apiRequest<{ user: AuthUser; token: string; expiresAt: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: payload.identifier, email: payload.identifier, password: payload.password }),
    }),

  logout: () =>
    apiRequest<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  // Admin User Management
  getUsers: () => apiRequest<{ users: UserAccount[] }>('/api/users'),

  createUser: (payload: {
    name: string;
    email?: string;
    username?: string;
    password: string;
    isActive?: boolean;
  }) =>
    apiRequest<{ user: UserAccount }>('/api/users', {
      method: 'POST',
      body: JSON.stringify({ ...payload, role: 'user' }),
    }),

  updateUser: (
    userId: number,
    payload: { name?: string; email?: string; username?: string; isActive?: boolean },
  ) =>
    apiRequest<{ user: UserAccount }>(`/api/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  resetUserPassword: (userId: number, password: string) =>
    apiRequest<{ ok: boolean }>(`/api/users/${userId}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  // Custom columns
  getColumns: () => apiRequest<{ columns: CustomColumn[] }>('/api/columns'),

  createColumn: (payload: {
    name: string;
    columnType: CustomColumnType;
    opts: string[];
    scope: CustomColumnScope;
  }) =>
    apiRequest<{ column: CustomColumn }>('/api/columns', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateColumn: (
    key: string,
    payload: {
      name?: string;
      columnType?: CustomColumnType;
      opts?: string[];
      scope?: CustomColumnScope;
    },
  ) =>
    apiRequest<{ column: CustomColumn }>(`/api/columns/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteColumn: (key: string) =>
    apiRequest<{ ok: boolean; key: string }>(`/api/columns/${encodeURIComponent(key)}`, {
      method: 'DELETE',
    }),

  // Bookings & Audit
  getBookings: (
    view: 'Dashboard' | AuditView | 'Unmapped',
    filters: AuditFilters,
    page: number,
    pageSize: number,
  ) => {
    const qs = buildFilterQuery(view, filters);
    qs.set('page', String(page));
    qs.set('pageSize', String(pageSize));
    return apiRequest<BookingsResponse>(`/api/bookings?${qs.toString()}`);
  },

  getSummary: (view: 'Dashboard' | AuditView | 'Unmapped', filters: AuditFilters) => {
    const qs = buildFilterQuery(view, filters);
    return apiRequest<SummaryResponse>(`/api/summary?${qs.toString()}`);
  },

  updateAudit: (
    bookingId: string,
    payload: {
      auditStatus?: string;
      remarks?: string;
      auditRemarks?: string;
      statusRemarks?: string;
      generalRemarks?: string;
      customValues?: Record<string, string>;
      expectedVersion?: number;
    },
  ) =>
    apiRequest<{
      bookingId: string;
      auditStatus: string;
      remarks: string;
      auditRemarks: string;
      statusRemarks: string;
      generalRemarks: string;
      customValues: Record<string, string>;
      updatedBy: string;
      updatedByName: string;
      updatedAt: string;
      updatedAtIst: string;
      auditVersion: number;
    }>(`/api/bookings/${encodeURIComponent(bookingId)}/audit`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateClassification: (
    bookingId: string,
    payload: { category: '' | AuditView; reason?: string },
  ) =>
    apiRequest<{
      bookingId: string;
      classificationOverride: string;
      effectiveCategory: string;
      reason: string;
      updatedBy: string;
      updatedAt: string;
    }>(`/api/bookings/${encodeURIComponent(bookingId)}/classification`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getBookingHistory: (bookingId: string) =>
    apiRequest<{ history: AuditHistoryEntry[] }>(
      `/api/bookings/${encodeURIComponent(bookingId)}/history`,
    ),

  getAuditHistory: () => apiRequest<{ history: AuditHistoryEntry[] }>('/api/audit-history'),

  exportCsv: async (view: 'Dashboard' | AuditView | 'Unmapped', filters: AuditFilters) => {
    const qs = buildFilterQuery(view, filters);
    const headers: Record<string, string> = {};
    if (memoryToken) headers.Authorization = `Bearer ${memoryToken}`;
    const res = await fetch(`/api/bookings/export?${qs.toString()}`, {
      credentials: 'include',
      headers,
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `CSV export failed (${res.status})`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hoora-cancellations-${view.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  // Data Sources (Admin only)
  getDataSource: (id?: number) =>
    apiRequest<{
      dataSource: DataSourceConfig;
      dataSources: DataSourceConfig[];
      canonicalFields: CanonicalField[];
      registeredSourceFields: Array<{
        fieldPath: string;
        normalizedName: string;
        dataType: string;
        sampleValue: string;
        mappedTo: string;
        isAmbiguous: boolean;
        firstSeenAt: string;
        lastSeenAt: string;
      }>;
      flaggedRecords: SyncFlaggedRecord[];
      syncRunning: boolean;
    }>(id ? `/api/datasource?id=${id}` : '/api/datasource'),

  addDataSource: (payload: {
    name: string;
    sourceType: SourceType;
    url: string;
    httpMethod: 'GET' | 'POST';
    authHeaderName: AuthHeaderName;
    apiKey: string;
    columnMapping?: Record<string, string>;
    makeActive?: boolean;
  }) =>
    apiRequest<{ dataSource: DataSourceConfig; dataSources: DataSourceConfig[] }>('/api/datasource', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  activateDataSource: (id: number) =>
    apiRequest<{ dataSource: DataSourceConfig; dataSources: DataSourceConfig[] }>(
      `/api/datasource/${id}/activate`,
      { method: 'POST' },
    ),

  testDataSource: (payload: {
    id?: number;
    sourceType: SourceType;
    url: string;
    httpMethod: 'GET' | 'POST';
    authHeaderName: AuthHeaderName;
    apiKey: string;
  }) =>
    apiRequest<{
      ok: boolean;
      detectedFormat: 'csv' | 'json';
      latencyMs: number;
      rowCount: number;
      headers: string[];
      detectedFields: DetectedFieldInfo[];
      suggestedMapping: Record<string, string>;
      mappingFlags: string[];
    }>('/api/datasource/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  previewDataSource: (payload: {
    id?: number;
    sourceType: SourceType;
    url: string;
    httpMethod: 'GET' | 'POST';
    authHeaderName: AuthHeaderName;
    apiKey: string;
    columnMapping?: Record<string, string>;
  }) =>
    apiRequest<{
      headers: string[];
      totalRows: number;
      detectedFormat: 'csv' | 'json';
      detectedFields: DetectedFieldInfo[];
      suggestedMapping: Record<string, string>;
      mappingFlags: string[];
      rawPreview: Record<string, string>[];
      mappedPreview: Record<string, string>[];
    }>('/api/datasource/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveDataSource: (payload: {
    id?: number;
    name?: string;
    sourceType: SourceType;
    url: string;
    httpMethod: 'GET' | 'POST';
    authHeaderName: AuthHeaderName;
    apiKey: string;
    clearApiKey?: boolean;
    columnMapping: Record<string, string>;
  }) =>
    apiRequest<{ dataSource: DataSourceConfig; dataSources: DataSourceConfig[] }>('/api/datasource/save', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  syncNow: (id?: number) =>
    apiRequest<{
      ok: boolean;
      result: {
        dataSourceId: number;
        fetched: number;
        inserted: number;
        updated: number;
        skipped: number;
        flagged: number;
        duplicatesInBatch: number;
        syncedAt: string;
      };
      dataSource: DataSourceConfig;
      dataSources: DataSourceConfig[];
      flaggedRecords: SyncFlaggedRecord[];
    }>('/api/datasource/sync', { method: 'POST', body: JSON.stringify(id ? { id } : {}) }),

  pauseSync: (id?: number) =>
    apiRequest<{ dataSource: DataSourceConfig; dataSources: DataSourceConfig[] }>('/api/datasource/pause', {
      method: 'POST',
      body: JSON.stringify(id ? { id } : {}),
    }),

  resumeSync: (id?: number) =>
    apiRequest<{ dataSource: DataSourceConfig; dataSources: DataSourceConfig[] }>('/api/datasource/resume', {
      method: 'POST',
      body: JSON.stringify(id ? { id } : {}),
    }),

  disconnectSync: (id?: number) =>
    apiRequest<{ dataSource: DataSourceConfig; dataSources: DataSourceConfig[] }>('/api/datasource/disconnect', {
      method: 'POST',
      body: JSON.stringify(id ? { id } : {}),
    }),

  resolveFlaggedRecord: (flagId: number) =>
    apiRequest<{ ok: boolean; id: number }>(`/api/datasource/flagged/${flagId}/resolve`, {
      method: 'POST',
    }),
};
