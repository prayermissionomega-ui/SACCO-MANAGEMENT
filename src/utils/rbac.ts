import type { PermissionCode, RoleCode, RolePermissionMatrix, UserProfile } from '../types/sacco.ts';

export const ALL_PERMISSIONS: Array<{ code: PermissionCode; label: string; group: string }> = [
  { code: 'manage_groups', label: 'Create & Edit Groups', group: 'Registry' },
  { code: 'manage_members', label: 'Manage & Transfer Members', group: 'Registry' },
  { code: 'manage_categories', label: 'Configure Savings Categories', group: 'Registry' },
  { code: 'record_weekly', label: 'Record Weekly Drafts & Review', group: 'Savings' },
  { code: 'correct_transactions', label: 'Post Transaction Corrections', group: 'Savings' },
  { code: 'finalize_weekly', label: 'Finalize Weekly Savings Records', group: 'Savings' },
  { code: 'reopen_weekly', label: 'Reopen Finalized Weekly Records', group: 'Savings' },
  { code: 'approve_sms', label: 'Approve & Send SMS Batches', group: 'SMS' },
  { code: 'manage_sms_credits', label: 'Manage SMS Credits & Retries', group: 'SMS' },
  { code: 'export_reports', label: 'Generate & Export Excel Reports', group: 'Reports' },
  { code: 'manage_users', label: 'Manage Users & Roles', group: 'Administration' },
  { code: 'view_audit', label: 'View Audit Trail', group: 'Administration' },
  { code: 'manage_settings', label: 'Configure System Settings', group: 'Administration' },
  { code: 'manage_backups', label: 'Create & Restore Backups', group: 'Administration' },
];

export const DEFAULT_ROLE_MATRICES: RolePermissionMatrix[] = [
  {
    roleCode: 'super_admin',
    roleName: 'Super Administrator',
    permissions: [
      'manage_groups',
      'manage_members',
      'manage_categories',
      'record_weekly',
      'correct_transactions',
      'finalize_weekly',
      'reopen_weekly',
      'approve_sms',
      'manage_sms_credits',
      'export_reports',
      'manage_users',
      'view_audit',
      'manage_settings',
      'manage_backups',
    ],
    updatedAt: new Date().toISOString(),
  },
  {
    roleCode: 'admin',
    roleName: 'Administrator',
    permissions: [
      'manage_groups',
      'manage_members',
      'manage_categories',
      'record_weekly',
      'correct_transactions',
      'finalize_weekly',
      'reopen_weekly',
      'approve_sms',
      'manage_sms_credits',
      'export_reports',
      'manage_users',
      'view_audit',
      'manage_settings',
      'manage_backups',
    ],
    updatedAt: new Date().toISOString(),
  },
  {
    roleCode: 'chairperson',
    roleName: 'Group Chairperson',
    permissions: ['record_weekly', 'finalize_weekly', 'export_reports'],
    updatedAt: new Date().toISOString(),
  },
  {
    roleCode: 'recorder',
    roleName: 'Group Recorder / Operator',
    permissions: ['record_weekly', 'export_reports'],
    updatedAt: new Date().toISOString(),
  },
  {
    roleCode: 'auditor',
    roleName: 'Auditor',
    permissions: ['export_reports', 'view_audit'],
    updatedAt: new Date().toISOString(),
  },
  {
    roleCode: 'viewer',
    roleName: 'Report Viewer',
    permissions: ['export_reports'],
    updatedAt: new Date().toISOString(),
  },
];

export const SUPER_ADMIN_EMAIL = (
  import.meta.env.VITE_SUPER_ADMIN_EMAIL || ''
)
  .trim()
  .toLowerCase();

export function isSuperAdminUser(user: UserProfile | null): boolean {
  if (!user) return false;
  return (
    user.role === 'super_admin' ||
    (Boolean(SUPER_ADMIN_EMAIL) &&
      (user.email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL)
  );
}

export function hasPermission(
  user: UserProfile | null,
  matrices: RolePermissionMatrix[],
  permission: PermissionCode
): boolean {
  if (!user) return false;
  if (isSuperAdminUser(user)) return true;
  if (!user.isActive) return false;
  const matched =
    matrices.find((m) => m.roleCode === user.role) ||
    DEFAULT_ROLE_MATRICES.find((m) => m.roleCode === user.role);
  if (!matched) return false;
  return matched.permissions.includes(permission);
}

export function getRoleLabel(role: RoleCode): string {
  const found = DEFAULT_ROLE_MATRICES.find((r) => r.roleCode === role);
  return found ? found.roleName : role;
}
