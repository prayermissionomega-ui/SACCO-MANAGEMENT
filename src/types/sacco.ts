export type RoleCode =
  | 'super_admin'
  | 'admin'
  | 'recorder'
  | 'chairperson'
  | 'viewer'
  | 'auditor';

export type PermissionCode =
  | 'manage_groups'
  | 'manage_members'
  | 'manage_categories'
  | 'record_weekly'
  | 'correct_transactions'
  | 'finalize_weekly'
  | 'reopen_weekly'
  | 'approve_sms'
  | 'manage_sms_credits'
  | 'export_reports'
  | 'manage_users'
  | 'view_audit'
  | 'manage_settings'
  | 'manage_backups';

export interface UserProfile {
  uid: string;
  email: string;
  fullName: string;
  phone?: string;
  role: RoleCode;
  assignedGroupId?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RolePermissionMatrix {
  roleCode: RoleCode;
  roleName: string;
  permissions: PermissionCode[];
  updatedAt: string;
  updatedBy?: string;
}

export interface SmsContentOptions {
  includeMemberName: boolean;
  includeGroupName: boolean;
  includeWeekNumber: boolean;
  includeDate?: boolean;
  includeAmount: boolean;
  includeCategory: boolean;
  includeAccumulatedBalance: boolean;
  includeExtraCategories: boolean;
  smsCategoryName?: string;
  messageGreeting?: string;
  templateVersion: number;
}

export interface SystemSettings {
  saccoName: string;
  logoUrl?: string;
  currency: 'UGX';
  activeYear: number;
  smsGateway: 'bulksms_uganda' | 'manual';
  smsSenderId?: string;
  lowCreditThresholds: number[];
  smsContentOptions: SmsContentOptions;
  weeklyRules?: {
    allowPartial: boolean;
    allowZero: boolean;
    requireDigitalSignOff: boolean;
  };
  offlineSyncSettings?: {
    autoSyncOnReconnect: boolean;
    conflictStrategy: 'manual_review';
  };
  backupSettings?: {
    reminderDays: number;
    lastBackupAt?: string;
  };
  updatedAt: string;
  updatedBy?: string;
}

export interface SavingsGroup {
  id: string;
  groupCode: string;
  name: string;
  chairpersonName: string;
  chairpersonPhone: string;
  nabakyalaName: string;
  nabakyalaPhone: string;
  registrationDate: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type MemberStatus = 'active' | 'inactive' | 'soft_deleted';

export interface Member {
  id: string;
  memberCode: string;
  fullName: string;
  phone: string;
  currentGroupId: string;
  registrationDate: string;
  status: MemberStatus;
  deletedAt?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemberTransfer {
  id: string;
  memberId: string;
  memberCode: string;
  memberNameSnapshot: string;
  fromGroupId: string;
  fromGroupName: string;
  toGroupId: string;
  toGroupName: string;
  reason: string;
  transferredBy: string;
  transferredByName: string;
  transferredAt: string;
}

export type CategoryScope = 'sacco_wide' | 'group_specific';
export type ContributionRule = 'fixed' | 'flexible';

export interface SavingsCategory {
  id: string;
  code: string;
  name: string;
  description?: string;
  scope: CategoryScope;
  groupId?: string;
  contributionRule: ContributionRule;
  fixedAmountUgx?: number;
  targetAmountUgx?: number;
  isActive: boolean;
  sortOrder?: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type WeeklySessionStatus = 'draft' | 'review' | 'finalized' | 'reopened';

export interface WeeklySession {
  id: string;
  groupId: string;
  groupNameSnapshot: string;
  year: number;
  weekNumber: number;
  recordingDate: string;
  status: WeeklySessionStatus;
  recordedBy: string;
  recordedByName: string;
  finalizedBy?: string;
  finalizedByName?: string;
  finalizedAt?: string;
  chairpersonSignedName?: string;
  chairpersonSignedAt?: string;
  nabakyalaSignedName?: string;
  nabakyalaSignedAt?: string;
  reopenReason?: string;
  reopenedBy?: string;
  reopenedAt?: string;
  clientSessionUuid?: string;
  version: number;
  totalCollectedUgx: number;
  paidCount: number;
  unpaidCount: number;
  eligibleCount: number;
  categoryTotals?: Record<string, number>;
  createdAt: string;
  updatedAt: string;
}

export interface SavingsTransaction {
  id: string;
  clientTxUuid: string;
  sessionId: string;
  memberId: string;
  memberCodeSnapshot: string;
  memberNameSnapshot: string;
  groupIdAtTx: string;
  groupNameSnapshot: string;
  year: number;
  weekNumber: number;
  categoryId: string;
  categoryNameSnapshot: string;
  amountUgx: number;
  entryType: 'contribution' | 'correction';
  correctionReason?: string;
  recordedBy: string;
  recordedByName: string;
  recordedAtClient: string;
  createdAt: string;
}

export type SmsBatchStatus = 'prepared' | 'approved' | 'sending' | 'completed' | 'blocked';
export type SmsMessageStatus =
  | 'pending'
  | 'submitted'
  | 'accepted'
  | 'delivered'
  | 'failed'
  | 'unknown'
  | 'blocked';

export interface SmsBatch {
  id: string;
  sessionId: string;
  groupId: string;
  groupNameSnapshot: string;
  year: number;
  weekNumber: number;
  status: SmsBatchStatus;
  totalMessages: number;
  eligibleMessages: number;
  blockedMessages: number;
  estimatedCredits: number;
  reservedCredits: number;
  sentCount: number;
  failedCount: number;
  templateVersion?: number;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface RetryHistoryEntry {
  attemptAt: string;
  retriedBy: string;
  retriedByName: string;
  previousPhone: string;
  newPhone: string;
  outcome: string;
  reason?: string;
}

export interface SmsMessage {
  id: string;
  batchId: string;
  sessionId: string;
  groupId: string;
  groupName: string;
  year: number;
  weekNumber: number;
  memberId: string;
  memberName: string;
  recipientPhone: string;
  originalMessage: string;
  finalMessage: string;
  encoding: 'GSM-7' | 'Unicode';
  charCount: number;
  segmentCount: number;
  omittedFields?: string[];
  idempotencyKey: string;
  status: SmsMessageStatus;
  failureReason?: string;
  providerName?: string;
  providerMessageId?: string;
  providerCostUgx?: number;
  retryCount: number;
  retryHistory?: RetryHistoryEntry[];
  lastAttemptAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SmsCreditPurchase {
  id: string;
  providerName: string;
  creditsPurchased: number;
  amountPaidUgx: number;
  providerTxRef: string;
  purchasedAt: string;
  recordedBy: string;
  notes?: string;
  createdAt: string;
}

export interface SmsBalanceReconciliation {
  id: string;
  providerName: string;
  providerReportedBalance: number;
  internalEstimatedBalance: number;
  source: 'api_live' | 'manual';
  verifiedBy: string;
  notes?: string;
  createdAt: string;
}

export interface ReportRecord {
  id: string;
  reportType: 'weekly_group' | 'annual_member' | 'annual_group' | 'annual_sacco';
  fileName: string;
  groupId?: string;
  groupName?: string;
  memberId?: string;
  memberName?: string;
  year: number;
  weekNumber?: number;
  totalUgx: number;
  paidCount?: number;
  unpaidCount?: number;
  generatedBy: string;
  generatedByName: string;
  createdAt: string;
}

export interface SyncConflict {
  id: string;
  sessionId: string;
  groupId: string;
  groupName: string;
  year: number;
  weekNumber: number;
  serverVersion: number;
  serverSnapshot: Record<string, unknown>;
  offlinePayload: Record<string, unknown>;
  submittedBy: string;
  submittedByName: string;
  status: 'pending_review' | 'resolved_keep_server' | 'resolved_apply_offline' | 'resolved_merged';
  resolvedBy?: string;
  resolutionNotes?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  previousValue?: unknown;
  newValue?: unknown;
  reason?: string;
  createdAt: string;
}

export interface BackupRecord {
  id: string;
  label: string;
  recordCount: number;
  summary: Record<string, number>;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export interface OfflineQueuedSession {
  localId: string;
  session: WeeklySession;
  transactions: SavingsTransaction[];
  baseServerVersion: number;
  queuedAt: string;
  status: 'queued' | 'syncing' | 'error' | 'conflict';
  errorMessage?: string;
}
