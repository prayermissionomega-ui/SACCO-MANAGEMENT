import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  RefreshCw,
} from 'lucide-react';
import type {
  Member,
  SavingsCategory,
  SavingsGroup,
  SavingsTransaction,
  SmsBatch,
  SmsMessage,
  SystemSettings,
  WeeklySession,
} from '../types/sacco.ts';
import { formatUgx, getCurrentDateDetails, sumUgx } from '../utils/ugx.ts';

interface Props {
  settings: SystemSettings;
  groups: SavingsGroup[];
  members: Member[];
  categories: SavingsCategory[];
  sessions: WeeklySession[];
  transactions: SavingsTransaction[];
  smsBatches: SmsBatch[];
  smsMessages: SmsMessage[];
  estimatedSmsBalance: number;
  syncStateLabel: string;
  queuedCount: number;
  conflictCount: number;
  onNavigate: (tab: string, context?: { groupId?: string; weekNumber?: number }) => void;
  onSeedDemo?: () => void;
  canSeedDemo?: boolean;
}

export const DashboardView: React.FC<Props> = ({
  settings,
  groups,
  members,
  categories,
  sessions,
  transactions,
  smsBatches,
  smsMessages,
  estimatedSmsBalance,
  syncStateLabel,
  queuedCount,
  conflictCount,
  onNavigate,
  onSeedDemo,
  canSeedDemo,
}) => {
  const today = getCurrentDateDetails();
  const [selectedYear, setSelectedYear] = useState<number>(today.year);
  const [selectedWeek, setSelectedWeek] = useState<number>(today.weekNumber);

  const activeGroups = useMemo(() => groups.filter((g) => g.isActive), [groups]);
  const activeMembers = useMemo(() => members.filter((m) => m.status === 'active'), [members]);

  const yearTransactions = useMemo(
    () => transactions.filter((t) => t.year === selectedYear),
    [transactions, selectedYear]
  );

  const totalYearSavings = useMemo(
    () => sumUgx(yearTransactions.map((t) => t.amountUgx)),
    [yearTransactions]
  );

  const savingsByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of categories) map.set(c.id, 0);
    for (const t of yearTransactions) {
      map.set(t.categoryId, (map.get(t.categoryId) || 0) + t.amountUgx);
    }
    return categories.map((c) => ({
      category: c,
      total: map.get(c.id) || 0,
    }));
  }, [categories, yearTransactions]);

  const weekSessions = useMemo(
    () =>
      sessions.filter((s) => s.year === selectedYear && s.weekNumber === selectedWeek),
    [sessions, selectedYear, selectedWeek]
  );

  const completedGroups = useMemo(() => {
    const map = new Map(weekSessions.map((s) => [s.groupId, s]));
    return activeGroups.filter((g) => {
      const s = map.get(g.id);
      return s && s.status === 'finalized';
    });
  }, [activeGroups, weekSessions]);

  const awaitingGroups = useMemo(() => {
    const map = new Map(weekSessions.map((s) => [s.groupId, s]));
    return activeGroups.filter((g) => {
      const s = map.get(g.id);
      return !s || s.status !== 'finalized';
    });
  }, [activeGroups, weekSessions]);

  const weekPaidCount = useMemo(
    () => weekSessions.reduce((acc, s) => acc + s.paidCount, 0),
    [weekSessions]
  );
  const weekUnpaidCount = useMemo(
    () => weekSessions.reduce((acc, s) => acc + s.unpaidCount, 0),
    [weekSessions]
  );

  const weeklyPerformance = useMemo(() => {
    const byWeek = new Map<number, number>();
    for (const t of yearTransactions) {
      byWeek.set(t.weekNumber, (byWeek.get(t.weekNumber) || 0) + t.amountUgx);
    }
    const entries = Array.from(byWeek.entries())
      .sort((a, b) => a[0] - b[0])
      .slice(-12);
    const max = Math.max(1, ...entries.map((e) => e[1]));
    return { entries, max };
  }, [yearTransactions]);

  const failedSmsCount = useMemo(
    () => smsMessages.filter((m) => m.status === 'failed' || m.status === 'blocked').length,
    [smsMessages]
  );
  const pendingBatchCount = useMemo(
    () => smsBatches.filter((b) => b.status === 'prepared').length,
    [smsBatches]
  );

  const lowThreshold = Math.max(...(settings.lowCreditThresholds || [100, 50, 10]));
  const isLowSms = estimatedSmsBalance <= lowThreshold;

  const isViewingToday = selectedYear === today.year && selectedWeek === today.weekNumber;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Lucid Live Date & Action Banner */}
      <div className="bg-gradient-to-br from-[#064E3B] via-[#047857] to-[#0F766E] text-white rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="text-xs text-emerald-100/95">
            {today.dayName}, {today.formattedDate} · Week {today.weekNumber} of 52
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            {settings.saccoName}
          </h1>
          <p className="text-xs sm:text-sm text-emerald-100/90">
            Viewing Financial Year {selectedYear} · Saving Week {selectedWeek} · {settings.smsContentOptions.smsCategoryName || 'Saving'} SMS active
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          {groups.length === 0 && canSeedDemo && onSeedDemo && (
            <button
              type="button"
              onClick={onSeedDemo}
              className="flex-1 sm:flex-none px-4 py-2.5 min-h-[44px] text-sm font-semibold bg-emerald-950/60 hover:bg-emerald-950/80 text-white border border-emerald-400/30 rounded-xl transition-colors whitespace-nowrap"
            >
              Load Starter Data
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('weekly', { weekNumber: selectedWeek })}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold bg-white text-emerald-900 rounded-xl hover:bg-emerald-50 transition-colors whitespace-nowrap"
          >
            Record Member Payments
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Period Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            Year
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-200 rounded-xl text-slate-900"
            >
              {[selectedYear - 1, selectedYear, selectedYear + 1, today.year]
                .filter((y, idx, arr) => arr.indexOf(y) === idx)
                .sort((a, b) => a - b)
                .map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            Week
            <select
              value={selectedWeek}
              onChange={(e) => setSelectedWeek(Number(e.target.value))}
              className="px-3 py-2 min-h-[40px] text-sm bg-white border border-slate-200 rounded-xl text-slate-900"
            >
              {Array.from({ length: 52 }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>
                  Week {w}{w === today.weekNumber && selectedYear === today.year ? ' (Current)' : ''}
                </option>
              ))}
            </select>
          </label>
          {!isViewingToday && (
            <button
              type="button"
              onClick={() => {
                setSelectedYear(today.year);
                setSelectedWeek(today.weekNumber);
              }}
              className="px-3 py-2 min-h-[40px] text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl hover:bg-emerald-100 whitespace-nowrap"
            >
              Jump to Today (W{today.weekNumber})
            </button>
          )}
        </div>
        <div className="text-xs text-slate-500 tabular-nums">
          {today.weekSpan.startDate} to {today.weekSpan.endDate}
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Registered Groups</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-semibold text-slate-900 tabular-nums">
              {groups.length}
            </span>
            <span className="text-xs text-slate-600">{activeGroups.length} active</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Active Members</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-semibold text-slate-900 tabular-nums">
              {activeMembers.length}
            </span>
            <span className="text-xs text-slate-600">{members.length} total</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Collected ({selectedYear})</div>
          <div className="mt-2 text-2xl font-semibold text-emerald-700 tabular-nums">
            {formatUgx(totalYearSavings)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">SMS Credits (Est. Remaining)</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span
              className={`text-2xl font-semibold tabular-nums ${
                isLowSms ? 'text-amber-600' : 'text-slate-900'
              }`}
            >
              {estimatedSmsBalance.toLocaleString()}
            </span>
            <span className="text-xs text-slate-600">
              {isLowSms ? 'Low Credit Warning' : 'Available'}
            </span>
          </div>
        </div>
      </div>

      {/* Operational Status Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('weekly')}
          className="text-left bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 transition-colors"
        >
          <div className="text-xs text-slate-500">Week {selectedWeek} Paid / Unpaid</div>
          <div className="mt-1.5 text-base font-semibold text-slate-900 tabular-nums">
            {weekPaidCount} Paid · {weekUnpaidCount} Unpaid
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sms-centre')}
          className="text-left bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 transition-colors"
        >
          <div className="text-xs text-slate-500">Pending SMS Batches</div>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-base font-semibold text-slate-900 tabular-nums">
              {pendingBatchCount} awaiting approval
            </span>
            <ArrowRight className="w-4 h-4 text-slate-400" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('failed-sms')}
          className="text-left bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 transition-colors"
        >
          <div className="text-xs text-slate-500">Failed / Blocked SMS</div>
          <div className="mt-1.5 flex items-center justify-between">
            <span
              className={`text-base font-semibold tabular-nums ${
                failedSmsCount > 0 ? 'text-red-600' : 'text-slate-900'
              }`}
            >
              {failedSmsCount} messages
            </span>
            <ArrowRight className="w-4 h-4 text-slate-400" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sync')}
          className="text-left bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 transition-colors"
        >
          <div className="text-xs text-slate-500">Synchronization Status</div>
          <div className="mt-1.5 flex items-center gap-2 text-sm font-medium text-slate-900">
            <RefreshCw className="w-4 h-4 text-slate-500 shrink-0" />
            <span className="truncate">
              {syncStateLabel}
              {queuedCount > 0 ? ` (${queuedCount} queued)` : ''}
              {conflictCount > 0 ? ` · ${conflictCount} conflicts` : ''}
            </span>
          </div>
        </button>
      </div>

      {/* Category Breakdown + Weekly Performance Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900">Savings by Category ({selectedYear})</h2>
            <button
              type="button"
              onClick={() => onNavigate('categories')}
              className="text-xs font-medium text-emerald-700 hover:underline"
            >
              Manage Categories
            </button>
          </div>
          {savingsByCategory.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No savings categories configured yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {savingsByCategory.map(({ category, total }) => {
                const pct = totalYearSavings > 0 ? Math.round((total / totalYearSavings) * 100) : 0;
                return (
                  <div key={category.id} className="py-3 space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <div className="font-medium text-slate-900">
                        {category.name}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          · {category.scope === 'sacco_wide' ? 'SACCO-wide' : 'Group-specific'} ·{' '}
                          {category.contributionRule}
                        </span>
                      </div>
                      <div className="tabular-nums font-medium text-slate-900">
                        {formatUgx(total)}
                      </div>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-700 rounded-full transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900">Weekly Savings Performance</h2>
            <span className="text-xs text-slate-500">Last 12 recorded weeks</span>
          </div>
          {weeklyPerformance.entries.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-sm text-slate-500">No weekly savings recorded yet for {selectedYear}.</p>
              <button
                type="button"
                onClick={() => onNavigate('weekly')}
                className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
              >
                Record Week {selectedWeek} Savings
              </button>
            </div>
          ) : (
            <div className="h-48 flex items-end gap-2 pt-4">
              {weeklyPerformance.entries.map(([wk, amt]) => {
                const heightPct = Math.max(8, Math.round((amt / weeklyPerformance.max) * 100));
                return (
                  <div key={wk} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                    <div
                      title={`Week ${wk}: ${formatUgx(amt)}`}
                      className="w-full bg-emerald-700/90 hover:bg-emerald-700 rounded-t transition-all"
                      style={{ height: `${heightPct}%` }}
                    />
                    <span className="text-[11px] tabular-nums text-slate-500">W{wk}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Groups Completed vs Awaiting for Selected Week */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-3">
            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Completed Weekly Records — Week {selectedWeek} ({completedGroups.length})
            </h2>
          </div>
          {completedGroups.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">
              No groups have finalized Week {selectedWeek} yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {completedGroups.map((g) => {
                const sess = weekSessions.find((s) => s.groupId === g.id);
                return (
                  <div key={g.id} className="py-2.5 flex items-center justify-between text-sm">
                    <div>
                      <div className="font-medium text-slate-900">{g.name}</div>
                      <div className="text-xs text-slate-500">
                        {sess?.paidCount || 0} paid · {sess?.unpaidCount || 0} unpaid
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="tabular-nums font-medium text-slate-900">
                        {formatUgx(sess?.totalCollectedUgx || 0)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigate('weekly', { groupId: g.id, weekNumber: selectedWeek })}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        View
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-3">
            {awaitingGroups.length > 0 ? (
              <Clock className="w-4 h-4 text-amber-600" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-slate-400" />
            )}
            <h2 className="text-base font-semibold text-slate-900">
              Awaiting Weekly Recording — Week {selectedWeek} ({awaitingGroups.length})
            </h2>
          </div>
          {awaitingGroups.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">
              All active groups have finalized Week {selectedWeek}.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {awaitingGroups.map((g) => {
                const sess = weekSessions.find((s) => s.groupId === g.id);
                return (
                  <div key={g.id} className="py-2.5 flex items-center justify-between text-sm">
                    <div>
                      <div className="font-medium text-slate-900">{g.name}</div>
                      <div className="text-xs text-slate-500">
                        {sess ? `Current stage: ${sess.status}` : 'Not yet recorded'} · Chair: {g.chairpersonName}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('weekly', { groupId: g.id, weekNumber: selectedWeek })}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap"
                    >
                      {sess ? 'Continue' : 'Record'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
