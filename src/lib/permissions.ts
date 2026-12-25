import type { UserRole } from '../types/audit';

export type PermissionKey =
  | 'viewDashboard'
  | 'viewPartner'
  | 'viewCustomer'
  | 'viewHoora'
  | 'viewChartsAndKpis'
  | 'applyFilters'
  | 'searchRecords'
  | 'viewRecordDetails'
  | 'createCustomColumns'
  | 'editCustomColumnValues'
  | 'updateAuditStatus'
  | 'editAuditRemarks'
  | 'editColumnConfig'
  | 'deleteCustomColumns'
  | 'importData'
  | 'exportCsv'
  | 'clearData'
  | 'manageUsers'
  | 'overrideClassification'
  | 'accessUnmapped'
  | 'manageDataSources'
  | 'configureMetabaseUrl'
  | 'configureColumnMapping'
  | 'manualSync'
  | 'configureAutoSync'
  | 'logout';

export const ROLE_PERMISSIONS: Record<UserRole, Record<PermissionKey, boolean>> = {
  admin: {
    viewDashboard: true,
    viewPartner: true,
    viewCustomer: true,
    viewHoora: true,
    viewChartsAndKpis: true,
    applyFilters: true,
    searchRecords: true,
    viewRecordDetails: true,
    createCustomColumns: true,
    editCustomColumnValues: true,
    updateAuditStatus: true,
    editAuditRemarks: true,
    editColumnConfig: true,
    deleteCustomColumns: true,
    importData: true,
    exportCsv: true,
    clearData: true,
    manageUsers: true,
    overrideClassification: true,
    accessUnmapped: true,
    manageDataSources: true,
    configureMetabaseUrl: true,
    configureColumnMapping: true,
    manualSync: true,
    configureAutoSync: true,
    logout: true,
  },
  user: {
    viewDashboard: true,
    viewPartner: true,
    viewCustomer: true,
    viewHoora: true,
    viewChartsAndKpis: true,
    applyFilters: true,
    searchRecords: true,
    viewRecordDetails: true,
    createCustomColumns: true,
    editCustomColumnValues: true,
    updateAuditStatus: true,
    editAuditRemarks: true,
    editColumnConfig: false,
    deleteCustomColumns: false,
    importData: false,
    exportCsv: false,
    clearData: false,
    manageUsers: false,
    overrideClassification: false,
    accessUnmapped: false,
    manageDataSources: false,
    configureMetabaseUrl: false,
    configureColumnMapping: false,
    manualSync: false,
    configureAutoSync: false,
    logout: true,
  },
};

export function hasPermission(
  role: UserRole | null | undefined,
  permission: PermissionKey,
): boolean {
  if (!role) return false;
  return Boolean(ROLE_PERMISSIONS[role]?.[permission]);
}

export function getRoleLabel(role: UserRole): string {
  return role === 'admin' ? 'Admin' : 'Normal User';
}
