import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import type {
  AuditLog,
  BackupRecord,
  Member,
  MemberTransfer,
  ReportRecord,
  RolePermissionMatrix,
  SavingsCategory,
  SavingsGroup,
  SavingsTransaction,
  SmsBalanceReconciliation,
  SmsBatch,
  SmsCreditPurchase,
  SmsMessage,
  SyncConflict,
  SystemSettings,
  UserProfile,
  WeeklySession,
} from '../types/sacco.ts';
import { DEFAULT_ROLE_MATRICES } from '../utils/rbac.ts';
import { makeSafeId } from '../utils/ugx.ts';

export const DEFAULT_SETTINGS: SystemSettings = {
  saccoName: 'Uganda Community SACCO',
  currency: 'UGX',
  activeYear: new Date().getFullYear(),
  smsGateway: 'bulksms_uganda',
  smsSenderId: '',
  lowCreditThresholds: [100, 50, 10],
  smsContentOptions: {
    includeMemberName: true,
    includeGroupName: true,
    includeWeekNumber: true,
    includeDate: false,
    includeAmount: true,
    includeCategory: true,
    includeAccumulatedBalance: true,
    includeExtraCategories: false,
    smsCategoryName: 'Saving',
    messageGreeting: 'Dear',
    templateVersion: 2,
  },
  weeklyRules: {
    allowPartial: true,
    allowZero: true,
    requireDigitalSignOff: true,
  },
  offlineSyncSettings: {
    autoSyncOnReconnect: true,
    conflictStrategy: 'manual_review',
  },
  backupSettings: {
    reminderDays: 7,
  },
  updatedAt: new Date().toISOString(),
};

export async function appendAuditLog(
  actor: UserProfile,
  action: string,
  entityType: string,
  entityId: string,
  previousValue?: unknown,
  newValue?: unknown,
  reason?: string
): Promise<void> {
  const id = makeSafeId('aud');
  const payload: AuditLog = {
    id,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.fullName,
    actorRole: actor.role,
    action,
    entityType,
    entityId,
    createdAt: new Date().toISOString(),
    ...(previousValue !== undefined ? { previousValue } : {}),
    ...(newValue !== undefined ? { newValue } : {}),
    ...(reason ? { reason } : {}),
  };
  const { id: _omit, ...docBody } = payload;
  try {
    await setDoc(doc(db, 'auditLogs', id), docBody);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `auditLogs/${id}`);
  }
}

export async function ensureUserProfile(
  uid: string,
  email: string,
  displayName: string
): Promise<UserProfile> {
  const path = `users/${uid}`;
  const isBootstrapAdmin = email.trim().toLowerCase() === 'prayermissionomega@gmail.com';
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      const existing = snap.data() as UserProfile;
      if (isBootstrapAdmin && (existing.role !== 'super_admin' || !existing.isActive)) {
        const upgraded: UserProfile = {
          ...existing,
          role: 'super_admin',
          isActive: true,
          updatedAt: new Date().toISOString(),
        };
        await setDoc(doc(db, 'users', uid), upgraded);
        return upgraded;
      }
      return existing;
    }
    const now = new Date().toISOString();
    const profile: UserProfile = {
      uid,
      email,
      fullName: displayName || email.split('@')[0] || 'SACCO Staff',
      role: isBootstrapAdmin ? 'super_admin' : 'viewer',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(doc(db, 'users', uid), profile);
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchAllSaccoData(user: UserProfile): Promise<{
  settings: SystemSettings;
  roleMatrices: RolePermissionMatrix[];
  users: UserProfile[];
  groups: SavingsGroup[];
  members: Member[];
  transfers: MemberTransfer[];
  categories: SavingsCategory[];
  sessions: WeeklySession[];
  transactions: SavingsTransaction[];
  smsBatches: SmsBatch[];
  smsMessages: SmsMessage[];
  creditPurchases: SmsCreditPurchase[];
  reconciliations: SmsBalanceReconciliation[];
  reports: ReportRecord[];
  conflicts: SyncConflict[];
  auditLogs: AuditLog[];
  backups: BackupRecord[];
}> {
  const safeList = async <T>(col: string, maxDocs = 500, orderField?: string): Promise<T[]> => {
    try {
      const ref = collection(db, col);
      const q = orderField
        ? query(ref, orderBy(orderField, 'desc'), limit(maxDocs))
        : query(ref, limit(maxDocs));
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, col);
    }
  };

  let settings = DEFAULT_SETTINGS;
  try {
    const sSnap = await getDoc(doc(db, 'settings', 'sacco_config'));
    if (sSnap.exists()) {
      const remote = sSnap.data() as SystemSettings;
      settings = {
        ...DEFAULT_SETTINGS,
        ...remote,
        smsGateway: remote.smsGateway === 'manual' ? 'manual' : 'bulksms_uganda',
        smsContentOptions: {
          ...DEFAULT_SETTINGS.smsContentOptions,
          ...(remote.smsContentOptions || {}),
          smsCategoryName:
            remote.smsContentOptions?.smsCategoryName ||
            DEFAULT_SETTINGS.smsContentOptions.smsCategoryName,
          messageGreeting:
            remote.smsContentOptions?.messageGreeting ||
            DEFAULT_SETTINGS.smsContentOptions.messageGreeting,
        },
        weeklyRules: {
          ...DEFAULT_SETTINGS.weeklyRules!,
          ...(remote.weeklyRules || {}),
        },
        offlineSyncSettings: {
          ...DEFAULT_SETTINGS.offlineSyncSettings!,
          ...(remote.offlineSyncSettings || {}),
        },
        backupSettings: {
          ...DEFAULT_SETTINGS.backupSettings!,
          ...(remote.backupSettings || {}),
        },
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/sacco_config');
  }

  const isSuper = user.role === 'super_admin' || user.email.trim().toLowerCase() === 'prayermissionomega@gmail.com';
  const canViewUsers = isSuper || user.role === 'admin' || user.role === 'auditor';
  const canViewAudit = canViewUsers;
  const canViewCredits = canViewUsers;
  const canViewBackups = isSuper || user.role === 'admin';

  const [
    roleMatricesRaw,
    users,
    groups,
    members,
    transfers,
    categories,
    sessions,
    transactions,
    smsBatches,
    smsMessages,
    creditPurchases,
    reconciliations,
    reports,
    conflicts,
    auditLogs,
    backups,
  ] = await Promise.all([
    safeList<RolePermissionMatrix>('rolePermissions', 20),
    canViewUsers ? safeList<UserProfile>('users', 200) : Promise.resolve([user]),
    safeList<SavingsGroup>('groups', 300),
    safeList<Member>('members', 1000),
    safeList<MemberTransfer>('memberTransfers', 500, 'transferredAt'),
    safeList<SavingsCategory>('savingsCategories', 200),
    safeList<WeeklySession>('weeklySessions', 600, 'updatedAt'),
    safeList<SavingsTransaction>('savingsTransactions', 2500, 'createdAt'),
    safeList<SmsBatch>('smsBatches', 400, 'createdAt'),
    safeList<SmsMessage>('smsMessages', 1500, 'createdAt'),
    canViewCredits ? safeList<SmsCreditPurchase>('smsCreditPurchases', 300, 'createdAt') : Promise.resolve([]),
    canViewCredits ? safeList<SmsBalanceReconciliation>('smsBalanceReconciliations', 200, 'createdAt') : Promise.resolve([]),
    safeList<ReportRecord>('reportRecords', 400, 'createdAt'),
    safeList<SyncConflict>('syncConflicts', 200, 'createdAt'),
    canViewAudit ? safeList<AuditLog>('auditLogs', 400, 'createdAt') : Promise.resolve([]),
    canViewBackups ? safeList<BackupRecord>('backups', 100, 'createdAt') : Promise.resolve([]),
  ]);

  const roleMatrices =
    roleMatricesRaw.length > 0 ? roleMatricesRaw : DEFAULT_ROLE_MATRICES;

  return {
    settings,
    roleMatrices,
    users,
    groups,
    members,
    transfers,
    categories,
    sessions,
    transactions,
    smsBatches,
    smsMessages,
    creditPurchases,
    reconciliations,
    reports,
    conflicts,
    auditLogs,
    backups,
  };
}

export async function saveSettings(actor: UserProfile, settings: SystemSettings): Promise<void> {
  const clean: SystemSettings = {
    saccoName: settings.saccoName.trim(),
    logoUrl: settings.logoUrl || '',
    currency: 'UGX',
    activeYear: settings.activeYear,
    smsGateway: settings.smsGateway === 'manual' ? 'manual' : 'bulksms_uganda',
    smsSenderId: settings.smsSenderId || '',
    lowCreditThresholds: settings.lowCreditThresholds,
    smsContentOptions: settings.smsContentOptions,
    weeklyRules: settings.weeklyRules,
    offlineSyncSettings: settings.offlineSyncSettings,
    backupSettings: settings.backupSettings,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.uid,
  };
  try {
    await setDoc(doc(db, 'settings', 'sacco_config'), clean);
    await appendAuditLog(actor, 'UPDATE_SETTINGS', 'settings', 'sacco_config', undefined, clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/sacco_config');
  }
}

export async function saveRoleMatrix(actor: UserProfile, matrix: RolePermissionMatrix): Promise<void> {
  const clean = {
    roleCode: matrix.roleCode,
    roleName: matrix.roleName,
    permissions: matrix.permissions,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.uid,
  };
  try {
    await setDoc(doc(db, 'rolePermissions', matrix.roleCode), clean);
    await appendAuditLog(actor, 'UPDATE_ROLE_PERMISSIONS', 'rolePermissions', matrix.roleCode, undefined, clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `rolePermissions/${matrix.roleCode}`);
  }
}

export async function updateUserProfileAdmin(
  actor: UserProfile,
  target: UserProfile,
  previous?: UserProfile
): Promise<void> {
  const clean: UserProfile = {
    uid: target.uid,
    email: target.email,
    fullName: target.fullName,
    ...(target.phone ? { phone: target.phone } : {}),
    ...(target.assignedGroupId ? { assignedGroupId: target.assignedGroupId } : {}),
    role: target.role,
    isActive: target.isActive,
    createdAt: target.createdAt,
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'users', target.uid), clean);
    await appendAuditLog(actor, 'UPDATE_USER_ROLE', 'users', target.uid, previous, clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${target.uid}`);
  }
}

export async function saveGroup(
  actor: UserProfile,
  group: Omit<SavingsGroup, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'> & { id?: string },
  previous?: SavingsGroup
): Promise<SavingsGroup> {
  const now = new Date().toISOString();
  const id = group.id || makeSafeId('grp');
  const payload = {
    groupCode: group.groupCode.trim(),
    name: group.name.trim(),
    chairpersonName: group.chairpersonName.trim(),
    chairpersonPhone: group.chairpersonPhone.trim(),
    nabakyalaName: group.nabakyalaName.trim(),
    nabakyalaPhone: group.nabakyalaPhone.trim(),
    registrationDate: group.registrationDate,
    isActive: group.isActive,
    createdBy: previous ? previous.createdBy : actor.uid,
    createdAt: previous ? previous.createdAt : now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'groups', id), payload);
    await appendAuditLog(
      actor,
      previous ? 'UPDATE_GROUP' : 'CREATE_GROUP',
      'groups',
      id,
      previous,
      payload
    );
    return { id, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `groups/${id}`);
  }
}

export async function saveMember(
  actor: UserProfile,
  member: Omit<Member, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'> & { id?: string },
  previous?: Member
): Promise<Member> {
  const now = new Date().toISOString();
  const id = member.id || makeSafeId('mem');
  const payload = {
    memberCode: member.memberCode.trim(),
    fullName: member.fullName.trim(),
    phone: member.phone.trim(),
    currentGroupId: member.currentGroupId,
    registrationDate: member.registrationDate,
    status: member.status,
    ...(member.deletedAt ? { deletedAt: member.deletedAt } : {}),
    createdBy: previous ? previous.createdBy : actor.uid,
    createdAt: previous ? previous.createdAt : now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'members', id), payload);
    await appendAuditLog(
      actor,
      previous ? 'UPDATE_MEMBER' : 'CREATE_MEMBER',
      'members',
      id,
      previous,
      payload
    );
    return { id, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `members/${id}`);
  }
}

export async function transferMemberGroup(
  actor: UserProfile,
  member: Member,
  fromGroup: SavingsGroup,
  toGroup: SavingsGroup,
  reason: string
): Promise<void> {
  const now = new Date().toISOString();
  const transferId = makeSafeId('trf');
  const batch = writeBatch(db);
  batch.update(doc(db, 'members', member.id), {
    currentGroupId: toGroup.id,
    updatedAt: now,
  });
  batch.set(doc(db, 'memberTransfers', transferId), {
    memberId: member.id,
    memberCode: member.memberCode,
    memberNameSnapshot: member.fullName,
    fromGroupId: fromGroup.id,
    fromGroupName: fromGroup.name,
    toGroupId: toGroup.id,
    toGroupName: toGroup.name,
    reason: reason.trim(),
    transferredBy: actor.uid,
    transferredByName: actor.fullName,
    transferredAt: now,
  });
  try {
    await batch.commit();
    await appendAuditLog(
      actor,
      'TRANSFER_MEMBER',
      'members',
      member.id,
      { groupId: fromGroup.id, groupName: fromGroup.name },
      { groupId: toGroup.id, groupName: toGroup.name },
      reason
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `members/${member.id}`);
  }
}

export async function permanentlyDeleteMember(
  actor: UserProfile,
  member: Member,
  reason: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'members', member.id));
    await appendAuditLog(actor, 'PERMANENT_DELETE_MEMBER', 'members', member.id, member, null, reason);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `members/${member.id}`);
  }
}

export async function saveCategory(
  actor: UserProfile,
  cat: Omit<SavingsCategory, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'> & { id?: string },
  previous?: SavingsCategory
): Promise<SavingsCategory> {
  const now = new Date().toISOString();
  const id = cat.id || makeSafeId('cat');
  const payload = {
    code: cat.code.trim(),
    name: cat.name.trim(),
    ...(cat.description ? { description: cat.description.trim() } : {}),
    scope: cat.scope,
    ...(cat.scope === 'group_specific' && cat.groupId ? { groupId: cat.groupId } : {}),
    contributionRule: cat.contributionRule,
    ...(cat.contributionRule === 'fixed' && cat.fixedAmountUgx !== undefined
      ? { fixedAmountUgx: Math.round(cat.fixedAmountUgx) }
      : {}),
    ...(cat.targetAmountUgx !== undefined ? { targetAmountUgx: Math.round(cat.targetAmountUgx) } : {}),
    isActive: cat.isActive,
    sortOrder: cat.sortOrder ?? 1,
    createdBy: previous ? previous.createdBy : actor.uid,
    createdAt: previous ? previous.createdAt : now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'savingsCategories', id), payload);
    await appendAuditLog(
      actor,
      previous ? 'UPDATE_CATEGORY' : 'CREATE_CATEGORY',
      'savingsCategories',
      id,
      previous,
      payload
    );
    return { id, ...payload };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `savingsCategories/${id}`);
  }
}

export async function deleteGroup(
  actor: UserProfile,
  group: SavingsGroup,
  reason: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'groups', group.id));
    await appendAuditLog(actor, 'DELETE_GROUP', 'groups', group.id, group, null, reason);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `groups/${group.id}`);
  }
}

export async function deleteCategory(
  actor: UserProfile,
  category: SavingsCategory,
  reason: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'savingsCategories', category.id));
    await appendAuditLog(actor, 'DELETE_CATEGORY', 'savingsCategories', category.id, category, null, reason);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `savingsCategories/${category.id}`);
  }
}

export async function editTransactionWithRecalc(
  actor: UserProfile,
  prevTx: SavingsTransaction,
  updatedTx: SavingsTransaction,
  session: WeeklySession | null,
  allSessionTxsAfterEdit: SavingsTransaction[],
  reason: string
): Promise<void> {
  const now = new Date().toISOString();
  const batch = writeBatch(db);
  const { id: txId, ...txBody } = updatedTx;
  batch.set(doc(db, 'savingsTransactions', txId), txBody);

  if (session) {
    const categoryTotals: Record<string, number> = {};
    const memberTotals = new Map<string, number>();
    let grandTotal = 0;
    for (const t of allSessionTxsAfterEdit) {
      categoryTotals[t.categoryId] = (categoryTotals[t.categoryId] || 0) + t.amountUgx;
      memberTotals.set(t.memberId, (memberTotals.get(t.memberId) || 0) + t.amountUgx);
      grandTotal += t.amountUgx;
    }
    const paidCount = Array.from(memberTotals.values()).filter((v) => v > 0).length;
    const unpaidCount = Math.max(0, session.eligibleCount - paidCount);
    const { id: sessionId, ...sessionBody } = {
      ...session,
      totalCollectedUgx: grandTotal,
      paidCount,
      unpaidCount,
      categoryTotals,
      version: session.version + 1,
      updatedAt: now,
    };
    batch.set(doc(db, 'weeklySessions', sessionId), sessionBody);
  }

  try {
    await batch.commit();
    await appendAuditLog(
      actor,
      'EDIT_MEMBER_TRANSACTION',
      'savingsTransactions',
      txId,
      prevTx,
      updatedTx,
      reason
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `savingsTransactions/${txId}`);
  }
}

export async function deleteTransactionWithRecalc(
  actor: UserProfile,
  tx: SavingsTransaction,
  session: WeeklySession | null,
  remainingSessionTxs: SavingsTransaction[],
  reason: string
): Promise<void> {
  const now = new Date().toISOString();
  const batch = writeBatch(db);
  batch.delete(doc(db, 'savingsTransactions', tx.id));

  if (session) {
    const categoryTotals: Record<string, number> = {};
    const memberTotals = new Map<string, number>();
    let grandTotal = 0;
    for (const t of remainingSessionTxs) {
      categoryTotals[t.categoryId] = (categoryTotals[t.categoryId] || 0) + t.amountUgx;
      memberTotals.set(t.memberId, (memberTotals.get(t.memberId) || 0) + t.amountUgx);
      grandTotal += t.amountUgx;
    }
    const paidCount = Array.from(memberTotals.values()).filter((v) => v > 0).length;
    const unpaidCount = Math.max(0, session.eligibleCount - paidCount);
    const { id: sessionId, ...sessionBody } = {
      ...session,
      totalCollectedUgx: grandTotal,
      paidCount,
      unpaidCount,
      categoryTotals,
      version: session.version + 1,
      updatedAt: now,
    };
    batch.set(doc(db, 'weeklySessions', sessionId), sessionBody);
  }

  try {
    await batch.commit();
    await appendAuditLog(
      actor,
      'DELETE_MEMBER_TRANSACTION',
      'savingsTransactions',
      tx.id,
      tx,
      null,
      reason
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `savingsTransactions/${tx.id}`);
  }
}

export async function saveWeeklySessionAndTransactions(
  actor: UserProfile,
  session: WeeklySession,
  transactionsToUpsert: SavingsTransaction[],
  txIdsToDelete: string[],
  auditAction: string,
  reason?: string
): Promise<void> {
  const batch = writeBatch(db);
  const { id: sessionId, ...sessionBody } = session;
  batch.set(doc(db, 'weeklySessions', sessionId), sessionBody);

  for (const tx of transactionsToUpsert) {
    const { id: txId, ...txBody } = tx;
    batch.set(doc(db, 'savingsTransactions', txId), txBody);
  }
  for (const delId of txIdsToDelete) {
    batch.delete(doc(db, 'savingsTransactions', delId));
  }

  try {
    await batch.commit();
    await appendAuditLog(actor, auditAction, 'weeklySessions', sessionId, undefined, sessionBody, reason);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `weeklySessions/${sessionId}`);
  }
}

export async function reopenWeeklySession(
  actor: UserProfile,
  session: WeeklySession,
  reason: string
): Promise<WeeklySession> {
  const now = new Date().toISOString();
  const updated: WeeklySession = {
    ...session,
    status: 'reopened',
    reopenReason: reason.trim(),
    reopenedBy: actor.uid,
    reopenedAt: now,
    version: session.version + 1,
    updatedAt: now,
  };
  const { id: _omit, ...body } = updated;
  try {
    await updateDoc(doc(db, 'weeklySessions', session.id), body);
    await appendAuditLog(actor, 'REOPEN_WEEKLY_SESSION', 'weeklySessions', session.id, session, updated, reason);
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `weeklySessions/${session.id}`);
  }
}

export async function saveSmsBatchAndMessages(
  actor: UserProfile,
  batchRecord: SmsBatch,
  messages: SmsMessage[]
): Promise<void> {
  const batch = writeBatch(db);
  const { id: batchId, ...batchBody } = batchRecord;
  batch.set(doc(db, 'smsBatches', batchId), batchBody);
  for (const msg of messages) {
    const { id: msgId, ...msgBody } = msg;
    batch.set(doc(db, 'smsMessages', msgId), msgBody);
  }
  try {
    await batch.commit();
    await appendAuditLog(actor, 'PREPARE_SMS_BATCH', 'smsBatches', batchId, undefined, batchBody);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `smsBatches/${batchId}`);
  }
}

export async function updateSmsBatchAndMessages(
  actor: UserProfile,
  batchRecord: SmsBatch,
  messages: SmsMessage[],
  auditAction: string
): Promise<void> {
  const batch = writeBatch(db);
  const { id: batchId, ...batchBody } = batchRecord;
  batch.set(doc(db, 'smsBatches', batchId), batchBody);
  for (const msg of messages) {
    const { id: msgId, ...msgBody } = msg;
    batch.set(doc(db, 'smsMessages', msgId), msgBody);
  }
  try {
    await batch.commit();
    await appendAuditLog(actor, auditAction, 'smsBatches', batchId, undefined, batchBody);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `smsBatches/${batchId}`);
  }
}

export async function updateSingleSmsMessage(
  actor: UserProfile,
  message: SmsMessage,
  auditAction: string
): Promise<void> {
  const { id, ...body } = message;
  try {
    await setDoc(doc(db, 'smsMessages', id), body);
    await appendAuditLog(actor, auditAction, 'smsMessages', id, undefined, body);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `smsMessages/${id}`);
  }
}

export async function recordSmsCreditPurchase(
  actor: UserProfile,
  purchase: Omit<SmsCreditPurchase, 'id' | 'recordedBy' | 'createdAt'>
): Promise<void> {
  const id = makeSafeId('crd');
  const body = {
    ...purchase,
    recordedBy: actor.uid,
    createdAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'smsCreditPurchases', id), body);
    await appendAuditLog(actor, 'RECORD_SMS_CREDIT_PURCHASE', 'smsCreditPurchases', id, undefined, body);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `smsCreditPurchases/${id}`);
  }
}

export async function recordSmsReconciliation(
  actor: UserProfile,
  rec: Omit<SmsBalanceReconciliation, 'id' | 'verifiedBy' | 'createdAt'>
): Promise<void> {
  const id = makeSafeId('rec');
  const body = {
    ...rec,
    verifiedBy: actor.uid,
    createdAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'smsBalanceReconciliations', id), body);
    await appendAuditLog(actor, 'RECONCILE_SMS_BALANCE', 'smsBalanceReconciliations', id, undefined, body);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `smsBalanceReconciliations/${id}`);
  }
}

export async function saveReportRecord(
  actor: UserProfile,
  report: Omit<ReportRecord, 'id' | 'generatedBy' | 'generatedByName' | 'createdAt'>
): Promise<void> {
  const id = makeSafeId('rpt');
  const body = {
    ...report,
    generatedBy: actor.uid,
    generatedByName: actor.fullName,
    createdAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'reportRecords', id), body);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reportRecords/${id}`);
  }
}

export async function createSyncConflict(
  actor: UserProfile,
  conflict: Omit<SyncConflict, 'id' | 'createdAt'>
): Promise<void> {
  const id = makeSafeId('cnf');
  const body = {
    ...conflict,
    createdAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'syncConflicts', id), body);
    await appendAuditLog(actor, 'FLAG_SYNC_CONFLICT', 'syncConflicts', id, undefined, body);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `syncConflicts/${id}`);
  }
}

export async function resolveSyncConflictRecord(
  actor: UserProfile,
  conflict: SyncConflict,
  resolutionStatus: SyncConflict['status'],
  notes: string
): Promise<void> {
  const now = new Date().toISOString();
  const updated = {
    ...conflict,
    status: resolutionStatus,
    resolvedBy: actor.uid,
    resolutionNotes: notes,
    resolvedAt: now,
  };
  const { id: _omit, ...body } = updated;
  try {
    await setDoc(doc(db, 'syncConflicts', conflict.id), body);
    await appendAuditLog(actor, 'RESOLVE_SYNC_CONFLICT', 'syncConflicts', conflict.id, conflict, updated, notes);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `syncConflicts/${conflict.id}`);
  }
}

export async function saveBackupMetadata(
  actor: UserProfile,
  label: string,
  summary: Record<string, number>,
  recordCount: number
): Promise<void> {
  const id = makeSafeId('bak');
  const body = {
    label,
    recordCount,
    summary,
    createdBy: actor.uid,
    createdByName: actor.fullName,
    createdAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'backups', id), body);
    await appendAuditLog(actor, 'CREATE_BACKUP_SNAPSHOT', 'backups', id, undefined, body);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `backups/${id}`);
  }
}

export async function seedStarterSaccoDemo(actor: UserProfile): Promise<void> {
  const now = new Date().toISOString();
  const batch = writeBatch(db);

  // Default role matrices
  for (const rm of DEFAULT_ROLE_MATRICES) {
    batch.set(doc(db, 'rolePermissions', rm.roleCode), {
      ...rm,
      updatedAt: now,
      updatedBy: actor.uid,
    });
  }

  // Default settings
  batch.set(doc(db, 'settings', 'sacco_config'), {
    ...DEFAULT_SETTINGS,
    saccoName: 'Twekembe Cooperative SACCO',
    updatedAt: now,
    updatedBy: actor.uid,
  });

  // 2 Groups
  const grp1Id = 'grp_twekembe_central';
  const grp2Id = 'grp_kyebando_women';
  batch.set(doc(db, 'groups', grp1Id), {
    groupCode: 'GRP-001',
    name: 'Twekembe Central',
    chairpersonName: 'Samuel Mukasa',
    chairpersonPhone: '+256772410100',
    nabakyalaName: 'Grace Namukasa',
    nabakyalaPhone: '+256701410101',
    registrationDate: '2025-01-10',
    isActive: true,
    createdBy: actor.uid,
    createdAt: now,
    updatedAt: now,
  });
  batch.set(doc(db, 'groups', grp2Id), {
    groupCode: 'GRP-002',
    name: 'Kyebando Rising',
    chairpersonName: 'Sarah Nabatanzi',
    chairpersonPhone: '+256774882210',
    nabakyalaName: 'Ruth Nakato',
    nabakyalaPhone: '+256752882211',
    registrationDate: '2025-02-04',
    isActive: true,
    createdBy: actor.uid,
    createdAt: now,
    updatedAt: now,
  });

  // 2 Core Savings Categories: Saving (reflected in SMS) & MUNOMUKABI (recorded only, excluded from SMS)
  batch.set(doc(db, 'savingsCategories', 'cat_saving'), {
    code: 'CAT-SAVING',
    name: 'Saving',
    description: 'Primary weekly member saving — weekly payment & total balance are sent via SMS',
    scope: 'sacco_wide',
    contributionRule: 'flexible',
    targetAmountUgx: 500000,
    isActive: true,
    sortOrder: 1,
    createdBy: actor.uid,
    createdAt: now,
    updatedAt: now,
  });
  batch.set(doc(db, 'savingsCategories', 'cat_munomukabi'), {
    code: 'CAT-MUNOMUKABI',
    name: 'MUNOMUKABI',
    description: 'Munomukabi contribution — recorded in ledger & reports only, not included in SMS messages',
    scope: 'sacco_wide',
    contributionRule: 'flexible',
    isActive: true,
    sortOrder: 2,
    createdBy: actor.uid,
    createdAt: now,
    updatedAt: now,
  });

  // 5 Members
  const starterMembers = [
    { id: 'mem_0001', code: 'MEM-0001', name: 'Josephat Ssemogerere', phone: '+256772112233', grp: grp1Id },
    { id: 'mem_0002', code: 'MEM-0002', name: 'Prossy Namazzi', phone: '+256702223344', grp: grp1Id },
    { id: 'mem_0003', code: 'MEM-0003', name: 'David Kiggundu', phone: '+256782334455', grp: grp1Id },
    { id: 'mem_0004', code: 'MEM-0004', name: 'Harriet Nansubuga', phone: '+256752445566', grp: grp2Id },
    { id: 'mem_0005', code: 'MEM-0005', name: 'Peter Wasswa', phone: '+256773556677', grp: grp2Id },
  ];
  for (const m of starterMembers) {
    batch.set(doc(db, 'members', m.id), {
      memberCode: m.code,
      fullName: m.name,
      phone: m.phone,
      currentGroupId: m.grp,
      registrationDate: '2025-01-15',
      status: 'active',
      createdBy: actor.uid,
      createdAt: now,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
    await appendAuditLog(actor, 'INITIALIZE_SACCO_WORKSPACE', 'settings', 'sacco_config', undefined, {
      groups: 2,
      categories: 3,
      members: 5,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'seedStarterSaccoDemo');
  }
}
