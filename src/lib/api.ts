import type {
  AuditFilters,
  AuditView,
  AuthHeaderName,
  AuthUser,
  BookingsResponse,
  CanonicalField,
  CustomColumn,
  DataSourceConfig,
  SourceType,
  SummaryResponse,
} from '../types/audit';

// Bearer token is held strictly in memory (never localStorage or sessionStorage)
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
    ...init,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

  if (res.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/setup-admin') {
    memoryToken = null;
    onUnauthorizedCallback?.();
    throw new Error(String(data.error || 'Session expired. Please sign in again.'));
  }

  if (!res.ok) {
    throw new Error(String(data.error || `Request failed (${res.status})`));
  }

  return data as T;
}

export function buildFilterQuery(view: AuditView, filters: AuditFilters): URLSearchParams {
  const qs = new URLSearchParams();
  qs.set('view', view);
  if (filters.city) qs.set('city', filters.city);
  if (filters.bookingType) qs.set('bookingType', filters.bookingType);
  if (filters.medium) qs.set('medium', filters.medium);
  if (filters.status) qs.set('status', filters.status);
  if (filters.from) qs.set('from', filters.from);
  if (filters.to) qs.set('to', filters.to);
  if (filters.q.trim()) qs.set('q', filters.q.trim());
  return qs;
}

export const api = {
  authStatus: () =>
    apiRequest<{ hasAdmin: boolean; envAdminConfigured: boolean }>('/api/auth/status'),

  setupAdmin: (payload: { email: string; name: string; password: string }) =>
    apiRequest<{ user: AuthUser; token: string; expiresAt: string }>('/api/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    apiRequest<{ user: AuthUser; token: string; expiresAt: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () =>
    apiRequest<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  getColumns: () => apiRequest<{ columns: CustomColumn[] }>('/api/columns'),

  createColumn: (name: string, opts: string[]) =>
    apiRequest<{ column: CustomColumn }>('/api/columns', {
      method: 'POST',
      body: JSON.stringify({ name, opts }),
    }),

  deleteColumn: (key: string) =>
    apiRequest<{ ok: boolean; key: string }>(`/api/columns/${encodeURIComponent(key)}`, {
      method: 'DELETE',
    }),

  getBookings: (view: AuditView, filters: AuditFilters, page: number, pageSize: number) => {
    const qs = buildFilterQuery(view, filters);
    qs.set('page', String(page));
    qs.set('pageSize', String(pageSize));
    return apiRequest<BookingsResponse>(`/api/bookings?${qs.toString()}`);
  },

  getSummary: (view: AuditView, filters: AuditFilters) => {
    const qs = buildFilterQuery(view, filters);
    return apiRequest<SummaryResponse>(`/api/summary?${qs.toString()}`);
  },

  updateAudit: (
    bookingId: string,
    payload: { auditStatus?: string; remarks?: string; customValues?: Record<string, string> },
  ) =>
    apiRequest<{
      bookingId: string;
      auditStatus: string;
      remarks: string;
      customValues: Record<string, string>;
      updatedBy: string;
      updatedAt: string;
    }>(`/api/bookings/${encodeURIComponent(bookingId)}/audit`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getDataSource: () =>
    apiRequest<{
      dataSource: DataSourceConfig;
      canonicalFields: CanonicalField[];
      syncRunning: boolean;
    }>('/api/datasource'),

  testDataSource: (payload: {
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
      suggestedMapping: Record<string, string>;
    }>('/api/datasource/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  previewDataSource: (payload: {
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
      suggestedMapping: Record<string, string>;
      rawPreview: Record<string, string>[];
      mappedPreview: Record<string, string>[];
    }>('/api/datasource/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  saveDataSource: (payload: {
    sourceType: SourceType;
    url: string;
    httpMethod: 'GET' | 'POST';
    authHeaderName: AuthHeaderName;
    apiKey: string;
    clearApiKey?: boolean;
    columnMapping: Record<string, string>;
  }) =>
    apiRequest<{ dataSource: DataSourceConfig }>('/api/datasource/save', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  syncNow: () =>
    apiRequest<{
      ok: boolean;
      result: {
        fetched: number;
        inserted: number;
        updated: number;
        skipped: number;
        duplicatesInBatch: number;
        syncedAt: string;
      };
      dataSource: DataSourceConfig;
    }>('/api/datasource/sync', { method: 'POST' }),

  pauseSync: () => apiRequest<{ dataSource: DataSourceConfig }>('/api/datasource/pause', { method: 'POST' }),

  resumeSync: () => apiRequest<{ dataSource: DataSourceConfig }>('/api/datasource/resume', { method: 'POST' }),

  disconnectSync: () =>
    apiRequest<{ dataSource: DataSourceConfig }>('/api/datasource/disconnect', { method: 'POST' }),
};
