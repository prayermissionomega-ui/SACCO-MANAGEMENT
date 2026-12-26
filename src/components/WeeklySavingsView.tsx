import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Download,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Send,
  UserPlus,
} from 'lucide-react';
import type {
  Member,
  SavingsCategory,
  SavingsGroup,
  SavingsTransaction,
  SystemSettings,
  UserProfile,
  WeeklySession,
} from '../types/sacco.ts';
import { generateWeeklyExcelReport } from '../services/excelReports.ts';
import { authFetch } from '../lib/firebase.ts';
import { prepareSingleSegmentSms } from '../utils/smsSegment.ts';
import {
  formatUgx,
  getCurrentDateDetails,
  getLocalIsoDate,
  getSavingWeekForIsoDate,
  getSavingWeekSpan,
  isSmsEligibleCategoryName,
  makeSafeId,
  normalizeUgandaPhone,
  parseWholeUgx,
  sanitizeIdSegment,
  sumUgx,
} from '../utils/ugx.ts';

interface Props {
  currentUser: UserProfile;
  settings: SystemSettings;
  groups: SavingsGroup[];
  members: Member[];
  categories: SavingsCategory[];
  sessions: WeeklySession[];
  transactions: SavingsTransaction[];
  initialGroupId?: string;
  initialWeekNumber?: number;
  initialMemberId?: string;
  isOnline: boolean;
  canRecord: boolean;
  canFinalize: boolean;
  canReopen: boolean;
  canCorrect: boolean;
  canApproveSms?: boolean;
  canManageMembers?: boolean;
  estimatedSmsBalance?: number;
  onSaveWeekly: (params: {
    session: WeeklySession;
    transactionsToUpsert: SavingsTransaction[];
    txIdsToDelete: string[];
    stageAction: 'draft' | 'review' | 'finalize' | 'correction';
    isOfflineQueued: boolean;
    baseServerVersion: number;
  }) => Promise<void>;
  onReopenSession: (session: WeeklySession, reason: string) => Promise<void>;
  onPrepareSmsBatch: (
    session: WeeklySession,
    freshSessionTxs?: SavingsTransaction[]
  ) => Promise<void>;
  onSendGroupSmsNow?: (
    session: WeeklySession,
    freshSessionTxs: SavingsTransaction[]
  ) => Promise<{
    sentCount: number;
    failedCount: number;
    skippedCount: number;
    unpaidSkippedCount?: number;
    message?: string;
  }>;
  onAddMemberToGroup?: (
    payload: Omit<Member, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onLogReportExport: (report: {
    reportType: 'weekly_group';
    fileName: string;
    groupId: string;
    groupName: string;
    year: number;
    weekNumber: number;
    totalUgx: number;
    paidCount: number;
    unpaidCount: number;
  }) => Promise<void>;
  onNavigateSms: () => void;
  onNavigateTab?: (tab: 'groups' | 'members' | 'categories') => void;
}

interface DraftTxRow {
  id: string;
  clientTxUuid: string;
  memberId: string;
  categoryId: string;
  amountUgx: number;
  entryType: 'contribution' | 'correction';
  correctionReason?: string;
  recordedAtClient: string;
}

export const WeeklySavingsView: React.FC<Props> = ({
  currentUser,
  settings,
  groups,
  members,
  categories,
  sessions,
  transactions,
  initialGroupId,
  initialWeekNumber,
  initialMemberId,
  isOnline,
  canRecord,
  canFinalize,
  canReopen,
  canApproveSms,
  canManageMembers,
  estimatedSmsBalance = 0,
  onSaveWeekly,
  onReopenSession,
  onPrepareSmsBatch,
  onSendGroupSmsNow,
  onAddMemberToGroup,
  onLogReportExport,
  onNavigateSms,
  onNavigateTab,
}) => {
  const todayInfo = useMemo(() => getCurrentDateDetails(), []);
  const smsCategoryName = settings.smsContentOptions?.smsCategoryName || 'Saving';
  const includeExtraCategoriesInSms = Boolean(settings.smsContentOptions?.includeExtraCategories);
  const requireSignOff = settings.weeklyRules?.requireDigitalSignOff ?? true;
  const allowZero = settings.weeklyRules?.allowZero ?? true;
  const activeGroups = useMemo(() => groups.filter((g) => g.isActive), [groups]);
  const [gatewayStatusNote, setGatewayStatusNote] = useState<{
    configured: boolean;
    message: string;
  } | null>(null);

  const [selectedGroupId, setSelectedGroupId] = useState<string>(
    initialGroupId || activeGroups[0]?.id || groups[0]?.id || ''
  );
  const [selectedYear, setSelectedYear] = useState<number>(
    settings.activeYear || todayInfo.year
  );
  const [selectedWeek, setSelectedWeek] = useState<number>(
    initialWeekNumber || todayInfo.weekNumber
  );
  const [recordingDate, setRecordingDate] = useState<string>(todayInfo.isoDate);

  // Digital sign-off names
  const [chairSignName, setChairSignName] = useState('');
  const [nabakyalaSignName, setNabakyalaSignName] = useState('');

  // Editable grid rows keyed by `${memberId}_${categoryId}` -> DraftTxRow[]
  const [draftEntries, setDraftEntries] = useState<DraftTxRow[]>([]);
  const [deletedTxIds, setDeletedTxIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');
  const [errorBanner, setErrorBanner] = useState('');

  // Split / multiple transactions modal
  const [splitTarget, setSplitTarget] = useState<{ member: Member; category: SavingsCategory } | null>(
    null
  );
  const [newSplitAmount, setNewSplitAmount] = useState('');

  // Reopen modal
  const [showReopenModal, setShowReopenModal] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  // Finish group entries summary modal
  const [finishSummary, setFinishSummary] = useState<{
    paidCount: number;
    unpaidCount: number;
    smsEligiblePaidCount: number;
    smsSkippedUnpaidCount: number;
    grandTotal: number;
    draftsCreated: boolean;
    draftError?: string;
  } | null>(null);
  const [finishing, setFinishing] = useState(false);

  // Quick Add Member modal directly inside selected group
  const [showAddMember, setShowAddMember] = useState(false);
  const [newMemCode, setNewMemCode] = useState('');
  const [newMemName, setNewMemName] = useState('');
  const [newMemPhone, setNewMemPhone] = useState('');
  const [newMemErr, setNewMemErr] = useState('');
  const [addingMem, setAddingMem] = useState(false);

  // Send Group SMS Preview & Confirm modal
  const [showSendSmsModal, setShowSendSmsModal] = useState(false);
  const [sendingGroupSms, setSendingGroupSms] = useState(false);

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) || null,
    [groups, selectedGroupId]
  );

  const deterministicSessionId = useMemo(
    () =>
      selectedGroupId
        ? `${sanitizeIdSegment(selectedGroupId)}_${selectedYear}_W${selectedWeek}`
        : '',
    [selectedGroupId, selectedYear, selectedWeek]
  );

  const existingSession = useMemo(
    () => sessions.find((s) => s.id === deterministicSessionId) || null,
    [sessions, deterministicSessionId]
  );

  const applicableCategories = useMemo(
    () =>
      categories
        .filter(
          (c) =>
            c.isActive &&
            (c.scope === 'sacco_wide' || (c.scope === 'group_specific' && c.groupId === selectedGroupId))
        )
        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)),
    [categories, selectedGroupId]
  );

  const eligibleMembers = useMemo(() => {
    const existingSessionTxs = transactions.filter((t) => t.sessionId === deterministicSessionId);
    const txMemberIds = new Set(existingSessionTxs.map((t) => t.memberId));
    return members
      .filter(
        (m) =>
          (m.currentGroupId === selectedGroupId && m.status === 'active') ||
          txMemberIds.has(m.id)
      )
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [members, selectedGroupId, transactions, deterministicSessionId]);

  useEffect(() => {
    if (initialGroupId) {
      setSelectedGroupId(initialGroupId);
    } else if (!selectedGroupId && (activeGroups[0]?.id || groups[0]?.id)) {
      setSelectedGroupId(activeGroups[0]?.id || groups[0]?.id || '');
    }
  }, [selectedGroupId, initialGroupId, activeGroups, groups]);

  useEffect(() => {
    if (initialWeekNumber) {
      setSelectedWeek(initialWeekNumber);
    }
  }, [initialWeekNumber]);

  // Synchronize draft entries whenever group/year/week/session changes
  useEffect(() => {
    setErrorBanner('');
    setStatusBanner('');
    setDeletedTxIds([]);
    if (existingSession) {
      setRecordingDate(existingSession.recordingDate);
      setChairSignName(
        existingSession.chairpersonSignedName || selectedGroup?.chairpersonName || ''
      );
      setNabakyalaSignName(
        existingSession.nabakyalaSignedName || selectedGroup?.nabakyalaName || ''
      );
      const txs = transactions.filter((t) => t.sessionId === existingSession.id);
      setDraftEntries(
        txs.map((t) => ({
          id: t.id,
          clientTxUuid: t.clientTxUuid,
          memberId: t.memberId,
          categoryId: t.categoryId,
          amountUgx: t.amountUgx,
          entryType: t.entryType,
          correctionReason: t.correctionReason,
          recordedAtClient: t.recordedAtClient,
        }))
      );
    } else {
      setRecordingDate((prev) => {
        const match = getSavingWeekForIsoDate(prev);
        if (match && match.year === selectedYear && match.weekNumber === selectedWeek) {
          return prev;
        }
        if (todayInfo.year === selectedYear && todayInfo.weekNumber === selectedWeek) {
          return todayInfo.isoDate;
        }
        return getLocalIsoDate();
      });
      setChairSignName(selectedGroup?.chairpersonName || '');
      setNabakyalaSignName(selectedGroup?.nabakyalaName || '');
      setDraftEntries([]);
    }
  }, [deterministicSessionId, existingSession, selectedGroup, transactions, selectedYear, selectedWeek, todayInfo]);

  const isLockedFinalized = existingSession?.status === 'finalized';

  const getCellEntries = (memberId: string, categoryId: string) =>
    draftEntries.filter((e) => e.memberId === memberId && e.categoryId === categoryId);

  const getCellTotal = (memberId: string, categoryId: string) =>
    sumUgx(getCellEntries(memberId, categoryId).map((e) => e.amountUgx));

  const setSingleCellAmount = (memberId: string, categoryId: string, rawVal: string) => {
    if (isLockedFinalized || !canRecord) return;
    const amountUgx = parseWholeUgx(rawVal);
    const cellRows = getCellEntries(memberId, categoryId);
    const now = new Date().toISOString();

    if (cellRows.length <= 1) {
      const existingRow = cellRows[0];
      if (amountUgx === 0 && existingRow) {
        // Keep zero or remove? Keep explicit 0 or remove if new; keeping clean remove or 0:
        // If already persisted, mark removed or set 0; setting 0 preserves explicit zero entry!
        setDraftEntries((prev) =>
          prev.map((r) => (r.id === existingRow.id ? { ...r, amountUgx: 0 } : r))
        );
      } else if (existingRow) {
        setDraftEntries((prev) =>
          prev.map((r) => (r.id === existingRow.id ? { ...r, amountUgx } : r))
        );
      } else {
        const uid = makeSafeId('tx');
        setDraftEntries((prev) => [
          ...prev,
          {
            id: uid,
            clientTxUuid: uid,
            memberId,
            categoryId,
            amountUgx,
            entryType: 'contribution',
            recordedAtClient: now,
          },
        ]);
      }
    }
  };

  const applyFixedDefaults = () => {
    if (isLockedFinalized || !canRecord) return;
    const fixedCats = applicableCategories.filter(
      (c) => c.contributionRule === 'fixed' && (c.fixedAmountUgx || 0) > 0
    );
    if (fixedCats.length === 0) return;

    const now = new Date().toISOString();
    setDraftEntries((prev) => {
      const next = [...prev];
      for (const m of eligibleMembers) {
        for (const c of fixedCats) {
          const existing = next.filter((r) => r.memberId === m.id && r.categoryId === c.id);
          if (existing.length === 0) {
            const uid = makeSafeId('tx');
            next.push({
              id: uid,
              clientTxUuid: uid,
              memberId: m.id,
              categoryId: c.id,
              amountUgx: c.fixedAmountUgx || 0,
              entryType: 'contribution',
              recordedAtClient: now,
            });
          }
        }
      }
      return next;
    });
  };

  // Live Calculations
  const calculations = useMemo(() => {
    const memberTotals = new Map<string, number>();
    const categoryTotals: Record<string, number> = {};
    for (const c of applicableCategories) categoryTotals[c.id] = 0;

    let paidCount = 0;
    let unpaidCount = 0;

    for (const m of eligibleMembers) {
      let mSum = 0;
      for (const c of applicableCategories) {
        const val = sumUgx(
          draftEntries
            .filter((e) => e.memberId === m.id && e.categoryId === c.id)
            .map((e) => e.amountUgx)
        );
        mSum += val;
        categoryTotals[c.id] = (categoryTotals[c.id] || 0) + val;
      }
      memberTotals.set(m.id, mSum);
      if (mSum > 0) paidCount += 1;
      else unpaidCount += 1;
    }

    const grandTotal = sumUgx(Object.values(categoryTotals));
    return { memberTotals, categoryTotals, grandTotal, paidCount, unpaidCount };
  }, [eligibleMembers, applicableCategories, draftEntries]);

  const smsRecipientSplit = useMemo(() => {
    const catMap = new Map(applicableCategories.map((c) => [c.id, c]));
    const activeMembers = eligibleMembers.filter((m) => m.status === 'active');
    const paid: Member[] = [];
    const unpaid: Member[] = [];
    for (const mem of activeMembers) {
      const memEligiblePaid = sumUgx(
        draftEntries
          .filter((e) => {
            if (e.memberId !== mem.id) return false;
            const cat = catMap.get(e.categoryId);
            if (!cat) return false;
            if (includeExtraCategoriesInSms) return true;
            return isSmsEligibleCategoryName(cat.name, smsCategoryName);
          })
          .map((e) => e.amountUgx)
      );
      if (memEligiblePaid > 0) paid.push(mem);
      else unpaid.push(mem);
    }
    return { paid, unpaid };
  }, [eligibleMembers, applicableCategories, draftEntries, includeExtraCategoriesInSms, smsCategoryName]);

  const handlePersistStage = async (stageAction: 'draft' | 'review' | 'finalize') => {
    if (!selectedGroup) return;
    setErrorBanner('');
    setStatusBanner('');

    if (stageAction === 'finalize') {
      if (!canFinalize) {
        setErrorBanner('Only Group Chairperson and Administrator roles can finalize weekly records.');
        return;
      }
      if (!allowZero && calculations.unpaidCount > 0) {
        setErrorBanner(
          `Zero savings are disabled in Settings (${calculations.unpaidCount} member(s) have UGX 0). Enter amounts for all members or enable "Allow Zero Entries" in System Settings.`
        );
        return;
      }
      if (requireSignOff && (!chairSignName.trim() || !nabakyalaSignName.trim())) {
        setErrorBanner('Both Chairperson and Nabakyala digital sign-off names are required to finalize.');
        return;
      }
      if (!isOnline) {
        setErrorBanner(
          'Finalizing a weekly record and generating official SMS batches requires internet connectivity. Save as Draft/Review offline, then synchronize when online.'
        );
        return;
      }
    }

    const now = new Date().toISOString();
    const baseVersion = existingSession?.version || 0;
    const statusMap = {
      draft: 'draft',
      review: 'review',
      finalize: 'finalized',
    } as const;

    const sessionPayload: WeeklySession = {
      id: deterministicSessionId,
      groupId: selectedGroup.id,
      groupNameSnapshot: selectedGroup.name,
      year: selectedYear,
      weekNumber: selectedWeek,
      recordingDate,
      status: statusMap[stageAction],
      recordedBy: existingSession?.recordedBy || currentUser.uid,
      recordedByName: existingSession?.recordedByName || currentUser.fullName,
      ...(stageAction === 'finalize'
        ? {
            finalizedBy: currentUser.uid,
            finalizedByName: currentUser.fullName,
            finalizedAt: now,
            chairpersonSignedName: chairSignName.trim(),
            chairpersonSignedAt: now,
            nabakyalaSignedName: nabakyalaSignName.trim(),
            nabakyalaSignedAt: now,
          }
        : {}),
      ...(existingSession?.reopenReason ? { reopenReason: existingSession.reopenReason } : {}),
      clientSessionUuid: existingSession?.clientSessionUuid || deterministicSessionId,
      version: baseVersion + 1,
      totalCollectedUgx: calculations.grandTotal,
      paidCount: calculations.paidCount,
      unpaidCount: calculations.unpaidCount,
      eligibleCount: eligibleMembers.length,
      categoryTotals: calculations.categoryTotals,
      createdAt: existingSession?.createdAt || now,
      updatedAt: now,
    };

    const memberMap = new Map(eligibleMembers.map((m) => [m.id, m]));
    const catMap = new Map(applicableCategories.map((c) => [c.id, c]));

    const txUpserts: SavingsTransaction[] = draftEntries
      .filter((e) => memberMap.has(e.memberId) && catMap.has(e.categoryId))
      .map((e) => {
        const mem = memberMap.get(e.memberId)!;
        const cat = catMap.get(e.categoryId)!;
        return {
          id: e.id,
          clientTxUuid: e.clientTxUuid,
          sessionId: deterministicSessionId,
          memberId: mem.id,
          memberCodeSnapshot: mem.memberCode,
          memberNameSnapshot: mem.fullName,
          groupIdAtTx: selectedGroup.id,
          groupNameSnapshot: selectedGroup.name,
          year: selectedYear,
          weekNumber: selectedWeek,
          categoryId: cat.id,
          categoryNameSnapshot: cat.name,
          amountUgx: e.amountUgx,
          entryType: e.entryType,
          ...(e.correctionReason ? { correctionReason: e.correctionReason } : {}),
          recordedBy: currentUser.uid,
          recordedByName: currentUser.fullName,
          recordedAtClient: e.recordedAtClient,
          createdAt: e.recordedAtClient,
        };
      });

    setSaving(true);
    try {
      await onSaveWeekly({
        session: sessionPayload,
        transactionsToUpsert: txUpserts,
        txIdsToDelete: deletedTxIds,
        stageAction,
        isOfflineQueued: !isOnline,
        baseServerVersion: baseVersion,
      });
      setDeletedTxIds([]);

      if (stageAction === 'finalize') {
        // Automatic Weekly Excel Report + Prepared SMS Batch
        const excelRes = await generateWeeklyExcelReport({
          saccoName: settings.saccoName,
          group: selectedGroup,
          session: sessionPayload,
          members: eligibleMembers,
          categories: applicableCategories,
          transactions: txUpserts,
        });
        await onLogReportExport({
          reportType: 'weekly_group',
          fileName: excelRes.fileName,
          groupId: selectedGroup.id,
          groupName: selectedGroup.name,
          year: selectedYear,
          weekNumber: selectedWeek,
          totalUgx: excelRes.totalUgx,
          paidCount: excelRes.paidCount,
          unpaidCount: excelRes.unpaidCount,
        });
        await onPrepareSmsBatch(sessionPayload, txUpserts);
        setStatusBanner(
          `Finalized Week ${selectedWeek}. Generated ${excelRes.fileName} and prepared SMS batch for Administrator review.`
        );
      } else if (!isOnline) {
        setStatusBanner(
          `Saved offline (${stageAction}). Queued in local IndexedDB and will sync automatically when online.`
        );
      } else {
        setStatusBanner(`Saved Week ${selectedWeek} as ${stageAction}.`);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to save weekly record.');
    } finally {
      setSaving(false);
    }
  };

  const openSendSmsDialog = async () => {
    setErrorBanner('');
    setStatusBanner('');
    setShowSendSmsModal(true);
    if (navigator.onLine) {
      try {
        const resp = await authFetch(
          `/api/sms/balance?gateway=${encodeURIComponent(settings.smsGateway)}`
        );
        const data = (await resp.json()) as {
          configured?: boolean;
          connected?: boolean;
          message?: string;
        };
        setGatewayStatusNote({
          configured: Boolean(data.connected ?? data.configured),
          message: data.message || '',
        });
      } catch {
        setGatewayStatusNote(null);
      }
    }
  };

  const handleFinishGroupEntries = async () => {
    if (!selectedGroup) return;
    setErrorBanner('');
    setStatusBanner('');
    setFinishing(true);
    try {
      const now = new Date().toISOString();
      const baseVersion = existingSession?.version || 0;
      const sessionPayload: WeeklySession = {
        id: deterministicSessionId,
        groupId: selectedGroup.id,
        groupNameSnapshot: selectedGroup.name,
        year: selectedYear,
        weekNumber: selectedWeek,
        recordingDate,
        status: 'review',
        recordedBy: existingSession?.recordedBy || currentUser.uid,
        recordedByName: existingSession?.recordedByName || currentUser.fullName,
        ...(existingSession?.reopenReason ? { reopenReason: existingSession.reopenReason } : {}),
        clientSessionUuid: existingSession?.clientSessionUuid || deterministicSessionId,
        version: baseVersion + 1,
        totalCollectedUgx: calculations.grandTotal,
        paidCount: calculations.paidCount,
        unpaidCount: calculations.unpaidCount,
        eligibleCount: eligibleMembers.length,
        categoryTotals: calculations.categoryTotals,
        createdAt: existingSession?.createdAt || now,
        updatedAt: now,
      };

      const memberMap = new Map(eligibleMembers.map((m) => [m.id, m]));
      const catMap = new Map(applicableCategories.map((c) => [c.id, c]));
      const txUpserts: SavingsTransaction[] = draftEntries
        .filter((e) => memberMap.has(e.memberId) && catMap.has(e.categoryId))
        .map((e) => {
          const mem = memberMap.get(e.memberId)!;
          const cat = catMap.get(e.categoryId)!;
          return {
            id: e.id,
            clientTxUuid: e.clientTxUuid,
            sessionId: deterministicSessionId,
            memberId: mem.id,
            memberCodeSnapshot: mem.memberCode,
            memberNameSnapshot: mem.fullName,
            groupIdAtTx: selectedGroup.id,
            groupNameSnapshot: selectedGroup.name,
            year: selectedYear,
            weekNumber: selectedWeek,
            categoryId: cat.id,
            categoryNameSnapshot: cat.name,
            amountUgx: e.amountUgx,
            entryType: e.entryType,
            ...(e.correctionReason ? { correctionReason: e.correctionReason } : {}),
            recordedBy: currentUser.uid,
            recordedByName: currentUser.fullName,
            recordedAtClient: e.recordedAtClient,
            createdAt: e.recordedAtClient,
          };
        });

      await onSaveWeekly({
        session: sessionPayload,
        transactionsToUpsert: txUpserts,
        txIdsToDelete: deletedTxIds,
        stageAction: 'review',
        isOfflineQueued: !isOnline,
        baseServerVersion: baseVersion,
      });
      setDeletedTxIds([]);

      let draftsCreated = false;
      let draftError: string | undefined;
      if (isOnline && smsRecipientSplit.paid.length > 0) {
        try {
          await onPrepareSmsBatch(sessionPayload, txUpserts);
          draftsCreated = true;
        } catch (prepErr) {
          draftError =
            prepErr instanceof Error ? prepErr.message : 'Unable to save SMS draft batch.';
        }
      }

      setFinishSummary({
        paidCount: calculations.paidCount,
        unpaidCount: calculations.unpaidCount,
        smsEligiblePaidCount: smsRecipientSplit.paid.length,
        smsSkippedUnpaidCount: smsRecipientSplit.unpaid.length,
        grandTotal: calculations.grandTotal,
        draftsCreated,
        ...(draftError ? { draftError } : {}),
      });

      setStatusBanner(
        draftsCreated
          ? `Finished ${selectedGroup.name} (Week ${selectedWeek}): ${calculations.paidCount} paid, ${calculations.unpaidCount} not paid. Drafted ${smsRecipientSplit.paid.length} SMS message(s) for paid members.`
          : draftError
          ? `Finished ${selectedGroup.name} (Week ${selectedWeek}): entries saved, but SMS drafting failed.`
          : `Finished ${selectedGroup.name} (Week ${selectedWeek}): ${calculations.paidCount} paid, ${calculations.unpaidCount} not paid.${!isOnline ? ' Connect online to draft and send SMS.' : ` No SMS drafts created for "${smsCategoryName}".`}`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to finish group entries.');
    } finally {
      setFinishing(false);
    }
  };

  const handleManualExcelExport = async () => {
    if (!selectedGroup || !existingSession) return;
    const sessionTxs = transactions.filter((t) => t.sessionId === existingSession.id);
    const res = await generateWeeklyExcelReport({
      saccoName: settings.saccoName,
      group: selectedGroup,
      session: existingSession,
      members: eligibleMembers,
      categories: applicableCategories,
      transactions: sessionTxs,
    });
    await onLogReportExport({
      reportType: 'weekly_group',
      fileName: res.fileName,
      groupId: selectedGroup.id,
      groupName: selectedGroup.name,
      year: selectedYear,
      weekNumber: selectedWeek,
      totalUgx: res.totalUgx,
      paidCount: res.paidCount,
      unpaidCount: res.unpaidCount,
    });
  };

  const weekSpan = getSavingWeekSpan(selectedYear, selectedWeek);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Weekly Savings & Member Payments
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Select a group and saving week, type each member&apos;s paid UGX amount under each category, then Save Draft or Finalize · {weekSpan.label}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(selectedYear !== todayInfo.year || selectedWeek !== todayInfo.weekNumber) && (
            <button
              type="button"
              onClick={() => {
                setSelectedYear(todayInfo.year);
                setSelectedWeek(todayInfo.weekNumber);
                setRecordingDate(todayInfo.isoDate);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl hover:bg-emerald-100 min-h-[40px]"
            >
              <Calendar className="w-3.5 h-3.5" />
              Jump to Today (W{todayInfo.weekNumber})
            </button>
          )}
          {existingSession?.status === 'finalized' && (
            <>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium border border-slate-200 bg-white rounded-xl hover:bg-slate-50 min-h-[40px]"
              >
                <Printer className="w-4 h-4" />
                Print Group Sheet
              </button>
              <button
                type="button"
                onClick={handleManualExcelExport}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium border border-slate-200 bg-white rounded-xl hover:bg-slate-50 min-h-[40px]"
              >
                <Download className="w-4 h-4" />
                Download Excel
              </button>
              <button
                type="button"
                onClick={onNavigateSms}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 min-h-[40px]"
              >
                <Send className="w-4 h-4" />
                Review SMS Batch
              </button>
            </>
          )}
        </div>
      </div>

      {/* Auto-Detected Today Bar */}
      <div className="px-4 py-2.5 bg-emerald-50/80 border border-emerald-200 rounded-2xl text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2 no-print">
        <div className="flex items-center gap-2 font-medium">
          <Calendar className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          <span>
            Auto-Detected Today: <strong>{todayInfo.dayName}, {todayInfo.formattedDate}</strong> · Week <strong>{todayInfo.weekNumber}</strong> of 52 ({todayInfo.year})
          </span>
        </div>
        <span className="text-emerald-800">
          SMS includes <strong>{smsCategoryName}</strong> only
        </span>
      </div>

      {/* Selector Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 no-print">
        <label className="text-xs font-medium text-slate-700 space-y-1">
          <span>1. Savings Group</span>
          <select
            value={selectedGroupId}
            onChange={(e) => setSelectedGroupId(e.target.value)}
            className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white min-h-[44px]"
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.groupCode})
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs font-medium text-slate-700 space-y-1">
          <span>2. Financial Year (Jan–Dec)</span>
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white min-h-[44px]"
          >
            {[todayInfo.year - 1, todayInfo.year, todayInfo.year + 1, selectedYear]
              .filter((y, i, a) => a.indexOf(y) === i)
              .sort((a, b) => a - b)
              .map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
          </select>
        </label>

        <label className="text-xs font-medium text-slate-700 space-y-1">
          <span>3. Saving Week (1–52)</span>
          <select
            value={selectedWeek}
            onChange={(e) => setSelectedWeek(Number(e.target.value))}
            className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white min-h-[44px]"
          >
            {Array.from({ length: 52 }, (_, i) => i + 1).map((w) => (
              <option key={w} value={w}>
                Week {w}{w === todayInfo.weekNumber && selectedYear === todayInfo.year ? ' (Current Week)' : ''}
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs font-medium text-slate-700 space-y-1">
          <span>Recording Date (Auto-sets Week)</span>
          <input
            type="date"
            disabled={isLockedFinalized}
            value={recordingDate}
            onChange={(e) => {
              const val = e.target.value;
              setRecordingDate(val);
              if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
                const detected = getSavingWeekForIsoDate(val);
                if (detected) {
                  setSelectedYear(detected.year);
                  setSelectedWeek(detected.weekNumber);
                }
              }
            }}
            className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl disabled:bg-slate-100 min-h-[44px]"
          />
        </label>
      </div>

      {statusBanner && (
        <div className="p-3.5 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2 no-print">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusBanner}</span>
        </div>
      )}
      {errorBanner && (
        <div className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl no-print">
          {errorBanner}
        </div>
      )}

      {/* Session Stage Header + Summary KPIs */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <div>
            <span className="text-slate-500">Stage:</span>{' '}
            <strong className="capitalize text-slate-900">
              {existingSession?.status || 'New draft'}
            </strong>
          </div>
          <div>
            <span className="text-slate-500">Eligible:</span>{' '}
            <strong className="tabular-nums">{eligibleMembers.length}</strong>
          </div>
          <div>
            <span className="text-slate-500">Paid:</span>{' '}
            <strong className="tabular-nums text-emerald-700">
              {calculations.paidCount}
            </strong>
          </div>
          <div>
            <span className="text-slate-500">Unpaid:</span>{' '}
            <strong className="tabular-nums text-amber-700">
              {calculations.unpaidCount}
            </strong>
          </div>
          <div>
            <span className="text-slate-500">Group Total:</span>{' '}
            <strong className="tabular-nums text-slate-900">
              {formatUgx(calculations.grandTotal)}
            </strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          {selectedGroup && canManageMembers && onAddMemberToGroup && (
            <button
              type="button"
              onClick={() => {
                setNewMemCode(`MEM-${String(members.length + 1).padStart(4, '0')}`);
                setNewMemName('');
                setNewMemPhone('');
                setNewMemErr('');
                setShowAddMember(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-900 text-white rounded-xl hover:bg-slate-800 min-h-[38px]"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Member to Group
            </button>
          )}
          {!isLockedFinalized && canRecord && (
            <button
              type="button"
              onClick={applyFixedDefaults}
              className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-xl text-slate-700 hover:bg-slate-50 min-h-[38px]"
            >
              Fill Fixed Category Defaults
            </button>
          )}
          {isLockedFinalized && canReopen && (
            <button
              type="button"
              onClick={() => {
                setReopenReason('');
                setShowReopenModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-amber-300 text-amber-800 bg-amber-50 rounded-xl hover:bg-amber-100 min-h-[38px]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reopen Finalized Record
            </button>
          )}
        </div>
      </div>

      {/* Missing Setup Guidance */}
      {groups.length === 0 ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 no-print">
          <div className="text-sm text-amber-900">
            No savings groups exist yet. Register a group first (or load starter data from the Dashboard) before recording member payments.
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('groups')}
              className="px-4 py-2 text-xs font-medium bg-amber-800 text-white rounded-lg hover:bg-amber-900"
            >
              Go to Groups
            </button>
          )}
        </div>
      ) : applicableCategories.length === 0 ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 no-print">
          <div className="text-sm text-amber-900">
            No active savings categories are configured for {selectedGroup?.name || 'this group'}. Create at least one Savings Category so payment columns appear below.
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('categories')}
              className="px-4 py-2 text-xs font-medium bg-amber-800 text-white rounded-lg hover:bg-amber-900"
            >
              Go to Savings Categories
            </button>
          )}
        </div>
      ) : null}

      {/* Mobile Touch-Friendly Member Contribution Cards */}
      <div className="md:hidden space-y-3 no-print">
        {eligibleMembers.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
            No active members found in {selectedGroup?.name || 'this group'}.
          </div>
        ) : (
          eligibleMembers.map((m) => {
            const memTotal = calculations.memberTotals.get(m.id) || 0;
            const isPaid = memTotal > 0;
            const isHighlighted = initialMemberId === m.id;
            return (
              <div
                key={m.id}
                className={`bg-white border rounded-2xl p-4 space-y-3 ${
                  isHighlighted ? 'border-emerald-400 bg-emerald-50/40' : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">{m.fullName}</div>
                    <div className="text-xs font-mono text-slate-500">{m.memberCode}</div>
                  </div>
                  <div className="text-right">
                    <div
                      className={`text-[11px] font-semibold ${
                        isPaid ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {isPaid ? 'Paid' : 'Unpaid'}
                    </div>
                    <div className="text-xs tabular-nums font-semibold text-slate-900">
                      {formatUgx(memTotal)}
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {applicableCategories.map((cat, catIdx) => {
                    const entries = getCellEntries(m.id, cat.id);
                    const cellSum = sumUgx(entries.map((e) => e.amountUgx));
                    const inSms = isSmsEligibleCategoryName(cat.name, smsCategoryName);
                    return (
                      <div key={cat.id} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-800">{cat.name}</span>
                          <span
                            className={`text-[11px] font-medium ${
                              inSms ? 'text-emerald-700' : 'text-slate-500'
                            }`}
                          >
                            {inSms ? 'Sent in SMS' : 'Recorded only'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {entries.length > 1 || isLockedFinalized || !canRecord ? (
                            <div className="flex-1 px-3 py-2.5 text-sm tabular-nums font-semibold bg-slate-50 border border-slate-200 rounded-xl min-h-[44px] flex items-center justify-between">
                              <span>{formatUgx(cellSum)}</span>
                              {entries.length > 1 && (
                                <span className="text-[11px] text-slate-500">{entries.length} entries</span>
                              )}
                            </div>
                          ) : (
                            <input
                              type="number"
                              inputMode="numeric"
                              min={0}
                              step={100}
                              autoFocus={isHighlighted && catIdx === 0}
                              value={cellSum === 0 ? '' : cellSum}
                              onChange={(e) => setSingleCellAmount(m.id, cat.id, e.target.value)}
                              className="flex-1 px-3 py-2.5 text-right tabular-nums text-base border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-700 bg-white min-h-[44px]"
                            />
                          )}
                          {!isLockedFinalized && canRecord && (
                            <button
                              type="button"
                              aria-label={`Add split entry for ${m.fullName} ${cat.name}`}
                              onClick={() => {
                                setSplitTarget({ member: m, category: cat });
                                setNewSplitAmount('');
                              }}
                              className="p-2.5 text-slate-600 border border-slate-200 rounded-xl hover:bg-slate-50 min-h-[44px] min-w-[44px] flex items-center justify-center"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}

        {/* Mobile Totals Card */}
        <div className="bg-emerald-950 text-white rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-emerald-200">
            <span>Weekly totals</span>
            <span className="tabular-nums">{calculations.paidCount} Paid · {calculations.unpaidCount} Unpaid</span>
          </div>
          {applicableCategories.map((cat) => (
            <div key={cat.id} className="flex items-center justify-between text-xs">
              <span className="text-emerald-100">{cat.name}</span>
              <span className="tabular-nums font-medium">
                {formatUgx(calculations.categoryTotals[cat.id] || 0)}
              </span>
            </div>
          ))}
          <div className="pt-2 border-t border-emerald-800 flex items-center justify-between text-base font-semibold">
            <span>Grand Total</span>
            <span className="tabular-nums text-emerald-300">
              {formatUgx(calculations.grandTotal)}
            </span>
          </div>
        </div>
      </div>

      {/* Desktop Member Contribution Grid (also used for print) */}
      <div className="hidden md:block print-only bg-white border border-slate-200 rounded-2xl overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <th className="py-3 px-4">Member ID</th>
              <th className="py-3 px-4">Member Name</th>
              <th className="py-3 px-4">Status</th>
              {applicableCategories.map((cat) => {
                const inSms = isSmsEligibleCategoryName(cat.name, smsCategoryName);
                return (
                  <th key={cat.id} className="py-3 px-4 text-right min-w-[165px]">
                    <div className="text-slate-900">{cat.name}</div>
                    <div className="text-[11px] font-normal text-slate-500">
                      {cat.contributionRule === 'fixed'
                        ? `Fixed ${formatUgx(cat.fixedAmountUgx || 0)}`
                        : 'Flexible (UGX)'}
                    </div>
                    <div
                      className={`text-[10px] font-medium mt-0.5 ${
                        inSms ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {inSms ? 'Sent in SMS' : 'Recorded only (not in SMS)'}
                    </div>
                  </th>
                );
              })}
              <th className="py-3 px-4 text-right">Member Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {eligibleMembers.length === 0 ? (
              <tr>
                <td colSpan={4 + applicableCategories.length} className="py-10 text-center text-slate-500">
                  No active members found in {selectedGroup?.name || 'this group'}.
                </td>
              </tr>
            ) : (
              eligibleMembers.map((m) => {
                const memTotal = calculations.memberTotals.get(m.id) || 0;
                const isPaid = memTotal > 0;
                const isHighlighted = initialMemberId === m.id;
                return (
                  <tr
                    key={m.id}
                    className={
                      isHighlighted
                        ? 'bg-emerald-50/70 ring-1 ring-inset ring-emerald-200'
                        : 'hover:bg-slate-50/70'
                    }
                  >
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600">{m.memberCode}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {m.fullName}
                      {isHighlighted && (
                        <span className="ml-2 text-[11px] font-medium text-emerald-700">
                          (Selected)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`text-xs font-medium ${
                          isPaid ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {isPaid ? 'Paid' : 'Unpaid'}
                      </span>
                    </td>
                    {applicableCategories.map((cat, catIdx) => {
                      const entries = getCellEntries(m.id, cat.id);
                      const cellSum = sumUgx(entries.map((e) => e.amountUgx));
                      return (
                        <td key={cat.id} className="py-2 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {entries.length > 1 || isLockedFinalized || !canRecord ? (
                              <span className="tabular-nums font-medium text-slate-900">
                                {cellSum.toLocaleString('en-UG')}
                              </span>
                            ) : (
                              <input
                                type="number"
                                inputMode="numeric"
                                min={0}
                                step={100}
                                autoFocus={isHighlighted && catIdx === 0}
                                value={cellSum === 0 ? '' : cellSum}
                                onChange={(e) => setSingleCellAmount(m.id, cat.id, e.target.value)}
                                className="w-28 px-2 py-1.5 text-right tabular-nums text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-700 bg-white"
                              />
                            )}
                            {!isLockedFinalized && canRecord && (
                              <button
                                type="button"
                                title="View or add split transactions for this week"
                                onClick={() => {
                                  setSplitTarget({ member: m, category: cat });
                                  setNewSplitAmount('');
                                }}
                                className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded-lg no-print"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          {entries.length > 1 && (
                            <div className="text-[10px] text-slate-500 font-mono">
                              {entries.length} entries
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-slate-900">
                      {formatUgx(memTotal)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-sm">
              <td colSpan={3} className="py-3 px-4 text-slate-900">
                Totals ({calculations.paidCount} Paid · {calculations.unpaidCount} Unpaid)
              </td>
              {applicableCategories.map((cat) => (
                <td key={cat.id} className="py-3 px-4 text-right tabular-nums text-slate-900">
                  {formatUgx(calculations.categoryTotals[cat.id] || 0)}
                </td>
              ))}
              <td className="py-3 px-4 text-right tabular-nums text-emerald-700">
                {formatUgx(calculations.grandTotal)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Digital Sign-Off + Printed Signature Lines + Stage Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <h2 className="text-base font-semibold text-slate-900">
          Chairperson & Nabakyala Verification (Digital Sign-Off & Printed Signature Spaces)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2 border border-slate-200 rounded-lg p-4">
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Chairperson Digital Sign-Off Name</span>
              <input
                disabled={isLockedFinalized}
                value={chairSignName}
                onChange={(e) => setChairSignName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl disabled:bg-slate-100 min-h-[42px]"
              />
            </label>
            <div className="pt-4 border-b border-dashed border-slate-300 text-xs text-slate-500">
              Printed Signature Line ({selectedGroup?.chairpersonName || 'Chairperson'})
            </div>
          </div>

          <div className="space-y-2 border border-slate-200 rounded-lg p-4">
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Nabakyala Digital Sign-Off Name</span>
              <input
                disabled={isLockedFinalized}
                value={nabakyalaSignName}
                onChange={(e) => setNabakyalaSignName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl disabled:bg-slate-100 min-h-[42px]"
              />
            </label>
            <div className="pt-4 border-b border-dashed border-slate-300 text-xs text-slate-500">
              Printed Signature Line ({selectedGroup?.nabakyalaName || 'Nabakyala'})
            </div>
          </div>
        </div>

        {/* Bottom Group Action Bar with Finish & Send SMS buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 no-print">
          <div className="text-xs text-slate-500">
            {isLockedFinalized ? (
              <span>
                This weekly record is finalized. To make adjustments, open the member&apos;s{' '}
                {onNavigateTab ? (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('members')}
                    className="underline font-medium text-emerald-700 hover:text-emerald-800"
                  >
                    Account page
                  </button>
                ) : (
                  'Account page'
                )}
                .
              </span>
            ) : (
              <span>
                Enter amounts only. Press <strong>Finish</strong> when all group entries are complete to count paid vs unpaid members and draft SMS messages.
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isLockedFinalized && canRecord && (
              <>
                <button
                  type="button"
                  disabled={saving || finishing}
                  onClick={() => handlePersistStage('draft')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border border-slate-200 bg-white rounded-xl text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  <Save className="w-4 h-4" />
                  Save Draft
                </button>
                {selectedGroup && eligibleMembers.length > 0 && (
                  <button
                    type="button"
                    disabled={saving || finishing}
                    onClick={handleFinishGroupEntries}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold bg-slate-900 text-white rounded-xl hover:bg-slate-800 disabled:opacity-50 min-h-[44px]"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {finishing ? 'Finishing...' : 'Finish'}
                  </button>
                )}
                {canFinalize && (
                  <button
                    type="button"
                    disabled={saving || finishing}
                    onClick={() => handlePersistStage('finalize')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 min-h-[44px]"
                  >
                    <Lock className="w-4 h-4" />
                    Finalize Weekly Record
                  </button>
                )}
              </>
            )}

            {selectedGroup && eligibleMembers.length > 0 && canApproveSms && onSendGroupSmsNow && (
              <button
                type="button"
                disabled={sendingGroupSms || saving || finishing || smsRecipientSplit.paid.length === 0}
                onClick={openSendSmsDialog}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 disabled:opacity-50 min-h-[44px]"
              >
                <Send className="w-4 h-4" />
                Send SMS to Paid ({smsRecipientSplit.paid.length})
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Multiple Transactions Modal */}
      {splitTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              Transactions — {splitTarget.member.fullName} ({splitTarget.category.name})
            </h3>
            <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto text-sm">
              {getCellEntries(splitTarget.member.id, splitTarget.category.id).map((row) => (
                <div key={row.id} className="py-2 flex items-center justify-between">
                  <div>
                    <div className="font-mono font-medium">{formatUgx(row.amountUgx)}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {row.recordedAtClient.slice(0, 19).replace('T', ' ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftEntries((prev) => prev.filter((r) => r.id !== row.id));
                      setDeletedTxIds((prev) => [...prev, row.id]);
                    }}
                    className="text-xs text-red-600 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                step={100}
                value={newSplitAmount}
                onChange={(e) => setNewSplitAmount(e.target.value)}
                className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-xl font-mono"
              />
              <button
                type="button"
                onClick={() => {
                  const amt = parseWholeUgx(newSplitAmount);
                  const uid = makeSafeId('tx');
                  setDraftEntries((prev) => [
                    ...prev,
                    {
                      id: uid,
                      clientTxUuid: uid,
                      memberId: splitTarget.member.id,
                      categoryId: splitTarget.category.id,
                      amountUgx: amt,
                      entryType: 'contribution',
                      recordedAtClient: new Date().toISOString(),
                    },
                  ]);
                  setNewSplitAmount('');
                }}
                className="px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-lg"
              >
                Add Entry
              </button>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSplitTarget(null)}
                className="px-4 py-2 text-sm border border-slate-200 rounded-lg"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reopen Modal */}
      {showReopenModal && existingSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await onReopenSession(existingSession, reopenReason);
              setShowReopenModal(false);
            }}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <h3 className="text-lg font-semibold text-slate-900">Reopen Finalized Record</h3>
            <p className="text-xs text-slate-600">
              Reopening Week {existingSession.weekNumber} for {selectedGroup?.name} creates a permanent audit entry. Provide a clear reason.
            </p>
            <textarea
              required
              minLength={5}
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              rows={3}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReopenModal(false)}
                className="px-4 py-2 text-sm border border-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium bg-amber-600 text-white rounded-lg"
              >
                Confirm Reopen
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Finish Group Entries Summary Modal */}
      {finishSummary && selectedGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700 shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  Group Entries Finished
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {selectedGroup.name} · Week {selectedWeek}, {selectedYear}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <div className="text-xs text-emerald-800">Members Paid</div>
                <div className="text-xl font-semibold tabular-nums text-emerald-900 mt-0.5">
                  {finishSummary.paidCount}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                <div className="text-xs text-amber-800">Not Paid</div>
                <div className="text-xl font-semibold tabular-nums text-amber-900 mt-0.5">
                  {finishSummary.unpaidCount}
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-xs text-slate-700">
              <div className="flex items-center justify-between">
                <span>Total Collected</span>
                <span className="tabular-nums font-semibold text-slate-900">
                  {formatUgx(finishSummary.grandTotal)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>SMS Drafts Prepared ({smsCategoryName} Paid)</span>
                <span className="tabular-nums font-semibold text-emerald-700">
                  {finishSummary.draftsCreated ? finishSummary.smsEligiblePaidCount : 0}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Skipped from SMS (No Payment)</span>
                <span className="tabular-nums font-semibold text-slate-600">
                  {finishSummary.smsSkippedUnpaidCount}
                </span>
              </div>
            </div>

            {finishSummary.draftError && (
              <div className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-xl break-words">
                Draft error: {finishSummary.draftError}
              </div>
            )}

            <p className="text-xs text-slate-600">
              {finishSummary.draftsCreated
                ? `Personalized single-segment SMS drafts are ready for the ${finishSummary.smsEligiblePaidCount} paid member(s). Members who have not saved this week will not receive any SMS.`
                : finishSummary.draftError
                ? 'Group entries were saved successfully. You can try opening Send SMS directly or check the error above.'
                : !isOnline
                ? 'Entries are saved offline. Reconnect to draft and send SMS to paid members.'
                : finishSummary.paidCount > 0 && finishSummary.smsEligiblePaidCount === 0
                ? `${finishSummary.paidCount} member(s) paid in other categories (e.g. MUNOMUKABI), but 0 paid under "${smsCategoryName}". Only "${smsCategoryName}" is drafted for SMS — you can change this in System Settings.`
                : `No SMS drafts were created because no member has a recorded "${smsCategoryName}" payment above UGX 0 for this week.`}
            </p>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setFinishSummary(null)}
                className="px-4 py-2 text-sm border border-slate-200 rounded-xl text-slate-700 hover:bg-slate-50 min-h-[42px]"
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => {
                  setFinishSummary(null);
                  onNavigateSms();
                }}
                className="px-4 py-2 text-sm font-medium border border-emerald-200 bg-emerald-50 text-emerald-800 rounded-xl hover:bg-emerald-100 min-h-[42px]"
              >
                Open SMS Centre
              </button>
              {canApproveSms && onSendGroupSmsNow && finishSummary.smsEligiblePaidCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFinishSummary(null);
                    openSendSmsDialog();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 min-h-[42px]"
                >
                  <Send className="w-4 h-4" />
                  Send SMS ({finishSummary.smsEligiblePaidCount})
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Member directly inside this group */}
      {showAddMember && selectedGroup && onAddMemberToGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setNewMemErr('');
              const norm = normalizeUgandaPhone(newMemPhone);
              if (!norm.valid) {
                setNewMemErr(norm.reason || 'Invalid telephone number');
                return;
              }
              setAddingMem(true);
              try {
                await onAddMemberToGroup({
                  memberCode: newMemCode.trim(),
                  fullName: newMemName.trim(),
                  phone: norm.normalized,
                  currentGroupId: selectedGroup.id,
                  registrationDate: getLocalIsoDate(),
                  status: 'active',
                });
                setShowAddMember(false);
                setStatusBanner(`Added ${newMemName.trim()} to ${selectedGroup.name}.`);
              } catch (err) {
                setNewMemErr(err instanceof Error ? err.message : 'Unable to add member');
              } finally {
                setAddingMem(false);
              }
            }}
            className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-lg font-semibold text-slate-900">
              Add Member to {selectedGroup.name}
            </h3>
            {newMemErr && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
                {newMemErr}
              </div>
            )}
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Member ID</span>
              <input
                required
                value={newMemCode}
                onChange={(e) => setNewMemCode(e.target.value)}
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Full Name</span>
              <input
                required
                value={newMemName}
                onChange={(e) => setNewMemName(e.target.value)}
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Telephone Number</span>
              <input
                required
                value={newMemPhone}
                onChange={(e) => setNewMemPhone(e.target.value)}
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl tabular-nums"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddMember(false)}
                className="px-4 py-2 text-sm border border-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={addingMem}
                className="px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 disabled:opacity-60"
              >
                {addingMem ? 'Adding...' : 'Add Member'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm & Send Group SMS Modal */}
      {showSendSmsModal && selectedGroup && onSendGroupSmsNow && (() => {
        const paidMembers = smsRecipientSplit.paid;
        const unpaidMembers = smsRecipientSplit.unpaid;
        const catMap = new Map(applicableCategories.map((c) => [c.id, c]));
        const otherSessionTxs = transactions.filter((t) => t.sessionId !== deterministicSessionId);
        const previews = paidMembers.map((mem) => {
          const memDraftSaving = sumUgx(
            draftEntries
              .filter((e) => {
                if (e.memberId !== mem.id) return false;
                const cat = catMap.get(e.categoryId);
                return cat ? isSmsEligibleCategoryName(cat.name, smsCategoryName) : false;
              })
              .map((e) => e.amountUgx)
          );
          const memPastSaving = sumUgx(
            otherSessionTxs
              .filter(
                (t) =>
                  t.memberId === mem.id &&
                  isSmsEligibleCategoryName(t.categoryNameSnapshot, smsCategoryName)
              )
              .map((t) => t.amountUgx)
          );
          let extraCategoriesSummary: string | undefined;
          if (includeExtraCategoriesInSms) {
            const otherByCat = new Map<string, number>();
            for (const e of draftEntries) {
              if (e.memberId !== mem.id) continue;
              const cat = catMap.get(e.categoryId);
              if (!cat || isSmsEligibleCategoryName(cat.name, smsCategoryName)) continue;
              otherByCat.set(cat.name, (otherByCat.get(cat.name) || 0) + e.amountUgx);
            }
            const entries = Array.from(otherByCat.entries()).filter(([, amt]) => amt > 0);
            if (entries.length > 0) {
              extraCategoriesSummary = entries
                .map(([name, amt]) => `${name.slice(0, 8)}:${amt.toLocaleString()}`)
                .join(' ');
            }
          }
          const res = prepareSingleSegmentSms({
            saccoName: settings.saccoName,
            memberName: mem.fullName,
            groupName: selectedGroup.name,
            weekNumber: selectedWeek,
            year: selectedYear,
            recordingDate,
            weekTotalUgx: memDraftSaving,
            primaryCategoryName: smsCategoryName,
            primaryCategoryUgx: memDraftSaving,
            extraCategoriesSummary,
            accumulatedBalanceUgx: memPastSaving + memDraftSaving,
            options: settings.smsContentOptions,
          });
          return { member: mem, res };
        });

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print">
            <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl p-6 space-y-4 max-h-[90vh] flex flex-col">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  Send SMS to Paid Members — {selectedGroup.name}, Week {selectedWeek}
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Only members with a recorded <strong>{smsCategoryName}</strong> payment above UGX 0 receive an SMS.
                  {' '}Sending to <strong>{paidMembers.length}</strong> member(s); skipping <strong>{unpaidMembers.length}</strong> unpaid.
                </p>
              </div>

              {!isOnline && (
                <div className="p-3 text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl">
                  You are currently offline. Internet connectivity is required to send SMS via BulkSMS Uganda.
                </div>
              )}
              {settings.smsGateway === 'manual' && (
                <div className="p-3 text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl">
                  SMS gateway is currently set to Manual Mode. Switch to BulkSMS Uganda in System Settings to deliver live messages.
                </div>
              )}
              {gatewayStatusNote && !gatewayStatusNote.configured && settings.smsGateway !== 'manual' && (
                <div className="p-3 text-xs bg-red-50 border border-red-200 text-red-800 rounded-xl">
                  {gatewayStatusNote.message}
                </div>
              )}
              {settings.smsGateway === 'bulksms_uganda' &&
                estimatedSmsBalance < paidMembers.length &&
                (!gatewayStatusNote || gatewayStatusNote.configured) && (
                  <div className="p-3 text-xs bg-slate-50 border border-slate-200 text-slate-700 rounded-xl">
                    Credits are validated directly on your BulkSMS Uganda API account (including your free 5 test credits). Local app credit log shows {estimatedSmsBalance}.
                  </div>
                )}

              {unpaidMembers.length > 0 && (
                <div className="p-2.5 text-xs bg-amber-50/70 border border-amber-200 text-amber-900 rounded-xl">
                  Skipped (no {smsCategoryName} paid this week):{' '}
                  {unpaidMembers.map((m) => m.fullName).join(', ')}
                </div>
              )}

              <div className="flex-1 overflow-y-auto space-y-2 border border-slate-200 rounded-xl p-3 bg-slate-50/70">
                {previews.length === 0 ? (
                  <div className="text-xs text-slate-500 text-center py-6">
                    No members have a recorded {smsCategoryName} payment above UGX 0 for this week.
                  </div>
                ) : (
                  previews.map(({ member, res }) => (
                    <div key={member.id} className="bg-white border border-slate-200 rounded-lg p-2.5 text-xs space-y-1">
                      <div className="flex items-center justify-between font-medium text-slate-900">
                        <span>{member.fullName}</span>
                        <span className="tabular-nums text-slate-500">{member.phone}</span>
                      </div>
                      <div className="text-slate-800 leading-relaxed">{res.finalMessage}</div>
                      <div className="text-[10px] tabular-nums text-slate-500">
                        {res.analysis.charCount}/{res.analysis.limit} · {res.analysis.encoding} · {res.analysis.segmentCount} seg
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={sendingGroupSms}
                  onClick={() => setShowSendSmsModal(false)}
                  className="px-4 py-2 text-sm border border-slate-200 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={sendingGroupSms || !isOnline || paidMembers.length === 0}
                  onClick={async () => {
                    setSendingGroupSms(true);
                    setErrorBanner('');
                    setStatusBanner('');
                    try {
                      const now = new Date().toISOString();
                      const baseVersion = existingSession?.version || 0;
                      const sessionPayload: WeeklySession = existingSession
                        ? {
                            ...existingSession,
                            recordingDate,
                            totalCollectedUgx: calculations.grandTotal,
                            paidCount: calculations.paidCount,
                            unpaidCount: calculations.unpaidCount,
                            eligibleCount: eligibleMembers.length,
                            categoryTotals: calculations.categoryTotals,
                            version: existingSession.status === 'finalized' ? existingSession.version : baseVersion + 1,
                            updatedAt: now,
                          }
                        : {
                            id: deterministicSessionId,
                            groupId: selectedGroup.id,
                            groupNameSnapshot: selectedGroup.name,
                            year: selectedYear,
                            weekNumber: selectedWeek,
                            recordingDate,
                            status: 'draft',
                            recordedBy: currentUser.uid,
                            recordedByName: currentUser.fullName,
                            clientSessionUuid: deterministicSessionId,
                            version: 1,
                            totalCollectedUgx: calculations.grandTotal,
                            paidCount: calculations.paidCount,
                            unpaidCount: calculations.unpaidCount,
                            eligibleCount: eligibleMembers.length,
                            categoryTotals: calculations.categoryTotals,
                            createdAt: now,
                            updatedAt: now,
                          };

                      const memMap = new Map(eligibleMembers.map((m) => [m.id, m]));
                      const txUpserts: SavingsTransaction[] = draftEntries
                        .filter((e) => memMap.has(e.memberId) && catMap.has(e.categoryId))
                        .map((e) => {
                          const mem = memMap.get(e.memberId)!;
                          const cat = catMap.get(e.categoryId)!;
                          return {
                            id: e.id,
                            clientTxUuid: e.clientTxUuid,
                            sessionId: deterministicSessionId,
                            memberId: mem.id,
                            memberCodeSnapshot: mem.memberCode,
                            memberNameSnapshot: mem.fullName,
                            groupIdAtTx: selectedGroup.id,
                            groupNameSnapshot: selectedGroup.name,
                            year: selectedYear,
                            weekNumber: selectedWeek,
                            categoryId: cat.id,
                            categoryNameSnapshot: cat.name,
                            amountUgx: e.amountUgx,
                            entryType: e.entryType,
                            ...(e.correctionReason ? { correctionReason: e.correctionReason } : {}),
                            recordedBy: currentUser.uid,
                            recordedByName: currentUser.fullName,
                            recordedAtClient: e.recordedAtClient,
                            createdAt: e.recordedAtClient,
                          };
                        });

                      if (!isLockedFinalized) {
                        await onSaveWeekly({
                          session: sessionPayload,
                          transactionsToUpsert: txUpserts,
                          txIdsToDelete: deletedTxIds,
                          stageAction: 'draft',
                          isOfflineQueued: false,
                          baseServerVersion: baseVersion,
                        });
                        setDeletedTxIds([]);
                      }

                      const result = await onSendGroupSmsNow(sessionPayload, txUpserts);
                      setShowSendSmsModal(false);
                      setStatusBanner(
                        result.message ||
                          `SMS sent for ${selectedGroup.name} (W${selectedWeek}): ${result.sentCount} accepted/submitted, ${result.failedCount} failed, ${result.skippedCount} already sent.`
                      );
                    } catch (err) {
                      setErrorBanner(
                        err instanceof Error ? err.message : 'Unable to send SMS to group.'
                      );
                    } finally {
                      setSendingGroupSms(false);
                    }
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  {sendingGroupSms ? 'Sending SMS...' : `Save & Send SMS Now (${paidMembers.length})`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
