import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import type {
  Member,
  ReportRecord,
  SavingsCategory,
  SavingsGroup,
  SavingsTransaction,
  SystemSettings,
  WeeklySession,
} from '../types/sacco.ts';
import {
  generateAnnualGroupExcelReport,
  generateAnnualMemberStatementExcel,
  generateOverallSaccoExcelReport,
  generateWeeklyExcelReport,
} from '../services/excelReports.ts';
import { formatUgx, getCurrentDateDetails, sumUgx } from '../utils/ugx.ts';

interface Props {
  settings: SystemSettings;
  groups: SavingsGroup[];
  members: Member[];
  categories: SavingsCategory[];
  sessions: WeeklySession[];
  transactions: SavingsTransaction[];
  reports: ReportRecord[];
  canExport: boolean;
  onLogReportExport: (report: Omit<ReportRecord, 'id' | 'generatedBy' | 'generatedByName' | 'createdAt'>) => Promise<void>;
}

export const ReportsView: React.FC<Props> = ({
  settings,
  groups,
  members,
  categories,
  sessions,
  transactions,
  reports,
  canExport,
  onLogReportExport,
}) => {
  const today = useMemo(() => getCurrentDateDetails(), []);
  const [year, setYear] = useState<number>(settings.activeYear || today.year);
  const [selectedGroupId, setSelectedGroupId] = useState<string>(groups[0]?.id || '');
  const [selectedMemberId, setSelectedMemberId] = useState<string>(members[0]?.id || '');
  const [archiveGroupFilter, setArchiveGroupFilter] = useState<string>('all');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    if (!selectedGroupId && groups[0]?.id) {
      setSelectedGroupId(groups[0].id);
    }
  }, [groups, selectedGroupId]);

  useEffect(() => {
    if (!selectedMemberId && members[0]?.id) {
      setSelectedMemberId(members[0].id);
    }
  }, [members, selectedMemberId]);

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);

  const saccoSummary = useMemo(() => {
    const yearTxs = transactions.filter((t) => t.year === year);
    const total = sumUgx(yearTxs.map((t) => t.amountUgx));
    const savingMembers = new Set(yearTxs.filter((t) => t.amountUgx > 0).map((t) => t.memberId)).size;
    const byGroup = groups.map((g) => {
      const gTxs = yearTxs.filter((t) => t.groupIdAtTx === g.id);
      const gSessions = sessions.filter((s) => s.groupId === g.id && s.year === year);
      const gActive = members.filter((m) => m.currentGroupId === g.id && m.status === 'active').length;
      return {
        group: g,
        total: sumUgx(gTxs.map((t) => t.amountUgx)),
        recordedWeeks: gSessions.length,
        activeMembers: gActive,
      };
    });
    return { total, savingMembers, byGroup };
  }, [transactions, groups, sessions, members, year]);

  const filteredArchive = useMemo(
    () =>
      reports.filter(
        (r) =>
          r.year === year &&
          (archiveGroupFilter === 'all' || r.groupId === archiveGroupFilter)
      ),
    [reports, year, archiveGroupFilter]
  );

  const handleOverallSacco = async () => {
    if (!canExport) return;
    setBusy('sacco');
    try {
      const res = await generateOverallSaccoExcelReport({
        saccoName: settings.saccoName,
        year,
        groups,
        members,
        categories,
        sessions,
        transactions,
      });
      await onLogReportExport({
        reportType: 'annual_sacco',
        fileName: res.fileName,
        year,
        totalUgx: res.totalUgx,
      });
    } finally {
      setBusy('');
    }
  };

  const handleAnnualGroup = async () => {
    const grp = groupMap.get(selectedGroupId);
    if (!grp || !canExport) return;
    setBusy('group');
    try {
      const res = await generateAnnualGroupExcelReport({
        saccoName: settings.saccoName,
        group: grp,
        year,
        members,
        categories,
        sessions,
        transactions,
      });
      await onLogReportExport({
        reportType: 'annual_group',
        fileName: res.fileName,
        groupId: grp.id,
        groupName: grp.name,
        year,
        totalUgx: res.totalUgx,
      });
    } finally {
      setBusy('');
    }
  };

  const handleAnnualMember = async () => {
    const mem = members.find((m) => m.id === selectedMemberId);
    if (!mem || !canExport) return;
    setBusy('member');
    try {
      const res = await generateAnnualMemberStatementExcel({
        saccoName: settings.saccoName,
        member: mem,
        group: groupMap.get(mem.currentGroupId),
        year,
        categories,
        sessions,
        transactions,
      });
      await onLogReportExport({
        reportType: 'annual_member',
        fileName: res.fileName,
        memberId: mem.id,
        memberName: mem.fullName,
        year,
        totalUgx: res.totalUgx,
      });
    } finally {
      setBusy('');
    }
  };

  const handleRegenerateWeekly = async (session: WeeklySession) => {
    const grp = groupMap.get(session.groupId);
    if (!grp || !canExport) return;
    const sTxs = transactions.filter((t) => t.sessionId === session.id);
    const res = await generateWeeklyExcelReport({
      saccoName: settings.saccoName,
      group: grp,
      session,
      members,
      categories,
      transactions: sTxs,
    });
    await onLogReportExport({
      reportType: 'weekly_group',
      fileName: res.fileName,
      groupId: grp.id,
      groupName: grp.name,
      year: session.year,
      weekNumber: session.weekNumber,
      totalUgx: res.totalUgx,
      paidCount: res.paidCount,
      unpaidCount: res.unpaidCount,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Excel Reports & Annual Statements</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Generate reconciled multi-sheet Excel workbooks directly from saved SACCO records (online or offline).
          </p>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
          Financial Year
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          >
            {[year - 1, year, year + 1]
              .filter((y, i, a) => a.indexOf(y) === i)
              .map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
          </select>
        </label>
      </div>

      {/* Annual Export Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Overall SACCO Annual Report</h2>
            <p className="text-xs text-slate-600 mt-1">
              All groups comparison, category totals, active vs. saving members, and grand annual UGX total.
            </p>
          </div>
          <div className="text-sm tabular-nums font-semibold text-emerald-700">
            {year} Total: {formatUgx(saccoSummary.total)}
          </div>
          <button
            type="button"
            disabled={!canExport || busy === 'sacco'}
            onClick={handleOverallSacco}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {busy === 'sacco' ? 'Generating...' : `Export SACCO_${year}.xlsx`}
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Annual Group Report</h2>
            <p className="text-xs text-slate-600 mt-1">
              Category totals, member performance summary, missed weeks, and 52-week breakdown.
            </p>
          </div>
          <select
            value={selectedGroupId}
            onChange={(e) => setSelectedGroupId(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.groupCode})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!canExport || !selectedGroupId || busy === 'group'}
            onClick={handleAnnualGroup}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            {busy === 'group' ? 'Generating...' : 'Export Annual Group .xlsx'}
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Annual Member Statement</h2>
            <p className="text-xs text-slate-600 mt-1">
              Annual Summary, Week 1–52 Overview, and one dedicated worksheet per savings category.
            </p>
          </div>
          <select
            value={selectedMemberId}
            onChange={(e) => setSelectedMemberId(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
          >
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName} ({m.memberCode})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!canExport || !selectedMemberId || busy === 'member'}
            onClick={handleAnnualMember}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            {busy === 'member' ? 'Generating...' : 'Export Member Statement .xlsx'}
          </button>
        </div>
      </div>

      {/* Live Group Comparison Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h2 className="text-base font-semibold text-slate-900 mb-3">
          {year} Group-by-Group Comparison ({saccoSummary.savingMembers} members saved)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2 pr-4">Group ID</th>
                <th className="py-2 px-4">Group Name</th>
                <th className="py-2 px-4 text-right">Active Members</th>
                <th className="py-2 px-4 text-right">Recorded Weeks</th>
                <th className="py-2 pl-4 text-right">Annual Savings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {saccoSummary.byGroup.map((row) => (
                <tr key={row.group.id}>
                  <td className="py-2.5 pr-4 font-mono text-xs">{row.group.groupCode}</td>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{row.group.name}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums">{row.activeMembers}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums">{row.recordedWeeks}</td>
                  <td className="py-2.5 pl-4 text-right tabular-nums font-medium text-emerald-700">
                    {formatUgx(row.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Finalized Weekly Reports + Export Archive */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">
            Finalized Weekly Group Workbooks & Report Archive ({year})
          </h2>
          <select
            value={archiveGroupFilter}
            onChange={(e) => setArchiveGroupFilter(e.target.value)}
            className="px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg"
          >
            <option value="all">All Groups</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2 pr-4">Group</th>
                <th className="py-2 px-4">Week</th>
                <th className="py-2 px-4">Recording Date</th>
                <th className="py-2 px-4 text-right">Paid / Unpaid</th>
                <th className="py-2 px-4 text-right">Total</th>
                <th className="py-2 pl-4 text-right">Workbook</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sessions
                .filter(
                  (s) =>
                    s.year === year &&
                    s.status === 'finalized' &&
                    (archiveGroupFilter === 'all' || s.groupId === archiveGroupFilter)
                )
                .map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">{s.groupNameSnapshot}</td>
                    <td className="py-2.5 px-4 text-xs tabular-nums">Week {s.weekNumber}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 tabular-nums">{s.recordingDate}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-xs">
                      {s.paidCount} / {s.unpaidCount}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums font-medium">
                      {formatUgx(s.totalCollectedUgx)}
                    </td>
                    <td className="py-2.5 pl-4 text-right">
                      <button
                        type="button"
                        disabled={!canExport}
                        onClick={() => handleRegenerateWeekly(s)}
                        className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download .xlsx
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        {filteredArchive.length > 0 && (
          <div className="pt-3 border-t border-slate-100">
            <div className="text-xs font-medium text-slate-500 mb-2">Recent Export History</div>
            <div className="divide-y divide-slate-100 text-xs">
              {filteredArchive.slice(0, 10).map((r) => (
                <div key={r.id} className="py-1.5 flex flex-wrap justify-between gap-2 text-slate-600">
                  <span className="font-mono text-slate-900">{r.fileName}</span>
                  <span>
                    {formatUgx(r.totalUgx)} · Exported by {r.generatedByName} on{' '}
                    {r.createdAt.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
