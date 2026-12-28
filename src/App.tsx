import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, writeBatch } from 'firebase/firestore';
import {
  AlertTriangle,
  Building2,
  ClipboardList,
  CreditCard,
  DatabaseBackup,
  FileSpreadsheet,
  FolderCog,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  RefreshCw,
  Settings,
  Shield,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  auth,
  authFetch,
  db,
  logOut,
  signInWithGoogle,
  testConnection,
} from './lib/firebase.ts';
import { useOnlineStatus } from './hooks/usePWAInstall.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { GroupsView } from './components/GroupsView.tsx';
import { MembersView } from './components/MembersView.tsx';
import { CategoriesView } from './components/CategoriesView.tsx';
import { WeeklySavingsView } from './components/WeeklySavingsView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { SmsModuleView } from './components/SmsModuleView.tsx';
import { AdminModuleView } from './components/AdminModuleView.tsx';
import type {
  AuditLog,
  BackupRecord,
  Member,
  MemberTransfer,
  OfflineQueuedSession,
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
} from './types/sacco.ts';
import {
  clearOfflineStorageForUser,
  enqueueOfflineSession,
  getQueuedSessions,
  loadLocalSnapshot,
  removeQueuedSession,
  saveLocalSnapshot,
} from './services/offlineDb.ts';
import {
  appendAuditLog,
  createSyncConflict,
  DEFAULT_SETTINGS,
  deleteCategory,
  deleteGroup,
  deleteTransactionWithRecalc,
  editTransactionWithRecalc,
  ensureUserProfile,
  fetchAllSaccoData,
  permanentlyDeleteMember,
  recordSmsCreditPurchase,
  recordSmsReconciliation,
  reopenWeeklySession,
  resolveSyncConflictRecord,
  saveBackupMetadata,
  saveCategory,
  saveGroup,
  saveMember,
  saveReportRecord,
  saveRoleMatrix,
  saveSettings,
  saveSmsBatchAndMessages,
  saveWeeklySessionAndTransactions,
  seedStarterSaccoDemo,
  transferMemberGroup,
  updateSingleSmsMessage,
  updateSmsBatchAndMessages,
  updateUserProfileAdmin,
} from './services/saccoData.ts';
import {
  DEFAULT_ROLE_MATRICES,
  getRoleLabel,
  hasPermission,
  isSuperAdminUser,
} from './utils/rbac.ts';
import { prepareSingleSegmentSms } from './utils/smsSegment.ts';
import {
  getCurrentDateDetails,
  isSmsEligibleCategoryName,
  normalizeUgandaPhone,
  sumUgx,
} from './utils/ugx.ts';

type NavTab =
  | 'dashboard'
  | 'groups'
  | 'members'
  | 'categories'
  | 'weekly'
  | 'reports'
  | 'sms-centre'
  | 'sms-credits'
  | 'failed-sms'
  | 'users'
  | 'audit'
  | 'settings'
  | 'backups'
  | 'sync';

function SaccoWorkspace() {
  const isOnline = useOnlineStatus();
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState('');
  const [loadingData, setLoadingData] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'syncing' | 'offline' | 'error'>('synced');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [weeklyContext, setWeeklyContext] = useState<{
    groupId?: string;
    weekNumber?: number;
    memberId?: string;
  }>({});
  const [memberGroupFilter, setMemberGroupFilter] = useState<string | undefined>(undefined);
  const [memberAccountId, setMemberAccountId] = useState<string | undefined>(undefined);

  // Domain State
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS);
  const [roleMatrices, setRoleMatrices] = useState<RolePermissionMatrix[]>(DEFAULT_ROLE_MATRICES);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [groups, setGroups] = useState<SavingsGroup[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [transfers, setTransfers] = useState<MemberTransfer[]>([]);
  const [categories, setCategories] = useState<SavingsCategory[]>([]);
  const [sessions, setSessions] = useState<WeeklySession[]>([]);
  const [transactions, setTransactions] = useState<SavingsTransaction[]>([]);
  const [smsBatches, setSmsBatches] = useState<SmsBatch[]>([]);
  const [smsMessages, setSmsMessages] = useState<SmsMessage[]>([]);
  const [creditPurchases, setCreditPurchases] = useState<SmsCreditPurchase[]>([]);
  const [reconciliations, setReconciliations] = useState<SmsBalanceReconciliation[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [queuedSessions, setQueuedSessions] = useState<OfflineQueuedSession[]>([]);

  const loadWorkspaceData = useCallback(
    async (user: UserProfile) => {
      setLoadingData(true);
      try {
        const queued = await getQueuedSessions(user.uid);
        setQueuedSessions(queued);

        if (!navigator.onLine) {
          const cached = await loadLocalSnapshot(user.uid);
          if (cached) {
            if (cached.settings) setSettings(cached.settings);
            setGroups(cached.groups);
            setMembers(cached.members);
            setCategories(cached.categories);
            setSessions(cached.sessions);
            setTransactions(cached.transactions);
          }
          setSyncStatus('offline');
          return;
        }

        const data = await fetchAllSaccoData(user);
        setSettings(data.settings);
        setRoleMatrices(data.roleMatrices);
        setUsers(data.users);
        setGroups(data.groups);
        setMembers(data.members);
        setTransfers(data.transfers);
        setCategories(data.categories);
        setSessions(data.sessions);
        setTransactions(data.transactions);
        setSmsBatches(data.smsBatches);
        setSmsMessages(data.smsMessages);
        setCreditPurchases(data.creditPurchases);
        setReconciliations(data.reconciliations);
        setReports(data.reports);
        setConflicts(data.conflicts);
        setAuditLogs(data.auditLogs);
        setBackups(data.backups);

        await saveLocalSnapshot({
          uid: user.uid,
          syncedAt: new Date().toISOString(),
          settings: data.settings,
          groups: data.groups,
          members: data.members,
          categories: data.categories,
          sessions: data.sessions,
          transactions: data.transactions,
        });
        setSyncStatus('synced');
      } catch (err) {
        console.error('Workspace load failed:', err);
        const cached = await loadLocalSnapshot(user.uid);
        if (cached) {
          if (cached.settings) setSettings(cached.settings);
          setGroups(cached.groups);
          setMembers(cached.members);
          setCategories(cached.categories);
          setSessions(cached.sessions);
          setTransactions(cached.transactions);
        }
        setSyncStatus(navigator.onLine ? 'error' : 'offline');
      } finally {
        setLoadingData(false);
      }
    },
    []
  );

  // Sync queued offline weekly sessions when back online
  const processSyncQueue = useCallback(async () => {
    if (!currentUser || !navigator.onLine) return;
    const queued = await getQueuedSessions(currentUser.uid);
    if (queued.length === 0) return;

    setSyncStatus('syncing');
    for (const item of queued) {
      try {
        const serverSnap = await getDoc(doc(db, 'weeklySessions', item.session.id));
        if (serverSnap.exists()) {
          const serverData = serverSnap.data() as WeeklySession;
          if (serverData.version > item.baseServerVersion) {
            await createSyncConflict(currentUser, {
              sessionId: item.session.id,
              groupId: item.session.groupId,
              groupName: item.session.groupNameSnapshot,
              year: item.session.year,
              weekNumber: item.session.weekNumber,
              serverVersion: serverData.version,
              serverSnapshot: serverData as unknown as Record<string, unknown>,
              offlinePayload: {
                session: item.session,
                transactions: item.transactions,
              },
              submittedBy: currentUser.uid,
              submittedByName: currentUser.fullName,
              status: 'pending_review',
            });
            await removeQueuedSession(item.localId);
            continue;
          }
        }
        await saveWeeklySessionAndTransactions(
          currentUser,
          item.session,
          item.transactions,
          [],
          'OFFLINE_SYNC_WEEKLY_SESSION'
        );
        await removeQueuedSession(item.localId);
      } catch (err) {
        console.error('Sync item error:', err);
        setSyncStatus('error');
      }
    }
    await loadWorkspaceData(currentUser);
  }, [currentUser, loadWorkspaceData]);

  useEffect(() => {
    let active = true;
    void testConnection();
    const safetyTimer = window.setTimeout(() => {
      if (active) {
        setAuthReady(true);
      }
    }, 8000);

    const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const t = window.setTimeout(() => reject(new Error(label)), ms);
        promise.then(
          (val) => {
            window.clearTimeout(t);
            resolve(val);
          },
          (err) => {
            window.clearTimeout(t);
            reject(err);
          }
        );
      });

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      window.clearTimeout(safetyTimer);
      if (!active) return;
      if (!fbUser) {
        setCurrentUser(null);
        setAuthReady(true);
        return;
      }
      try {
        const profile = await withTimeout(
          ensureUserProfile(fbUser.uid, fbUser.email || '', fbUser.displayName || ''),
          10000,
          'Timed out connecting to your account database. Please check your connection or Firestore rules.'
        );
        if (!active) return;
        setCurrentUser(profile);
        setAuthReady(true);
        void loadWorkspaceData(profile);
      } catch (err) {
        if (!active) return;
        setAuthError(err instanceof Error ? err.message : 'Unable to load user profile');
        setAuthReady(true);
      }
    });
    return () => {
      active = false;
      window.clearTimeout(safetyTimer);
      unsub();
    };
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (!isOnline) {
      setSyncStatus('offline');
    } else if (currentUser && (settings.offlineSyncSettings?.autoSyncOnReconnect ?? true)) {
      processSyncQueue();
    }
  }, [isOnline, currentUser, settings.offlineSyncSettings?.autoSyncOnReconnect, processSyncQueue]);

  // SMS Credit Calculations
  const totalPurchasedCredits = useMemo(
    () => sumUgx(creditPurchases.map((c) => c.creditsPurchased)),
    [creditPurchases]
  );
  const successfulConsumedCredits = useMemo(
    () =>
      smsMessages.filter((m) => ['submitted', 'accepted', 'delivered'].includes(m.status)).length,
    [smsMessages]
  );
  const reservedCredits = useMemo(
    () => sumUgx(smsBatches.map((b) => b.reservedCredits || 0)),
    [smsBatches]
  );
  const estimatedSmsBalance = Math.max(
    0,
    totalPurchasedCredits - successfulConsumedCredits - reservedCredits
  );

  // Permissions
  const isSuperAdmin = isSuperAdminUser(currentUser);
  const canManageGroups = hasPermission(currentUser, roleMatrices, 'manage_groups');
  const canManageMembers = hasPermission(currentUser, roleMatrices, 'manage_members');
  const canManageCategories = hasPermission(currentUser, roleMatrices, 'manage_categories');
  const canRecordWeekly = hasPermission(currentUser, roleMatrices, 'record_weekly');
  const canFinalizeWeekly = hasPermission(currentUser, roleMatrices, 'finalize_weekly');
  const canReopenWeekly = hasPermission(currentUser, roleMatrices, 'reopen_weekly');
  const canCorrectTx = hasPermission(currentUser, roleMatrices, 'correct_transactions');
  const canApproveSms = hasPermission(currentUser, roleMatrices, 'approve_sms');
  const canManageCredits = hasPermission(currentUser, roleMatrices, 'manage_sms_credits');
  const canExportReports = hasPermission(currentUser, roleMatrices, 'export_reports');
  const canManageUsers = hasPermission(currentUser, roleMatrices, 'manage_users');
  const canViewAudit = hasPermission(currentUser, roleMatrices, 'view_audit');
  const canManageSettings = hasPermission(currentUser, roleMatrices, 'manage_settings');
  const canManageBackups = hasPermission(currentUser, roleMatrices, 'manage_backups');

  const pendingConflictsCount = conflicts.filter((c) => c.status === 'pending_review').length;

  const syncStateLabel = !isOnline
    ? 'Offline Mode'
    : syncStatus === 'syncing'
    ? 'Synchronizing...'
    : pendingConflictsCount > 0
    ? 'Conflict Review Needed'
    : syncStatus === 'error'
    ? 'Sync Attention Needed'
    : 'Fully Synchronized';

  const buildSmsBatchAndMessagesForSession = (
    session: WeeklySession,
    freshSessionTxs?: SavingsTransaction[]
  ): {
    batchDoc: SmsBatch;
    messages: SmsMessage[];
    alreadySentIds: Set<string>;
    unpaidSkippedCount: number;
  } | null => {
    if (!currentUser) return null;
    const grp = groups.find((g) => g.id === session.groupId);
    if (!grp) return null;
    const sessionTxs = freshSessionTxs ?? transactions.filter((t) => t.sessionId === session.id);
    const mergedTransactions = freshSessionTxs
      ? [...transactions.filter((t) => t.sessionId !== session.id), ...freshSessionTxs]
      : transactions;
    const activeGroupMembers = members.filter(
      (m) => m.currentGroupId === grp.id && m.status === 'active'
    );

    const smsTargetCategory = settings.smsContentOptions.smsCategoryName || 'Saving';
    const includeOtherCats = Boolean(settings.smsContentOptions.includeExtraCategories);

    const batchId = `smsb_${session.id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    const existingBatch = smsBatches.find((b) => b.id === batchId);
    const existingMsgMap = new Map(
      smsMessages.filter((m) => m.batchId === batchId).map((m) => [m.id, m])
    );
    const alreadySentIds = new Set<string>();
    const now = new Date().toISOString();
    let unpaidSkippedCount = 0;

    const preparedMessages: SmsMessage[] = [];

    for (const mem of activeGroupMembers) {
      const msgId = `smsm_${session.id}_${mem.id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      const existingMsg = existingMsgMap.get(msgId);
      if (
        existingMsg &&
        ['submitted', 'accepted', 'delivered'].includes(existingMsg.status)
      ) {
        alreadySentIds.add(msgId);
        preparedMessages.push(existingMsg);
        continue;
      }

      const mWeekTxsAll = sessionTxs.filter((t) => t.memberId === mem.id);
      const mAllTxsAll = mergedTransactions.filter((t) => t.memberId === mem.id);

      // Strictly filter SMS figures to the configured category (default: "Saving").
      // MUNOMUKABI and all other categories stay recorded in the ledger & reports only.
      const mWeekSavingTxs = mWeekTxsAll.filter((t) =>
        isSmsEligibleCategoryName(t.categoryNameSnapshot, smsTargetCategory)
      );
      const mAllSavingTxs = mAllTxsAll.filter((t) =>
        isSmsEligibleCategoryName(t.categoryNameSnapshot, smsTargetCategory)
      );

      const weekTotal = sumUgx(mWeekSavingTxs.map((t) => t.amountUgx));
      const allMemberSaved = sumUgx(mAllSavingTxs.map((t) => t.amountUgx));

      let extraCatsSummary: string | undefined;
      let extraCatsTotal = 0;
      if (includeOtherCats) {
        const otherByCat = new Map<string, number>();
        for (const t of mWeekTxsAll) {
          if (!isSmsEligibleCategoryName(t.categoryNameSnapshot, smsTargetCategory)) {
            otherByCat.set(
              t.categoryNameSnapshot,
              (otherByCat.get(t.categoryNameSnapshot) || 0) + t.amountUgx
            );
            extraCatsTotal += t.amountUgx;
          }
        }
        const entries = Array.from(otherByCat.entries()).filter(([, amt]) => amt > 0);
        if (entries.length > 0) {
          extraCatsSummary = entries
            .map(([name, amt]) => `${name.slice(0, 8)}:${amt.toLocaleString()}`)
            .join(' ');
        }
      }

      // Skip members with zero amount paid/saved this week — never queue or send them an SMS.
      const hasPaidEligibleAmount = weekTotal > 0 || (includeOtherCats && extraCatsTotal > 0);
      if (!hasPaidEligibleAmount) {
        unpaidSkippedCount += 1;
        if (existingMsg) {
          preparedMessages.push({
            ...existingMsg,
            segmentCount: Math.min(1, Math.max(0, existingMsg.segmentCount || 0)),
            finalMessage: (existingMsg.finalMessage || '').slice(0, 160),
            status: 'blocked',
            failureReason: `No ${smsTargetCategory} amount paid this week — SMS skipped`.slice(0, 220),
            updatedAt: now,
          });
        }
        continue;
      }

      const prepared = prepareSingleSegmentSms({
        saccoName: settings.saccoName,
        memberName: mem.fullName,
        groupName: grp.name,
        weekNumber: session.weekNumber,
        year: session.year,
        recordingDate: session.recordingDate,
        weekTotalUgx: weekTotal,
        primaryCategoryName: smsTargetCategory,
        primaryCategoryUgx: weekTotal,
        extraCategoriesSummary: extraCatsSummary,
        accumulatedBalanceUgx: allMemberSaved,
        options: settings.smsContentOptions,
      });

      const phoneCheck = normalizeUgandaPhone(mem.phone);
      const isBlocked = prepared.blocked || !phoneCheck.valid;
      const failureReason = (!phoneCheck.valid
        ? phoneCheck.reason
        : prepared.blocked
        ? prepared.blockReason
        : undefined)?.slice(0, 220);

      // Keep Firestore document compliant with isValidSmsMessage even when blocked for length
      const safeSegmentCount = isBlocked
        ? Math.min(1, Math.max(0, prepared.analysis.segmentCount || 0))
        : prepared.analysis.segmentCount;

      preparedMessages.push({
        id: msgId,
        batchId,
        sessionId: session.id,
        groupId: grp.id,
        groupName: grp.name.slice(0, 120),
        year: session.year,
        weekNumber: session.weekNumber,
        memberId: mem.id,
        memberName: mem.fullName.slice(0, 120),
        recipientPhone: (phoneCheck.normalized || mem.phone || '').slice(0, 32),
        originalMessage: (prepared.originalMessage || '').slice(0, 640),
        finalMessage: (prepared.finalMessage || '').slice(0, 160),
        encoding: prepared.analysis.encoding,
        charCount: Math.min(640, Math.max(0, prepared.analysis.charCount || 0)),
        segmentCount: safeSegmentCount,
        omittedFields: (prepared.omittedFields || []).slice(0, 10),
        idempotencyKey: (existingMsg?.idempotencyKey || `idem_${session.id}_${mem.id}`).slice(0, 160),
        status: isBlocked ? 'blocked' : 'pending',
        ...(failureReason ? { failureReason } : {}),
        retryCount: existingMsg?.retryCount ?? 0,
        ...(existingMsg?.retryHistory ? { retryHistory: existingMsg.retryHistory.slice(-20) } : {}),
        createdAt: existingMsg?.createdAt || now,
        updatedAt: now,
      });
    }

    const eligibleCount = preparedMessages.filter((m) => m.status === 'pending').length;
    const blockedCount = preparedMessages.filter((m) => m.status === 'blocked').length;
    const sentCount = preparedMessages.filter((m) =>
      ['submitted', 'accepted', 'delivered'].includes(m.status)
    ).length;

    const batchDoc: SmsBatch = {
      id: batchId,
      sessionId: session.id,
      groupId: grp.id,
      groupNameSnapshot: grp.name.slice(0, 120),
      year: session.year,
      weekNumber: session.weekNumber,
      status:
        eligibleCount === 0 && blockedCount > 0 && sentCount === 0
          ? 'blocked'
          : eligibleCount === 0 && sentCount > 0
          ? 'completed'
          : 'prepared',
      totalMessages: preparedMessages.length,
      eligibleMessages: eligibleCount,
      blockedMessages: blockedCount,
      estimatedCredits: eligibleCount,
      reservedCredits: 0,
      sentCount,
      failedCount: 0,
      templateVersion: settings.smsContentOptions?.templateVersion ?? 1,
      createdBy: existingBatch?.createdBy || currentUser.uid,
      createdAt: existingBatch?.createdAt || now,
      updatedAt: now,
    };

    return { batchDoc, messages: preparedMessages, alreadySentIds, unpaidSkippedCount };
  };

  const handlePrepareSmsBatchForSession = async (
    session: WeeklySession,
    freshSessionTxs?: SavingsTransaction[]
  ) => {
    if (!currentUser) return;
    const built = buildSmsBatchAndMessagesForSession(session, freshSessionTxs);
    if (!built || built.messages.length === 0) return;
    await saveSmsBatchAndMessages(currentUser, built.batchDoc, built.messages);
    await loadWorkspaceData(currentUser);
  };

  const handleSendGroupSmsNow = async (
    session: WeeklySession,
    freshSessionTxs: SavingsTransaction[]
  ): Promise<{
    sentCount: number;
    failedCount: number;
    skippedCount: number;
    unpaidSkippedCount?: number;
    message?: string;
  }> => {
    if (!currentUser) {
      throw new Error('Please sign in first.');
    }
    if (!canApproveSms) {
      throw new Error('Only Administrator or Super Administrator can send SMS batches.');
    }
    if (!navigator.onLine) {
      throw new Error('You are currently offline. Connect to the internet to send SMS messages.');
    }

    const built = buildSmsBatchAndMessagesForSession(session, freshSessionTxs);
    if (!built) {
      throw new Error('Could not find the selected group.');
    }

    const { batchDoc, messages: preparedMessages, alreadySentIds, unpaidSkippedCount } = built;
    const toSend = preparedMessages.filter(
      (m) => m.status === 'pending' && m.segmentCount <= 1 && !alreadySentIds.has(m.id)
    );
    const skippedCount = preparedMessages.length - toSend.length;

    if (toSend.length === 0) {
      return {
        sentCount: alreadySentIds.size,
        failedCount: 0,
        skippedCount,
        unpaidSkippedCount,
        message:
          alreadySentIds.size > 0
            ? `All ${alreadySentIds.size} paid member(s) already received an SMS for this week (${unpaidSkippedCount} skipped with no payment).`
            : `No SMS sent: ${unpaidSkippedCount} member(s) had no ${settings.smsContentOptions.smsCategoryName || 'Saving'} amount paid this week.`,
      };
    }

    // Note: For BulkSMS Uganda, live credits (including free 5 test credits & web dashboard top-ups)
    // live on the API account rather than local Firestore creditPurchases, so do not block locally.

    // 1. Save/prepare batch & eligible messages first (respects Firestore rules create/update checks)
    await saveSmsBatchAndMessages(currentUser, batchDoc, preparedMessages);

    const now = new Date().toISOString();
    const sendingBatch: SmsBatch = {
      ...batchDoc,
      status: 'sending',
      reservedCredits: toSend.length,
      approvedBy: currentUser.uid,
      approvedByName: currentUser.fullName,
      approvedAt: now,
      updatedAt: now,
    };
    await updateSmsBatchAndMessages(
      currentUser,
      sendingBatch,
      preparedMessages,
      'APPROVE_AND_RESERVE_GROUP_SMS'
    );

    // 2. Dispatch single-segment personalized messages via BulkSMS Uganda backend proxy
    const resp = await authFetch('/api/sms/send-batch', {
      method: 'POST',
      body: JSON.stringify({
        gateway: settings.smsGateway,
        senderId: settings.smsSenderId,
        messages: toSend.map((m) => {
          const mWeekTxs = (freshSessionTxs ?? transactions.filter((t) => t.sessionId === session.id)).filter(
            (t) => t.memberId === m.memberId
          );
          const smsTargetCategory = settings.smsContentOptions.smsCategoryName || 'Saving';
          const includeOtherCats = Boolean(settings.smsContentOptions.includeExtraCategories);
          const weekAmountUgx = includeOtherCats
            ? sumUgx(mWeekTxs.map((t) => t.amountUgx))
            : sumUgx(
                mWeekTxs
                  .filter((t) =>
                    isSmsEligibleCategoryName(t.categoryNameSnapshot, smsTargetCategory)
                  )
                  .map((t) => t.amountUgx)
              );
          return {
            id: m.id,
            to: m.recipientPhone,
            message: m.finalMessage,
            encoding: m.encoding,
            segmentCount: m.segmentCount,
            weekAmountUgx,
          };
        }),
      }),
    });

    const json = (await resp.json()) as {
      provider?: string;
      outcomes?: Array<{
        id: string;
        status: 'submitted' | 'accepted' | 'failed';
        providerMessageId?: string;
        providerCostUgx?: number;
        failureReason?: string;
      }>;
      error?: string;
    };

    if (!resp.ok || !json.outcomes) {
      throw new Error(json.error || `SMS gateway request failed (HTTP ${resp.status})`);
    }

    const outcomeMap = new Map(json.outcomes.map((o) => [o.id, o]));
    const finishTime = new Date().toISOString();
    const updatedMsgs: SmsMessage[] = preparedMessages.map((m) => {
      const out = outcomeMap.get(m.id);
      if (!out) return m;
      return {
        ...m,
        status: out.status,
        providerName: json.provider || 'bulksms_uganda',
        ...(out.providerMessageId ? { providerMessageId: out.providerMessageId } : {}),
        ...(out.providerCostUgx !== undefined ? { providerCostUgx: out.providerCostUgx } : {}),
        ...(out.failureReason ? { failureReason: out.failureReason.slice(0, 220) } : {}),
        lastAttemptAt: finishTime,
        updatedAt: finishTime,
      };
    });

    const sentNow = json.outcomes.filter((o) =>
      ['submitted', 'accepted'].includes(o.status)
    ).length;
    const failedNow = json.outcomes.filter((o) => o.status === 'failed').length;
    const totalSent = updatedMsgs.filter((m) =>
      ['submitted', 'accepted', 'delivered'].includes(m.status)
    ).length;
    const totalFailed = updatedMsgs.filter((m) => m.status === 'failed').length;
    const firstFailureReason = json.outcomes.find((o) => o.status === 'failed')?.failureReason;

    await updateSmsBatchAndMessages(
      currentUser,
      {
        ...sendingBatch,
        status: 'completed',
        reservedCredits: 0,
        sentCount: totalSent,
        failedCount: totalFailed,
        updatedAt: finishTime,
      },
      updatedMsgs,
      'DISPATCH_GROUP_SMS_COMPLETE'
    );

    await loadWorkspaceData(currentUser);
    return {
      sentCount: sentNow,
      failedCount: failedNow,
      skippedCount,
      unpaidSkippedCount,
      message:
        failedNow > 0 && sentNow === 0 && firstFailureReason
          ? `SMS not sent (${failedNow} failed): ${firstFailureReason}`
          : `SMS completed: ${sentNow} sent, ${failedNow} failed, ${unpaidSkippedCount} skipped (no payment this week)${alreadySentIds.size > 0 ? `, ${alreadySentIds.size} already sent` : ''}.`,
    };
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-600 text-center space-y-2">
          <div>Checking sign-in status...</div>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 space-y-6">
          <div className="space-y-2">
            <div className="text-xs text-emerald-700 font-medium">
              Ugandan Group Savings Ledger
            </div>
            <h1 className="text-2xl font-semibold text-slate-900">SACCO Ledger Pro</h1>
            <p className="text-sm text-slate-600">
              Sign in with your verified Google account to manage group savings, weekly Excel workbooks, single-segment SMS alerts, and offline sync.
            </p>
          </div>
          {authError && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {authError}
            </div>
          )}
          <button
            type="button"
            onClick={async () => {
              setAuthError('');
              try {
                await signInWithGoogle();
              } catch (err) {
                setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled');
              }
            }}
            className="w-full py-2.5 px-4 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
          >
            Sign In with Google
          </button>
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>UGX · Jan–Dec · 52 Weeks</span>
            <PWAInstallButton />
          </div>
        </div>
      </div>
    );
  }

  const navSections: Array<{
    title: string;
    items: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }>;
  }> = [
    {
      title: 'Operations',
      items: [
        { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'groups', label: 'Groups', icon: Building2 },
        { id: 'members', label: 'Members & Accounts', icon: Users },
        { id: 'categories', label: 'Savings Categories', icon: FolderCog },
        { id: 'weekly', label: 'Record Member Payments', icon: ClipboardList },
      ],
    },
    {
      title: 'Communications',
      items: [
        { id: 'sms-centre', label: 'SMS Notification Centre', icon: MessageSquare },
        { id: 'sms-credits', label: 'SMS Credit Management', icon: CreditCard },
        { id: 'failed-sms', label: 'Failed SMS Management', icon: AlertTriangle },
      ],
    },
    {
      title: 'Reports',
      items: [{ id: 'reports', label: 'Excel & Annual Reports', icon: FileSpreadsheet }],
    },
    {
      title: 'Administration',
      items: [
        { id: 'sync', label: 'Offline & Sync Queue', icon: RefreshCw },
        { id: 'users', label: 'Users & Roles', icon: Shield },
        { id: 'audit', label: 'Audit Trail', icon: ClipboardList },
        { id: 'settings', label: 'System Settings', icon: Settings },
        { id: 'backups', label: 'Backup & Restore', icon: DatabaseBackup },
      ],
    },
  ];

  const todayInfo = getCurrentDateDetails();
  const currentNavLabel =
    navSections.flatMap((s) => s.items).find((i) => i.id === activeTab)?.label || 'Dashboard';

  const mobileNavItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
    { id: 'groups', label: 'Groups', icon: Building2 },
    { id: 'weekly', label: 'Record', icon: ClipboardList },
    { id: 'members', label: 'Members', icon: Users },
  ];

  return (
    <div className="min-h-screen bg-[#F3F7F5] flex">
      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/45 backdrop-blur-[2px] lg:hidden no-print"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-68 max-w-[82vw] bg-[#063B2E] text-emerald-50 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 no-print ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-emerald-800/70">
          <span className="font-display font-semibold text-base tracking-tight text-white truncate">
            {settings.saccoName}
          </span>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center text-emerald-200 hover:text-white"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {navSections.map((section) => (
            <div key={section.title} className="space-y-1">
              <div className="px-3 text-[11px] font-medium text-emerald-300/80">
                {section.title}
              </div>
              {section.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'weekly') {
                        setWeeklyContext({});
                      }
                      if (item.id === 'members') {
                        setMemberAccountId(undefined);
                      }
                      setActiveTab(item.id);
                      setSidebarOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[42px] text-sm rounded-xl transition-colors text-left ${
                      active
                        ? 'bg-emerald-500 text-white font-semibold'
                        : 'text-emerald-100/90 hover:bg-emerald-900/70 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-emerald-800/70 space-y-3">
          <div className="text-xs">
            <div className="font-semibold text-white truncate">{currentUser.fullName}</div>
            <div className="text-emerald-200/80 truncate">{getRoleLabel(currentUser.role)}</div>
          </div>
          <button
            type="button"
            onClick={async () => {
              await clearOfflineStorageForUser(currentUser.uid);
              await logOut();
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 min-h-[42px] text-xs font-medium text-white bg-emerald-900/80 hover:bg-emerald-800 rounded-xl transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-14 sm:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden min-h-[44px] min-w-[44px] -ml-1 flex items-center justify-center text-slate-700 hover:text-emerald-800"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 truncate leading-tight">
                {currentNavLabel}
              </div>
              <div className="hidden sm:block text-xs text-slate-500 truncate">
                {todayInfo.displayLabel}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('sync')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-xl border whitespace-nowrap ${
                !isOnline
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : pendingConflictsCount > 0
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-800'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{syncStateLabel}</span>
              <span className="sm:hidden">{isOnline ? 'Synced' : 'Offline'}</span>
            </button>
            <PWAInstallButton />
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-6 lg:p-8 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          {loadingData && groups.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Synchronizing SACCO records...
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  settings={settings}
                  groups={groups}
                  members={members}
                  categories={categories}
                  sessions={sessions}
                  transactions={transactions}
                  smsBatches={smsBatches}
                  smsMessages={smsMessages}
                  estimatedSmsBalance={estimatedSmsBalance}
                  syncStateLabel={syncStateLabel}
                  queuedCount={queuedSessions.length}
                  conflictCount={pendingConflictsCount}
                  onNavigate={(tab, ctx) => {
                    if (ctx) setWeeklyContext(ctx);
                    setActiveTab(tab as NavTab);
                  }}
                  canSeedDemo={isSuperAdmin || currentUser.role === 'admin'}
                  onSeedDemo={async () => {
                    await seedStarterSaccoDemo(currentUser);
                    await loadWorkspaceData(currentUser);
                  }}
                />
              )}

              {activeTab === 'groups' && (
                <GroupsView
                  groups={groups}
                  members={members}
                  sessions={sessions}
                  transactions={transactions}
                  canManage={canManageGroups}
                  canManageMembers={canManageMembers}
                  canRecordWeekly={canRecordWeekly}
                  isSuperAdmin={isSuperAdmin}
                  onSaveGroup={async (payload, prev) => {
                    await saveGroup(currentUser, payload, prev);
                    await loadWorkspaceData(currentUser);
                  }}
                  onDeleteGroup={async (grp, reason) => {
                    await deleteGroup(currentUser, grp, reason);
                    await loadWorkspaceData(currentUser);
                  }}
                  onSaveMember={async (payload, prev) => {
                    await saveMember(currentUser, payload, prev);
                    await loadWorkspaceData(currentUser);
                  }}
                  onPermanentDeleteMember={async (mem, reason) => {
                    await permanentlyDeleteMember(currentUser, mem, reason);
                    await loadWorkspaceData(currentUser);
                  }}
                  onOpenMembersForGroup={(gid) => {
                    setMemberAccountId(undefined);
                    setMemberGroupFilter(gid);
                    setActiveTab('members');
                  }}
                  onOpenWeeklyForGroup={(gid, mid) => {
                    setWeeklyContext({ groupId: gid, ...(mid ? { memberId: mid } : {}) });
                    setActiveTab('weekly');
                  }}
                  onOpenMemberAccount={(mid) => {
                    setMemberAccountId(mid);
                    setActiveTab('members');
                  }}
                />
              )}

              {activeTab === 'members' && (
                <MembersView
                  currentUser={currentUser}
                  settings={settings}
                  groups={groups}
                  members={members}
                  transfers={transfers}
                  categories={categories}
                  sessions={sessions}
                  transactions={transactions}
                  initialGroupFilter={memberGroupFilter}
                  initialMemberId={memberAccountId}
                  canManage={canManageMembers}
                  canCorrectTx={canCorrectTx}
                  isSuperAdmin={isSuperAdmin}
                  onSaveMember={async (payload, prev) => {
                    await saveMember(currentUser, payload, prev);
                    await loadWorkspaceData(currentUser);
                  }}
                  onTransferMember={async (mem, fromG, toG, reason) => {
                    await transferMemberGroup(currentUser, mem, fromG, toG, reason);
                    await loadWorkspaceData(currentUser);
                  }}
                  onPermanentDeleteMember={async (mem, reason) => {
                    await permanentlyDeleteMember(currentUser, mem, reason);
                    await loadWorkspaceData(currentUser);
                  }}
                  onEditTransaction={async (prevTx, updatedTx, reason) => {
                    const session = sessions.find((s) => s.id === prevTx.sessionId) || null;
                    const sessionTxsAfter = transactions
                      .filter((t) => t.sessionId === prevTx.sessionId)
                      .map((t) => (t.id === prevTx.id ? updatedTx : t));
                    await editTransactionWithRecalc(
                      currentUser,
                      prevTx,
                      updatedTx,
                      session,
                      sessionTxsAfter,
                      reason
                    );
                    await loadWorkspaceData(currentUser);
                  }}
                  onDeleteTransaction={async (tx, reason) => {
                    const session = sessions.find((s) => s.id === tx.sessionId) || null;
                    const remainingTxs = transactions.filter(
                      (t) => t.sessionId === tx.sessionId && t.id !== tx.id
                    );
                    await deleteTransactionWithRecalc(
                      currentUser,
                      tx,
                      session,
                      remainingTxs,
                      reason
                    );
                    await loadWorkspaceData(currentUser);
                  }}
                  onLogReportExport={async (rpt) => {
                    await saveReportRecord(currentUser, rpt);
                    await loadWorkspaceData(currentUser);
                  }}
                  onRecordPayment={
                    canRecordWeekly
                      ? (mem) => {
                          setWeeklyContext({ groupId: mem.currentGroupId, memberId: mem.id });
                          setActiveTab('weekly');
                        }
                      : undefined
                  }
                />
              )}

              {activeTab === 'categories' && (
                <CategoriesView
                  categories={categories}
                  groups={groups}
                  transactions={transactions}
                  smsCategoryName={settings.smsContentOptions.smsCategoryName || 'Saving'}
                  canManage={canManageCategories}
                  isSuperAdmin={isSuperAdmin}
                  onSaveCategory={async (payload, prev) => {
                    await saveCategory(currentUser, payload, prev);
                    await loadWorkspaceData(currentUser);
                  }}
                  onDeleteCategory={async (cat, reason) => {
                    await deleteCategory(currentUser, cat, reason);
                    await loadWorkspaceData(currentUser);
                  }}
                />
              )}

              {activeTab === 'weekly' && (
                <WeeklySavingsView
                  currentUser={currentUser}
                  settings={settings}
                  groups={groups}
                  members={members}
                  categories={categories}
                  sessions={sessions}
                  transactions={transactions}
                  initialGroupId={weeklyContext.groupId}
                  initialWeekNumber={weeklyContext.weekNumber}
                  initialMemberId={weeklyContext.memberId}
                  isOnline={isOnline}
                  canRecord={canRecordWeekly}
                  canFinalize={canFinalizeWeekly}
                  canReopen={canReopenWeekly}
                  canCorrect={canCorrectTx}
                  canApproveSms={canApproveSms}
                  canManageMembers={canManageMembers}
                  estimatedSmsBalance={estimatedSmsBalance}
                  onSaveWeekly={async ({
                    session,
                    transactionsToUpsert,
                    txIdsToDelete,
                    stageAction,
                    isOfflineQueued,
                    baseServerVersion,
                  }) => {
                    if (isOfflineQueued || !navigator.onLine) {
                      await enqueueOfflineSession(currentUser.uid, {
                        localId: session.id,
                        session,
                        transactions: transactionsToUpsert,
                        baseServerVersion,
                        queuedAt: new Date().toISOString(),
                        status: 'queued',
                      });
                      setSessions((prev) => [
                        ...prev.filter((s) => s.id !== session.id),
                        session,
                      ]);
                      setTransactions((prev) => [
                        ...prev.filter((t) => t.sessionId !== session.id),
                        ...transactionsToUpsert,
                      ]);
                      const q = await getQueuedSessions(currentUser.uid);
                      setQueuedSessions(q);
                      return;
                    }
                    const auditAction =
                      stageAction === 'correction'
                        ? 'POST_AUDITED_CORRECTION'
                        : session.status === 'finalized'
                        ? 'FINALIZE_WEEKLY_SESSION'
                        : 'SAVE_WEEKLY_DRAFT';
                    await saveWeeklySessionAndTransactions(
                      currentUser,
                      session,
                      transactionsToUpsert,
                      txIdsToDelete,
                      auditAction
                    );
                    await loadWorkspaceData(currentUser);
                  }}
                  onReopenSession={async (sess, reason) => {
                    await reopenWeeklySession(currentUser, sess, reason);
                    await loadWorkspaceData(currentUser);
                  }}
                  onPrepareSmsBatch={handlePrepareSmsBatchForSession}
                  onSendGroupSmsNow={handleSendGroupSmsNow}
                  onAddMemberToGroup={async (payload) => {
                    await saveMember(currentUser, payload);
                    await loadWorkspaceData(currentUser);
                  }}
                  onLogReportExport={async (rpt) => {
                    await saveReportRecord(currentUser, rpt);
                    await loadWorkspaceData(currentUser);
                  }}
                  onNavigateSms={() => setActiveTab('sms-centre')}
                  onNavigateTab={(tab) => setActiveTab(tab)}
                />
              )}

              {activeTab === 'reports' && (
                <ReportsView
                  settings={settings}
                  groups={groups}
                  members={members}
                  categories={categories}
                  sessions={sessions}
                  transactions={transactions}
                  reports={reports}
                  canExport={canExportReports}
                  onLogReportExport={async (rpt) => {
                    await saveReportRecord(currentUser, rpt);
                    await loadWorkspaceData(currentUser);
                  }}
                />
              )}

              {(activeTab === 'sms-centre' ||
                activeTab === 'sms-credits' ||
                activeTab === 'failed-sms') && (
                <SmsModuleView
                  activeSubTab={
                    activeTab === 'sms-credits'
                      ? 'credits'
                      : activeTab === 'failed-sms'
                      ? 'failed'
                      : 'centre'
                  }
                  currentUser={currentUser}
                  settings={settings}
                  groups={groups}
                  members={members}
                  smsBatches={smsBatches}
                  smsMessages={smsMessages}
                  transactions={transactions}
                  creditPurchases={creditPurchases}
                  reconciliations={reconciliations}
                  estimatedBalance={estimatedSmsBalance}
                  totalPurchased={totalPurchasedCredits}
                  successfulConsumed={successfulConsumedCredits}
                  isOnline={isOnline}
                  canApproveSms={canApproveSms}
                  canManageCredits={canManageCredits}
                  onUpdateBatchAndMessages={async (b, msgs, action) => {
                    await updateSmsBatchAndMessages(currentUser, b, msgs, action);
                    await loadWorkspaceData(currentUser);
                  }}
                  onUpdateSingleMessage={async (msg, action) => {
                    await updateSingleSmsMessage(currentUser, msg, action);
                    await loadWorkspaceData(currentUser);
                  }}
                  onUpdateMemberPhone={async (mem, newPhone) => {
                    await saveMember(
                      currentUser,
                      {
                        id: mem.id,
                        memberCode: mem.memberCode,
                        fullName: mem.fullName,
                        phone: newPhone,
                        currentGroupId: mem.currentGroupId,
                        registrationDate: mem.registrationDate,
                        status: mem.status,
                      },
                      mem
                    );
                    await loadWorkspaceData(currentUser);
                  }}
                  onRecordPurchase={async (p) => {
                    await recordSmsCreditPurchase(currentUser, p);
                    await loadWorkspaceData(currentUser);
                  }}
                  onRecordReconciliation={async (r) => {
                    await recordSmsReconciliation(currentUser, r);
                    await loadWorkspaceData(currentUser);
                  }}
                  onRebuildBatch={async (batch) => {
                    const sess = sessions.find((s) => s.id === batch.sessionId);
                    if (sess) await handlePrepareSmsBatchForSession(sess);
                  }}
                  onOpenSettings={() => setActiveTab('settings')}
                />
              )}

              {(activeTab === 'users' ||
                activeTab === 'audit' ||
                activeTab === 'settings' ||
                activeTab === 'backups' ||
                activeTab === 'sync') && (
                <AdminModuleView
                  activeSubTab={activeTab}
                  currentUser={currentUser}
                  settings={settings}
                  roleMatrices={roleMatrices}
                  users={users}
                  auditLogs={auditLogs}
                  backups={backups}
                  conflicts={conflicts}
                  queuedSessions={queuedSessions}
                  groups={groups}
                  members={members}
                  categories={categories}
                  sessions={sessions}
                  transactions={transactions}
                  isOnline={isOnline}
                  syncingNow={syncStatus === 'syncing'}
                  canManageUsers={canManageUsers}
                  canViewAudit={canViewAudit}
                  canManageSettings={canManageSettings}
                  canManageBackups={canManageBackups}
                  canResolveConflicts={canFinalizeWeekly || canManageUsers}
                  onUpdateUser={async (target, prev) => {
                    await updateUserProfileAdmin(currentUser, target, prev);
                    await loadWorkspaceData(currentUser);
                  }}
                  onSaveRoleMatrix={async (rm) => {
                    await saveRoleMatrix(currentUser, rm);
                    await loadWorkspaceData(currentUser);
                  }}
                  onSaveSettings={async (s) => {
                    await saveSettings(currentUser, s);
                    await loadWorkspaceData(currentUser);
                  }}
                  onCreateBackup={async (label) => {
                    const snapshot = {
                      exportedAt: new Date().toISOString(),
                      settings,
                      groups,
                      members,
                      categories,
                      sessions,
                      transactions,
                      transfers,
                    };
                    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
                      type: 'application/json',
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${label.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;
                    a.click();
                    URL.revokeObjectURL(url);

                    const summary = {
                      groups: groups.length,
                      members: members.length,
                      categories: categories.length,
                      sessions: sessions.length,
                      transactions: transactions.length,
                    };
                    const totalCount = Object.values(summary).reduce((acc, n) => acc + n, 0);
                    await saveBackupMetadata(currentUser, label, summary, totalCount);
                    await loadWorkspaceData(currentUser);
                  }}
                  onRestoreBackupJson={async (parsed) => {
                    const batch = writeBatch(db);
                    let restoredCount = 0;
                    const restoreList = (colName: string, arr: unknown) => {
                      if (!Array.isArray(arr)) return;
                      for (const item of arr.slice(0, 150)) {
                        if (item && typeof item === 'object' && 'id' in item) {
                          const { id, ...body } = item as { id: string };
                          batch.set(doc(db, colName, id), body);
                          restoredCount += 1;
                        }
                      }
                    };
                    restoreList('groups', parsed.groups);
                    restoreList('savingsCategories', parsed.categories);
                    restoreList('members', parsed.members);
                    await batch.commit();
                    await appendAuditLog(
                      currentUser,
                      'RESTORE_BACKUP_ARCHIVE',
                      'backups',
                      'restore_json',
                      undefined,
                      { restoredCount },
                      'Restored SACCO groups, categories, and members from JSON backup'
                    );
                    await loadWorkspaceData(currentUser);
                  }}
                  onTriggerSync={processSyncQueue}
                  onResolveConflict={async (conflict, decision, notes) => {
                    if (decision === 'resolved_apply_offline') {
                      const offlineSess = conflict.offlinePayload.session as WeeklySession;
                      const offlineTxs =
                        (conflict.offlinePayload.transactions as SavingsTransaction[]) || [];
                      await saveWeeklySessionAndTransactions(
                        currentUser,
                        {
                          ...offlineSess,
                          version: conflict.serverVersion + 1,
                          updatedAt: new Date().toISOString(),
                        },
                        offlineTxs,
                        [],
                        'CONFLICT_APPLY_OFFLINE',
                        notes
                      );
                    }
                    await resolveSyncConflictRecord(currentUser, conflict, decision, notes);
                    await loadWorkspaceData(currentUser);
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation Bar (Thumb Zone) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 lg:hidden bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe no-print"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'weekly') setWeeklyContext({});
                  if (item.id === 'members') setMemberAccountId(undefined);
                  setActiveTab(item.id);
                }}
                className={`flex flex-col items-center justify-center min-h-[48px] gap-0.5 transition-colors ${
                  active ? 'text-emerald-700' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-medium leading-none">{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className={`flex flex-col items-center justify-center min-h-[48px] gap-0.5 transition-colors ${
              ['categories', 'sms-centre', 'sms-credits', 'failed-sms', 'reports', 'sync', 'users', 'audit', 'settings', 'backups'].includes(activeTab)
                ? 'text-emerald-700'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Menu className="w-5 h-5" />
            <span className="text-[11px] font-medium leading-none">More</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SaccoWorkspace />
    </ErrorBoundary>
  );
}
