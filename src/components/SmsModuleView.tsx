import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Printer,
  RefreshCw,
  Send,
  Settings,
  ShieldAlert,
} from 'lucide-react';
import type {
  Member,
  SavingsGroup,
  SmsBalanceReconciliation,
  SmsBatch,
  SmsCreditPurchase,
  SmsMessage,
  SystemSettings,
  SavingsTransaction,
  UserProfile,
} from '../types/sacco.ts';
import { authFetch } from '../lib/firebase.ts';
import {
  formatUgx,
  getLocalIsoDate,
  isSmsEligibleCategoryName,
  normalizeUgandaPhone,
  parseWholeUgx,
  sumUgx,
} from '../utils/ugx.ts';

interface Props {
  activeSubTab: 'centre' | 'credits' | 'failed';
  currentUser: UserProfile;
  settings: SystemSettings;
  groups: SavingsGroup[];
  members: Member[];
  smsBatches: SmsBatch[];
  smsMessages: SmsMessage[];
  transactions?: SavingsTransaction[];
  creditPurchases: SmsCreditPurchase[];
  reconciliations: SmsBalanceReconciliation[];
  estimatedBalance: number;
  totalPurchased: number;
  successfulConsumed: number;
  isOnline: boolean;
  canApproveSms: boolean;
  canManageCredits: boolean;
  onUpdateBatchAndMessages: (
    batch: SmsBatch,
    messages: SmsMessage[],
    auditAction: string
  ) => Promise<void>;
  onUpdateSingleMessage: (msg: SmsMessage, auditAction: string) => Promise<void>;
  onUpdateMemberPhone: (member: Member, newPhone: string) => Promise<void>;
  onRecordPurchase: (purchase: {
    providerName: string;
    creditsPurchased: number;
    amountPaidUgx: number;
    providerTxRef: string;
    purchasedAt: string;
    notes?: string;
  }) => Promise<void>;
  onRecordReconciliation: (rec: {
    providerName: string;
    providerReportedBalance: number;
    internalEstimatedBalance: number;
    source: 'api_live' | 'manual';
    notes?: string;
  }) => Promise<void>;
  onRebuildBatch?: (batch: SmsBatch) => Promise<void>;
  onOpenSettings?: () => void;
}

const FAILURE_REASONS = [
  'Insufficient SMS balance',
  'Invalid telephone number',
  'Network failure',
  'Provider rejection',
  'Sender ID problem',
  'Message encoding or length problem',
  'Delivery failure',
  'SMS gateway unavailable',
  'Unknown error',
];

export const SmsModuleView: React.FC<Props> = ({
  activeSubTab,
  currentUser,
  settings,
  groups,
  members,
  smsBatches,
  smsMessages,
  transactions = [],
  creditPurchases,
  reconciliations,
  estimatedBalance,
  totalPurchased,
  successfulConsumed,
  isOnline,
  canApproveSms,
  canManageCredits,
  onUpdateBatchAndMessages,
  onUpdateSingleMessage,
  onUpdateMemberPhone,
  onRecordPurchase,
  onRecordReconciliation,
  onRebuildBatch,
  onOpenSettings,
}) => {
  const [selectedBatchId, setSelectedBatchId] = useState<string>(smsBatches[0]?.id || '');
  const [sendingBatchId, setSendingBatchId] = useState<string | null>(null);
  const [rebuildingBatchId, setRebuildingBatchId] = useState<string | null>(null);
  const [banner, setBanner] = useState('');
  const [errBanner, setErrBanner] = useState('');

  // Credit Management States
  const [liveStatus, setLiveStatus] = useState<string>('');
  const [checkingLive, setCheckingLive] = useState(false);
  const [creditsToAdd, setCreditsToAdd] = useState('');
  const [amountPaidStr, setAmountPaidStr] = useState('');
  const [txRef, setTxRef] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(getLocalIsoDate());
  const [manualProviderBal, setManualProviderBal] = useState('');
  const [manualNotes, setManualNotes] = useState('');

  // Failed SMS Filters & Phone Editor
  const [failGroupFilter, setFailGroupFilter] = useState('all');
  const [failWeekFilter, setFailWeekFilter] = useState('all');
  const [failReasonFilter, setFailReasonFilter] = useState('all');
  const [editingPhoneMsg, setEditingPhoneMsg] = useState<SmsMessage | null>(null);
  const [correctedPhone, setCorrectedPhone] = useState('');
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [checkingStatuses, setCheckingStatuses] = useState(false);

  const smsCategoryName = settings.smsContentOptions?.smsCategoryName || 'Saving';

  const selectedBatch = useMemo(
    () => smsBatches.find((b) => b.id === selectedBatchId) || smsBatches[0] || null,
    [smsBatches, selectedBatchId]
  );

  const batchMessages = useMemo(
    () => (selectedBatch ? smsMessages.filter((m) => m.batchId === selectedBatch.id) : []),
    [smsMessages, selectedBatch]
  );

  const failedMessages = useMemo(
    () =>
      smsMessages.filter(
        (m) =>
          (m.status === 'failed' || m.status === 'blocked' || m.status === 'unknown') &&
          (failGroupFilter === 'all' || m.groupId === failGroupFilter) &&
          (failWeekFilter === 'all' || String(m.weekNumber) === failWeekFilter) &&
          (failReasonFilter === 'all' ||
            (m.failureReason || '').toLowerCase().includes(failReasonFilter.toLowerCase()))
      ),
    [smsMessages, failGroupFilter, failWeekFilter, failReasonFilter]
  );

  const lowThresholds = settings.lowCreditThresholds || [100, 50, 10];
  const sortedThresholds = [...lowThresholds].sort((a, b) => a - b);
  const activeWarningThreshold = sortedThresholds.find((t) => estimatedBalance <= t);

  const handleApproveAndSendBatch = async (batch: SmsBatch) => {
    setBanner('');
    setErrBanner('');
    if (!canApproveSms) {
      setErrBanner('Only Administrator and Super Administrator roles can approve and send SMS batches.');
      return;
    }
    if (!isOnline) {
      setErrBanner('Sending SMS requires active internet connectivity.');
      return;
    }
    const smsTargetCategory = settings.smsContentOptions?.smsCategoryName || 'Saving';
    const includeOtherCats = Boolean(settings.smsContentOptions?.includeExtraCategories);
    const getPaidWeekAmount = (msg: SmsMessage): number => {
      const memberSessionTxs = transactions.filter(
        (t) => t.sessionId === msg.sessionId && t.memberId === msg.memberId
      );
      if (includeOtherCats) {
        return sumUgx(memberSessionTxs.map((t) => t.amountUgx));
      }
      return sumUgx(
        memberSessionTxs
          .filter((t) => isSmsEligibleCategoryName(t.categoryNameSnapshot, smsTargetCategory))
          .map((t) => t.amountUgx)
      );
    };

    const msgs = smsMessages.filter((m) => m.batchId === batch.id);
    // Block any pending message whose member has UGX 0 saved for that week (protects even legacy batches!)
    const unpaidIds = new Set<string>();
    const sanitizedMsgs: SmsMessage[] = msgs.map((m) => {
      if (m.status === 'pending' && getPaidWeekAmount(m) <= 0) {
        unpaidIds.add(m.id);
        return {
          ...m,
          status: 'blocked' as const,
          failureReason: `No ${smsTargetCategory} amount paid this week — SMS skipped`,
          updatedAt: new Date().toISOString(),
        };
      }
      return m;
    });

    // Only send eligible pending single-segment messages for members who actually paid > UGX 0
    const eligible = sanitizedMsgs.filter(
      (m) => m.status === 'pending' && m.segmentCount <= 1 && !unpaidIds.has(m.id)
    );
    if (eligible.length === 0) {
      if (unpaidIds.size > 0) {
        await onUpdateBatchAndMessages(
          {
            ...batch,
            status: 'blocked',
            eligibleMessages: 0,
            blockedMessages: sanitizedMsgs.filter((m) => m.status === 'blocked').length,
            updatedAt: new Date().toISOString(),
          },
          sanitizedMsgs,
          'SKIP_UNPAID_SMS_BATCH'
        );
        setErrBanner(
          `Skipped ${unpaidIds.size} unpaid member(s): no SMS is sent when no ${smsTargetCategory} amount was paid for that week.`
        );
      } else {
        setErrBanner('No pending single-segment messages for paid members in this batch.');
      }
      return;
    }

    // Credit sufficiency guard (BulkSMS Uganda enforces its live API balance, including free test credits)
    if (settings.smsGateway !== 'bulksms_uganda' && estimatedBalance < eligible.length) {
      const insufficientMsgs = sanitizedMsgs.map((m) =>
        m.status === 'pending'
          ? {
              ...m,
              status: 'failed' as const,
              failureReason: 'Insufficient SMS balance',
              updatedAt: new Date().toISOString(),
            }
          : m
      );
      await onUpdateBatchAndMessages(
        {
          ...batch,
          status: 'blocked',
          failedCount: eligible.length,
          updatedAt: new Date().toISOString(),
        },
        insufficientMsgs,
        'BLOCK_SMS_BATCH_INSUFFICIENT_CREDITS'
      );
      setErrBanner(
        `Blocked batch: requires ${eligible.length} SMS credits, but estimated remaining balance is ${estimatedBalance}.`
      );
      return;
    }

    setSendingBatchId(batch.id);
    const now = new Date().toISOString();
    try {
      // Reserve credits and mark batch approved + sending
      const approvedBatch: SmsBatch = {
        ...batch,
        status: 'sending',
        eligibleMessages: eligible.length,
        blockedMessages: sanitizedMsgs.filter((m) => m.status === 'blocked').length,
        reservedCredits: eligible.length,
        approvedBy: currentUser.uid,
        approvedByName: currentUser.fullName,
        approvedAt: now,
        updatedAt: now,
      };
      await onUpdateBatchAndMessages(approvedBatch, sanitizedMsgs, 'APPROVE_AND_RESERVE_SMS_BATCH');

      // Dispatch via authenticated backend gateway proxy
      const resp = await authFetch('/api/sms/send-batch', {
        method: 'POST',
        body: JSON.stringify({
          gateway: settings.smsGateway,
          senderId: settings.smsSenderId,
          messages: eligible.map((m) => ({
            id: m.id,
            to: m.recipientPhone,
            message: m.finalMessage,
            encoding: m.encoding,
            segmentCount: m.segmentCount,
            weekAmountUgx: getPaidWeekAmount(m),
          })),
        }),
      });
      const json = (await resp.json()) as {
        provider: string;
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
        throw new Error(json.error || `Gateway request failed (HTTP ${resp.status})`);
      }

      const outcomeMap = new Map(json.outcomes.map((o) => [o.id, o]));
      const finishTime = new Date().toISOString();
      const updatedMsgs: SmsMessage[] = sanitizedMsgs.map((m) => {
        const out = outcomeMap.get(m.id);
        if (!out) return m;
        return {
          ...m,
          status: out.status,
          providerName: json.provider,
          ...(out.providerMessageId ? { providerMessageId: out.providerMessageId } : {}),
          ...(out.providerCostUgx !== undefined ? { providerCostUgx: out.providerCostUgx } : {}),
          ...(out.failureReason ? { failureReason: out.failureReason } : {}),
          lastAttemptAt: finishTime,
          updatedAt: finishTime,
        };
      });

      const sentCount = updatedMsgs.filter((m) =>
        ['submitted', 'accepted', 'delivered'].includes(m.status)
      ).length;
      const failedCount = updatedMsgs.filter((m) => m.status === 'failed').length;

      await onUpdateBatchAndMessages(
        {
          ...approvedBatch,
          status: 'completed',
          reservedCredits: 0,
          sentCount,
          failedCount,
          updatedAt: finishTime,
        },
        updatedMsgs,
        'COMPLETE_SMS_BATCH_DISPATCH'
      );
      setBanner(
        `Batch processed via ${json.provider}: ${sentCount} accepted/submitted, ${failedCount} failed.`
      );
    } catch (err) {
      setErrBanner(err instanceof Error ? err.message : 'SMS batch dispatch failed');
    } finally {
      setSendingBatchId(null);
    }
  };

  const handleCheckLiveBalance = async () => {
    setCheckingLive(true);
    setLiveStatus('');
    try {
      const resp = await authFetch(
        `/api/sms/balance?gateway=${encodeURIComponent(settings.smsGateway)}`
      );
      const data = (await resp.json()) as {
        provider: string;
        liveSupported: boolean;
        configured: boolean;
        balanceCredits?: number;
        message: string;
      };
      setLiveStatus(data.message);
      if (data.liveSupported && data.configured && data.balanceCredits !== undefined) {
        await onRecordReconciliation({
          providerName: data.provider,
          providerReportedBalance: data.balanceCredits,
          internalEstimatedBalance: estimatedBalance,
          source: 'api_live',
          notes: data.message,
        });
      }
    } catch (err) {
      setLiveStatus(err instanceof Error ? err.message : 'Live balance check failed');
    } finally {
      setCheckingLive(false);
    }
  };

  const handleCheckDeliveryStatuses = async (targetBatchId?: string) => {
    setBanner('');
    setErrBanner('');
    if (!isOnline) {
      setErrBanner('Internet connectivity is required to check delivery statuses.');
      return;
    }
    const pendingProviderIds = smsMessages
      .filter(
        (m) =>
          (!targetBatchId || m.batchId === targetBatchId) &&
          Boolean(m.providerMessageId) &&
          (m.status === 'accepted' || m.status === 'submitted')
      )
      .map((m) => m.providerMessageId!)
      .slice(0, 100);

    if (pendingProviderIds.length === 0) {
      setBanner('No dispatched BulkSMS Uganda messages awaiting final delivery confirmation.');
      return;
    }

    setCheckingStatuses(true);
    try {
      const pollResp = await authFetch('/api/sms/check-statuses', {
        method: 'POST',
        body: JSON.stringify({
          gateway: settings.smsGateway,
          providerMessageIds: pendingProviderIds,
        }),
      });
      const pollJson = (await pollResp.json()) as {
        events?: Array<{ providerMessageId: string; status: string; failureReason?: string }>;
        error?: string;
      };
      if (!pollResp.ok) {
        throw new Error(pollJson.error || `Status check failed (HTTP ${pollResp.status})`);
      }

      const events = pollJson.events || [];
      let updated = 0;
      for (const ev of events) {
        const match = smsMessages.find((m) => m.providerMessageId === ev.providerMessageId);
        if (!match) continue;
        const normalized = ev.status.toLowerCase();
        const nextStatus =
          normalized === 'success' || normalized === 'delivered'
            ? 'delivered'
            : normalized === 'failed' || normalized === 'expired' || normalized === 'rejected'
            ? 'failed'
            : 'accepted';
        if (match.status !== nextStatus) {
          await onUpdateSingleMessage(
            {
              ...match,
              status: nextStatus,
              ...(ev.failureReason
                ? { failureReason: ev.failureReason }
                : nextStatus === 'failed'
                ? { failureReason: `Provider status: ${ev.status}` }
                : {}),
              updatedAt: new Date().toISOString(),
            },
            'POLL_BULKSMS_DELIVERY_STATUS'
          );
          updated += 1;
        }
      }
      setBanner(
        `Checked ${pendingProviderIds.length} dispatched message(s) via BulkSMS Uganda: ${updated} status change(s) updated.`
      );
    } catch (err) {
      setErrBanner(err instanceof Error ? err.message : 'Unable to check BulkSMS delivery statuses');
    } finally {
      setCheckingStatuses(false);
    }
  };

  const handleRetryFailedMessage = async (msg: SmsMessage) => {
    if (['submitted', 'accepted', 'delivered'].includes(msg.status)) {
      setErrBanner('Duplicate protection: this message was already successfully submitted.');
      return;
    }
    if (msg.segmentCount > 1 || msg.status === 'blocked') {
      setErrBanner('Cannot retry blocked message exceeding 1 SMS segment.');
      return;
    }
    if (!isOnline) {
      setErrBanner('Internet connectivity is required to retry SMS messages.');
      return;
    }
    if (settings.smsGateway !== 'bulksms_uganda' && estimatedBalance < 1) {
      setErrBanner('Insufficient SMS credits to retry this message.');
      return;
    }

    const smsTargetCategory = settings.smsContentOptions?.smsCategoryName || 'Saving';
    const includeOtherCats = Boolean(settings.smsContentOptions?.includeExtraCategories);
    const memberSessionTxs = transactions.filter(
      (t) => t.sessionId === msg.sessionId && t.memberId === msg.memberId
    );
    const paidWeekAmount = includeOtherCats
      ? sumUgx(memberSessionTxs.map((t) => t.amountUgx))
      : sumUgx(
          memberSessionTxs
            .filter((t) => isSmsEligibleCategoryName(t.categoryNameSnapshot, smsTargetCategory))
            .map((t) => t.amountUgx)
        );
    if (paidWeekAmount <= 0) {
      setErrBanner(
        `Cannot send SMS to ${msg.memberName}: no ${smsTargetCategory} amount was paid for Week ${msg.weekNumber}.`
      );
      return;
    }

    setRetryingId(msg.id);
    setErrBanner('');
    try {
      const resp = await authFetch('/api/sms/send-batch', {
        method: 'POST',
        body: JSON.stringify({
          gateway: settings.smsGateway,
          senderId: settings.smsSenderId,
          messages: [
            {
              id: msg.id,
              to: msg.recipientPhone,
              message: msg.finalMessage,
              encoding: msg.encoding,
              segmentCount: msg.segmentCount,
              weekAmountUgx: paidWeekAmount,
            },
          ],
        }),
      });
      const json = (await resp.json()) as {
        provider: string;
        outcomes?: Array<{
          id: string;
          status: 'submitted' | 'accepted' | 'failed';
          providerMessageId?: string;
          failureReason?: string;
        }>;
      };
      const out = json.outcomes?.[0];
      if (!out) throw new Error('Empty response from SMS gateway');
      const now = new Date().toISOString();
      const historyEntry = {
        attemptAt: now,
        retriedBy: currentUser.uid,
        retriedByName: currentUser.fullName,
        previousPhone: msg.recipientPhone,
        newPhone: msg.recipientPhone,
        outcome: out.status,
        ...(out.failureReason ? { reason: out.failureReason } : {}),
      };
      await onUpdateSingleMessage(
        {
          ...msg,
          status: out.status,
          providerName: json.provider,
          ...(out.providerMessageId ? { providerMessageId: out.providerMessageId } : {}),
          ...(out.failureReason ? { failureReason: out.failureReason } : { failureReason: '' }),
          retryCount: msg.retryCount + 1,
          retryHistory: [...(msg.retryHistory || []), historyEntry],
          lastAttemptAt: now,
          updatedAt: now,
        },
        'RETRY_FAILED_SMS'
      );
      setBanner(`Retry completed: status is now ${out.status}.`);
    } catch (err) {
      setErrBanner(err instanceof Error ? err.message : 'Retry failed');
    } finally {
      setRetryingId(null);
    }
  };

  if (activeSubTab === 'credits') {
    const lastRec = reconciliations[0];
    const failedTotal = smsMessages.filter((m) => m.status === 'failed' || m.status === 'blocked').length;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">SMS Credit Management</h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Track purchased credits, single-segment consumption, live gateway balance ({settings.smsGateway}), and reconciliation.
            </p>
          </div>
          <button
            type="button"
            disabled={!isOnline || checkingLive}
            onClick={handleCheckLiveBalance}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${checkingLive ? 'animate-spin' : ''}`} />
            Verify Live Provider Balance
          </button>
        </div>

        {activeWarningThreshold !== undefined && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-3 text-sm text-amber-900">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
            <span>
              Low SMS Credit Warning: Remaining estimated balance ({estimatedBalance}) is at or below threshold ({activeWarningThreshold} credits).
            </span>
          </div>
        )}

        {liveStatus && (
          <div className="p-3.5 bg-slate-100 border border-slate-200 rounded-xl text-sm text-slate-800">
            {liveStatus}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs text-slate-500">Internally Estimated Remaining</div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums text-emerald-700">
              {estimatedBalance.toLocaleString()} credits
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {lastRec?.source === 'api_live' ? 'Last verified via live API' : 'Internally estimated / manual'}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs text-slate-500">Total Purchased Credits</div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums text-slate-900">
              {totalPurchased.toLocaleString()}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs text-slate-500">Successful SMS Consumed</div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums text-slate-900">
              {successfulConsumed.toLocaleString()}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs text-slate-500">Failed / Blocked (Unbilled)</div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums text-red-600">
              {failedTotal}
            </div>
          </div>
        </div>

        {canManageCredits && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await onRecordPurchase({
                  providerName: settings.smsGateway,
                  creditsPurchased: parseWholeUgx(creditsToAdd),
                  amountPaidUgx: parseWholeUgx(amountPaidStr),
                  providerTxRef: txRef.trim(),
                  purchasedAt: purchaseDate,
                });
                setCreditsToAdd('');
                setAmountPaidStr('');
                setTxRef('');
              }}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-slate-700" />
                <h2 className="text-base font-semibold text-slate-900">Record SMS Credit Top-Up</h2>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Credits Purchased</span>
                  <input
                    type="number"
                    min={1}
                    required
                    value={creditsToAdd}
                    onChange={(e) => setCreditsToAdd(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Amount Paid (UGX)</span>
                  <input
                    type="number"
                    min={0}
                    required
                    value={amountPaidStr}
                    onChange={(e) => setAmountPaidStr(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Provider Transaction Ref</span>
                  <input
                    required
                    value={txRef}
                    onChange={(e) => setTxRef(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Top-Up Date</span>
                  <input
                    type="date"
                    required
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </label>
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800"
              >
                Save Credit Purchase
              </button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await onRecordReconciliation({
                  providerName: settings.smsGateway,
                  providerReportedBalance: parseWholeUgx(manualProviderBal),
                  internalEstimatedBalance: estimatedBalance,
                  source: 'manual',
                  notes: manualNotes.trim() || 'Manual portal balance check',
                });
                setManualProviderBal('');
                setManualNotes('');
              }}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <h2 className="text-base font-semibold text-slate-900">
                Manual Balance Reconciliation
              </h2>
              <p className="text-xs text-slate-600">
                Record the provider portal balance when live API verification is unavailable.
              </p>
              <label className="block text-xs font-medium text-slate-700 space-y-1">
                <span>Provider Reported Balance (Credits)</span>
                <input
                  type="number"
                  min={0}
                  required
                  value={manualProviderBal}
                  onChange={(e) => setManualProviderBal(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700 space-y-1">
                <span>Reconciliation Notes</span>
                <input
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </label>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
              >
                Log Manual Reconciliation
              </button>
            </form>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-3">Credit Purchase History</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 px-4">Provider</th>
                  <th className="py-2 px-4">Transaction Ref</th>
                  <th className="py-2 px-4 text-right">Credits</th>
                  <th className="py-2 pl-4 text-right">Amount Paid</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {creditPurchases.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      No SMS credit top-ups recorded yet.
                    </td>
                  </tr>
                ) : (
                  creditPurchases.map((cp) => (
                    <tr key={cp.id}>
                      <td className="py-2.5 pr-4 font-mono text-xs">{cp.purchasedAt}</td>
                      <td className="py-2.5 px-4">{cp.providerName}</td>
                      <td className="py-2.5 px-4 font-mono text-xs">{cp.providerTxRef}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium">
                        {cp.creditsPurchased.toLocaleString()}
                      </td>
                      <td className="py-2.5 pl-4 text-right font-mono tabular-nums">
                        {formatUgx(cp.amountPaidUgx)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (activeSubTab === 'failed') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Failed SMS Management</h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Inspect failure reasons, correct member telephone numbers, and safely retry eligible failed SMS with idempotency protection.
            </p>
          </div>
          <button
            type="button"
            disabled={!isOnline || checkingStatuses}
            onClick={() => handleCheckDeliveryStatuses()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium border border-slate-200 bg-white rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${checkingStatuses ? 'animate-spin' : ''}`} />
            {checkingStatuses ? 'Checking BulkSMS...' : 'Check Delivery Statuses'}
          </button>
        </div>

        {banner && (
          <div className="p-3.5 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl">
            {banner}
          </div>
        )}
        {errBanner && (
          <div className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl">
            {errBanner}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <select
            value={failGroupFilter}
            onChange={(e) => setFailGroupFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          >
            <option value="all">All Groups</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <select
            value={failWeekFilter}
            onChange={(e) => setFailWeekFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          >
            <option value="all">All Weeks</option>
            {Array.from({ length: 52 }, (_, i) => i + 1).map((w) => (
              <option key={w} value={String(w)}>
                Week {w}
              </option>
            ))}
          </select>

          <select
            value={failReasonFilter}
            onChange={(e) => setFailReasonFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          >
            <option value="all">All Failure Reasons</option>
            {FAILURE_REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Member & Group</th>
                <th className="py-3 px-4">Phone</th>
                <th className="py-3 px-4">Week</th>
                <th className="py-3 px-4">Status & Failure Reason</th>
                <th className="py-3 px-4">Retries</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {failedMessages.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    No failed or blocked SMS matching these filters.
                  </td>
                </tr>
              ) : (
                failedMessages.map((msg) => (
                  <tr key={msg.id}>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{msg.memberName}</div>
                      <div className="text-xs text-slate-500">{msg.groupName}</div>
                    </td>
                    <td className="py-3 px-4 tabular-nums text-xs">{msg.recipientPhone}</td>
                    <td className="py-3 px-4 tabular-nums text-xs">
                      {msg.year} · W{msg.weekNumber}
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-xs font-semibold text-red-700 capitalize">
                        {msg.status}
                      </div>
                      <div className="text-xs text-slate-600">
                        {msg.failureReason || 'Unknown error'}
                      </div>
                    </td>
                    <td className="py-3 px-4 tabular-nums text-xs">{msg.retryCount}</td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        {canManageCredits && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPhoneMsg(msg);
                                setCorrectedPhone(msg.recipientPhone);
                              }}
                              className="px-2.5 py-1 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50"
                            >
                              Fix Phone
                            </button>
                            <button
                              type="button"
                              disabled={
                                retryingId === msg.id ||
                                msg.status === 'blocked' ||
                                msg.segmentCount > 1
                              }
                              onClick={() => handleRetryFailedMessage(msg)}
                              className="px-2.5 py-1 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50"
                            >
                              {retryingId === msg.id ? 'Retrying...' : 'Retry'}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {editingPhoneMsg && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const norm = normalizeUgandaPhone(correctedPhone);
                if (!norm.valid) {
                  setErrBanner(norm.reason || 'Invalid telephone number');
                  return;
                }
                const mem = members.find((m) => m.id === editingPhoneMsg.memberId);
                if (mem) {
                  await onUpdateMemberPhone(mem, norm.normalized);
                }
                await onUpdateSingleMessage(
                  {
                    ...editingPhoneMsg,
                    recipientPhone: norm.normalized,
                    updatedAt: new Date().toISOString(),
                  },
                  'CORRECT_SMS_PHONE'
                );
                setEditingPhoneMsg(null);
              }}
              className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <h3 className="text-base font-semibold text-slate-900">
                Correct Telephone Number — {editingPhoneMsg.memberName}
              </h3>
              <input
                required
                value={correctedPhone}
                onChange={(e) => setCorrectedPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPhoneMsg(null)}
                  className="px-4 py-2 text-sm border border-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-lg"
                >
                  Update Number
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // Default SubTab: SMS Notification Centre (Batch Preview & Approval)
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">SMS Notification Centre</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Personalized single-segment messages for <strong className="text-emerald-800">{smsCategoryName}</strong> only (160 GSM-7 / 70 Unicode max). Zero messages are sent before approval.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-sm">
          <span className="text-slate-600">
            Est. Credits:{' '}
            <strong className="tabular-nums text-emerald-800">
              {estimatedBalance.toLocaleString()}
            </strong>
          </span>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-emerald-200 bg-emerald-50/70 text-emerald-900 rounded-xl hover:bg-emerald-100 min-h-[38px]"
            >
              <Settings className="w-3.5 h-3.5" />
              SMS Settings
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 bg-white rounded-xl hover:bg-slate-50 min-h-[38px]"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Receipts
          </button>
        </div>
      </div>

      {/* Active Rule & Manual Mode Notice */}
      <div className="p-3.5 bg-emerald-50/80 border border-emerald-200 rounded-2xl text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2 no-print">
        <span>
          <strong>Active SMS Rule:</strong> Only <strong>{smsCategoryName}</strong> weekly payment &amp; total saving balance are included in messages
          {settings.smsContentOptions?.includeExtraCategories
            ? ' (other categories are currently enabled in Settings).'
            : ' (other categories such as MUNOMUKABI are recorded only and excluded from SMS).'}
        </span>
        <span className="font-medium text-emerald-800">
          Gateway: {settings.smsGateway === 'bulksms_uganda' ? 'BulkSMS Uganda' : 'Manual Mode'}
        </span>
      </div>

      {settings.smsGateway === 'manual' && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-sm text-amber-900 no-print">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              SMS gateway is set to <strong>Manual Mode</strong>. Live dispatches will not reach BulkSMS Uganda until switched in System Settings.
            </span>
          </div>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="px-3 py-1.5 text-xs font-semibold bg-amber-800 text-white rounded-lg hover:bg-amber-900"
            >
              Configure BulkSMS Uganda
            </button>
          )}
        </div>
      )}

      {banner && (
        <div className="p-3.5 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center gap-2 no-print">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{banner}</span>
        </div>
      )}
      {errBanner && (
        <div className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-2xl no-print">
          {errBanner}
        </div>
      )}

      {smsBatches.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm text-slate-600">
            No SMS batches have been prepared yet. Finalize a group's weekly savings record to automatically prepare its personalized SMS batch.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-2 no-print">
            <h2 className="text-sm font-semibold text-slate-900 px-1 pb-2 border-b border-slate-100">
              Prepared & Sent Batches
            </h2>
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {smsBatches.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSelectedBatchId(b.id)}
                  className={`w-full text-left p-3 rounded-lg transition-colors ${
                    selectedBatch?.id === b.id ? 'bg-slate-100' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between text-sm font-medium text-slate-900">
                    <span>{b.groupNameSnapshot}</span>
                    <span className="text-xs capitalize text-slate-600">{b.status}</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1 tabular-nums">
                    W{b.weekNumber}/{b.year} · {b.eligibleMessages} eligible · {b.blockedMessages} blocked
                  </div>
                </button>
              ))}
            </div>
          </div>

          {selectedBatch && (
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    {selectedBatch.groupNameSnapshot} — Week {selectedBatch.weekNumber}, {selectedBatch.year}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {selectedBatch.totalMessages} members · Est. {selectedBatch.estimatedCredits} credits · Status: {selectedBatch.status.toUpperCase()}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedBatch.status !== 'prepared' && (
                    <button
                      type="button"
                      disabled={!isOnline || checkingStatuses}
                      onClick={() => handleCheckDeliveryStatuses(selectedBatch.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 bg-white rounded-lg hover:bg-slate-50 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checkingStatuses ? 'animate-spin' : ''}`} />
                      {checkingStatuses ? 'Checking...' : 'Check Delivery Status'}
                    </button>
                  )}

                  {selectedBatch.status === 'prepared' && (
                    <div className="flex flex-wrap items-center gap-2">
                      {onRebuildBatch && canApproveSms && (
                        <button
                          type="button"
                          disabled={rebuildingBatchId === selectedBatch.id || !isOnline}
                          onClick={async () => {
                            setBanner('');
                            setErrBanner('');
                            setRebuildingBatchId(selectedBatch.id);
                            try {
                              await onRebuildBatch(selectedBatch);
                              setBanner(
                                `Rebuilt SMS batch for ${selectedBatch.groupNameSnapshot} (W${selectedBatch.weekNumber}) using your latest Settings (${smsCategoryName} only).`
                              );
                            } catch (err) {
                              setErrBanner(
                                err instanceof Error ? err.message : 'Unable to rebuild SMS batch.'
                              );
                            } finally {
                              setRebuildingBatchId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-emerald-200 bg-emerald-50 text-emerald-900 rounded-xl hover:bg-emerald-100 disabled:opacity-50 min-h-[40px]"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${
                              rebuildingBatchId === selectedBatch.id ? 'animate-spin' : ''
                            }`}
                          />
                          {rebuildingBatchId === selectedBatch.id
                            ? 'Rebuilding...'
                            : 'Rebuild from Settings'}
                        </button>
                      )}
                      {canApproveSms ? (
                        <button
                          type="button"
                          disabled={sendingBatchId === selectedBatch.id || !isOnline}
                          onClick={() => handleApproveAndSendBatch(selectedBatch)}
                          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 disabled:opacity-50 min-h-[40px]"
                        >
                          <Send className="w-4 h-4" />
                          {sendingBatchId === selectedBatch.id
                            ? 'Dispatching...'
                            : 'Approve & Send Batch'}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                          <ShieldAlert className="w-4 h-4" />
                          Administrator or Super Admin required to approve
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Mobile card layout for SMS messages */}
              <div className="md:hidden space-y-3">
                {batchMessages.map((m) => (
                  <div
                    key={m.id}
                    className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/40 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-slate-900">{m.memberName}</div>
                        <div className="text-xs tabular-nums text-slate-500">{m.recipientPhone}</div>
                      </div>
                      <span
                        className={`text-xs font-semibold capitalize ${
                          m.status === 'delivered' || m.status === 'accepted' || m.status === 'submitted'
                            ? 'text-emerald-700'
                            : m.status === 'failed' || m.status === 'blocked'
                            ? 'text-red-600'
                            : 'text-slate-600'
                        }`}
                      >
                        {m.status}
                      </span>
                    </div>
                    <div className="text-xs text-slate-800 bg-white border border-slate-200 rounded-lg p-2.5 leading-relaxed">
                      {m.finalMessage}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-slate-500">
                      <span>
                        {m.charCount}/{m.encoding === 'GSM-7' ? 160 : 70} chars · {m.encoding} · {m.segmentCount} seg
                      </span>
                    </div>
                    {m.omittedFields && m.omittedFields.length > 0 && (
                      <div className="text-[11px] text-amber-700">
                        Auto-shortened (omitted: {m.omittedFields.join(', ')})
                      </div>
                    )}
                    {m.failureReason && (
                      <div className="text-[11px] text-red-600">{m.failureReason}</div>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop table layout */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2 pr-3">Member</th>
                      <th className="py-2 px-3">Final Approved SMS Text</th>
                      <th className="py-2 px-3">Length & Encoding</th>
                      <th className="py-2 pl-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batchMessages.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2.5 pr-3 align-top">
                          <div className="font-medium text-slate-900">{m.memberName}</div>
                          <div className="text-xs tabular-nums text-slate-500">{m.recipientPhone}</div>
                        </td>
                        <td className="py-2.5 px-3 align-top">
                          <div className="text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded p-2 leading-relaxed">
                            {m.finalMessage}
                          </div>
                          {m.omittedFields && m.omittedFields.length > 0 && (
                            <div className="text-[11px] text-amber-700 mt-1">
                              Auto-shortened to fit 1 segment (omitted: {m.omittedFields.join(', ')})
                            </div>
                          )}
                          {m.failureReason && (
                            <div className="text-[11px] text-red-600 mt-1">{m.failureReason}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-top tabular-nums text-xs whitespace-nowrap">
                          <div>
                            {m.charCount}/{m.encoding === 'GSM-7' ? 160 : 70}
                          </div>
                          <div className="text-slate-500">
                            {m.encoding} · {m.segmentCount} seg
                          </div>
                        </td>
                        <td className="py-2.5 pl-3 align-top text-xs capitalize">
                          <span
                            className={
                              m.status === 'delivered' || m.status === 'accepted' || m.status === 'submitted'
                                ? 'text-emerald-700 font-semibold'
                                : m.status === 'failed' || m.status === 'blocked'
                                ? 'text-red-600 font-semibold'
                                : 'text-slate-600'
                            }
                          >
                            {m.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
