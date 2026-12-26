import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Download,
  Edit2,
  Plus,
  Printer,
  Search,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import type {
  Member,
  MemberStatus,
  MemberTransfer,
  SavingsCategory,
  SavingsGroup,
  SavingsTransaction,
  SystemSettings,
  UserProfile,
  WeeklySession,
} from '../types/sacco.ts';
import { generateAnnualMemberStatementExcel } from '../services/excelReports.ts';
import {
  formatUgx,
  getCurrentDateDetails,
  getLocalIsoDate,
  normalizeUgandaPhone,
  parseWholeUgx,
  sumUgx,
} from '../utils/ugx.ts';

interface Props {
  currentUser: UserProfile;
  settings: SystemSettings;
  groups: SavingsGroup[];
  members: Member[];
  transfers: MemberTransfer[];
  categories: SavingsCategory[];
  sessions: WeeklySession[];
  transactions: SavingsTransaction[];
  initialGroupFilter?: string;
  initialMemberId?: string;
  canManage: boolean;
  canCorrectTx?: boolean;
  isSuperAdmin: boolean;
  onSaveMember: (
    payload: Omit<Member, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'> & { id?: string },
    previous?: Member
  ) => Promise<void>;
  onTransferMember: (
    member: Member,
    fromGroup: SavingsGroup,
    toGroup: SavingsGroup,
    reason: string
  ) => Promise<void>;
  onPermanentDeleteMember: (member: Member, reason: string) => Promise<void>;
  onEditTransaction?: (
    prevTx: SavingsTransaction,
    updatedTx: SavingsTransaction,
    reason: string
  ) => Promise<void>;
  onDeleteTransaction?: (tx: SavingsTransaction, reason: string) => Promise<void>;
  onLogReportExport: (report: {
    reportType: 'annual_member';
    fileName: string;
    memberId: string;
    memberName: string;
    year: number;
    totalUgx: number;
  }) => Promise<void>;
  onRecordPayment?: (member: Member) => void;
}

export const MembersView: React.FC<Props> = ({
  settings,
  groups,
  members,
  transfers,
  categories,
  sessions,
  transactions,
  initialGroupFilter,
  initialMemberId,
  canManage,
  canCorrectTx,
  isSuperAdmin,
  onSaveMember,
  onTransferMember,
  onPermanentDeleteMember,
  onEditTransaction,
  onDeleteTransaction,
  onLogReportExport,
  onRecordPayment,
}) => {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState(initialGroupFilter || 'all');
  const [statusFilter, setStatusFilter] = useState<'all' | MemberStatus>('all');
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(initialMemberId || null);
  const [accountYear, setAccountYear] = useState(settings.activeYear || getCurrentDateDetails().year);

  useEffect(() => {
    if (initialGroupFilter !== undefined) {
      setGroupFilter(initialGroupFilter);
    }
  }, [initialGroupFilter]);

  useEffect(() => {
    if (initialMemberId) {
      setSelectedMemberId(initialMemberId);
    }
  }, [initialMemberId]);

  // Add/Edit Modal
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [memberCode, setMemberCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [currentGroupId, setCurrentGroupId] = useState('');
  const [registrationDate, setRegistrationDate] = useState(getLocalIsoDate());
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Transfer Modal
  const [transferTarget, setTransferTarget] = useState<Member | null>(null);
  const [toGroupId, setToGroupId] = useState('');
  const [transferReason, setTransferReason] = useState('');

  // Permanent Delete Modal
  const [deleteTarget, setDeleteTarget] = useState<Member | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  // Member Account Transaction Edit/Delete Modals
  const [editingTx, setEditingTx] = useState<SavingsTransaction | null>(null);
  const [editTxAmount, setEditTxAmount] = useState('');
  const [editTxCategoryId, setEditTxCategoryId] = useState('');
  const [editTxWeek, setEditTxWeek] = useState('');
  const [editTxReason, setEditTxReason] = useState('');
  const [deletingTx, setDeletingTx] = useState<SavingsTransaction | null>(null);
  const [deleteTxReason, setDeleteTxReason] = useState('');
  const [txActionBusy, setTxActionBusy] = useState(false);
  const canEditAccountTxs = Boolean(isSuperAdmin || canCorrectTx);

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (statusFilter === 'all' && m.status === 'soft_deleted') return false;
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (groupFilter !== 'all' && m.currentGroupId !== groupFilter) return false;
      if (!q) return true;
      return (
        m.fullName.toLowerCase().includes(q) ||
        m.memberCode.toLowerCase().includes(q) ||
        m.phone.toLowerCase().includes(q)
      );
    });
  }, [members, search, groupFilter, statusFilter]);

  const selectedMember = useMemo(
    () => members.find((m) => m.id === selectedMemberId) || null,
    [members, selectedMemberId]
  );

  const memberTxs = useMemo(() => {
    if (!selectedMember) return [];
    return transactions
      .filter((t) => t.memberId === selectedMember.id)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }, [selectedMember, transactions]);

  const memberYearTxs = useMemo(
    () => memberTxs.filter((t) => t.year === accountYear),
    [memberTxs, accountYear]
  );

  const memberTotalAllTime = useMemo(
    () => sumUgx(memberTxs.map((t) => t.amountUgx)),
    [memberTxs]
  );

  const memberTotalYear = useMemo(
    () => sumUgx(memberYearTxs.map((t) => t.amountUgx)),
    [memberYearTxs]
  );

  const memberCategoryBalances = useMemo(() => {
    const map = new Map<string, { name: string; allTime: number; yearTotal: number }>();
    for (const c of categories) {
      map.set(c.id, { name: c.name, allTime: 0, yearTotal: 0 });
    }
    for (const t of memberTxs) {
      const existing = map.get(t.categoryId) || {
        name: t.categoryNameSnapshot,
        allTime: 0,
        yearTotal: 0,
      };
      existing.allTime += t.amountUgx;
      if (t.year === accountYear) existing.yearTotal += t.amountUgx;
      map.set(t.categoryId, existing);
    }
    return Array.from(map.entries()).map(([id, val]) => ({ id, ...val }));
  }, [categories, memberTxs, accountYear]);

  const weeklyMatrix = useMemo(() => {
    if (!selectedMember) return [];
    const sessByGroupWeek = new Map<string, WeeklySession>();
    for (const s of sessions) {
      if (s.year === accountYear) {
        sessByGroupWeek.set(`${s.groupId}_${s.weekNumber}`, s);
      }
    }
    return Array.from({ length: 52 }, (_, i) => {
      const week = i + 1;
      const wTxs = memberYearTxs.filter((t) => t.weekNumber === week);
      const total = sumUgx(wTxs.map((t) => t.amountUgx));
      const groupRecorded =
        wTxs.length > 0 || sessByGroupWeek.has(`${selectedMember.currentGroupId}_${week}`);
      let state: 'paid' | 'zero_missed' | 'not_recorded' = 'not_recorded';
      if (total > 0) state = 'paid';
      else if (groupRecorded) state = 'zero_missed';
      return { week, total, state, txCount: wTxs.length };
    });
  }, [selectedMember, sessions, memberYearTxs, accountYear]);

  const memberTransfers = useMemo(
    () =>
      selectedMember
        ? transfers.filter((tr) => tr.memberId === selectedMember.id)
        : [],
    [selectedMember, transfers]
  );

  const openAdd = () => {
    setEditing(null);
    setMemberCode(`MEM-${String(members.length + 1).padStart(4, '0')}`);
    setFullName('');
    setPhone('');
    setCurrentGroupId(groups.find((g) => g.isActive)?.id || groups[0]?.id || '');
    setRegistrationDate(getLocalIsoDate());
    setFormError('');
    setShowForm(true);
  };

  const openEdit = (m: Member) => {
    setEditing(m);
    setMemberCode(m.memberCode);
    setFullName(m.fullName);
    setPhone(m.phone);
    setCurrentGroupId(m.currentGroupId);
    setRegistrationDate(m.registrationDate);
    setFormError('');
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const p = normalizeUgandaPhone(phone);
    if (!p.valid) {
      setFormError(p.reason || 'Invalid telephone number');
      return;
    }
    if (!currentGroupId) {
      setFormError('Please select a savings group');
      return;
    }
    setSaving(true);
    try {
      await onSaveMember(
        {
          ...(editing ? { id: editing.id } : {}),
          memberCode,
          fullName,
          phone: p.normalized,
          currentGroupId,
          registrationDate,
          status: editing ? editing.status : 'active',
        },
        editing || undefined
      );
      setShowForm(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save member');
    } finally {
      setSaving(false);
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget || !toGroupId || toGroupId === transferTarget.currentGroupId) return;
    const fromGrp = groupMap.get(transferTarget.currentGroupId);
    const toGrp = groupMap.get(toGroupId);
    if (!fromGrp || !toGrp) return;
    setSaving(true);
    try {
      await onTransferMember(transferTarget, fromGrp, toGrp, transferReason || 'Member transfer');
      setTransferTarget(null);
      setTransferReason('');
    } finally {
      setSaving(false);
    }
  };

  const handleExportMemberStatement = async () => {
    if (!selectedMember) return;
    const res = await generateAnnualMemberStatementExcel({
      saccoName: settings.saccoName,
      member: selectedMember,
      group: groupMap.get(selectedMember.currentGroupId),
      year: accountYear,
      categories,
      sessions,
      transactions,
    });
    await onLogReportExport({
      reportType: 'annual_member',
      fileName: res.fileName,
      memberId: selectedMember.id,
      memberName: selectedMember.fullName,
      year: accountYear,
      totalUgx: res.totalUgx,
    });
  };

  if (selectedMember) {
    const paidWeeks = weeklyMatrix.filter((w) => w.state === 'paid').length;
    const missedWeeks = weeklyMatrix.filter((w) => w.state === 'zero_missed').length;
    const unrecordedWeeks = weeklyMatrix.filter((w) => w.state === 'not_recorded').length;
    const currentGroup = groupMap.get(selectedMember.currentGroupId);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedMemberId(null)}
              className="px-3 py-1.5 text-sm font-medium border border-slate-200 bg-white rounded-lg text-slate-700 hover:bg-slate-50"
            >
              Back to Members
            </button>
            <div>
              <h1 className="text-xl font-semibold text-slate-900">
                {selectedMember.fullName} ({selectedMember.memberCode})
              </h1>
              <p className="text-xs text-slate-600">
                Group: {currentGroup?.name || selectedMember.currentGroupId} · Phone: {selectedMember.phone} · Status: {selectedMember.status}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={accountYear}
              onChange={(e) => setAccountYear(Number(e.target.value))}
              className="px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg"
            >
              {[accountYear - 1, accountYear, accountYear + 1]
                .filter((y, idx, arr) => arr.indexOf(y) === idx)
                .map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
            </select>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium border border-slate-200 bg-white rounded-lg text-slate-700 hover:bg-slate-50"
            >
              <Printer className="w-4 h-4" />
              Print Receipt / Statement
            </button>
            {canManage && (
              <>
                <button
                  type="button"
                  onClick={() => openEdit(selectedMember)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium border border-slate-200 bg-white rounded-xl text-slate-700 hover:bg-slate-50 min-h-[38px]"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  Edit Member
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTransferTarget(selectedMember);
                    const other = groups.find(
                      (g) => g.id !== selectedMember.currentGroupId && g.isActive
                    );
                    setToGroupId(other?.id || '');
                    setTransferReason('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium border border-slate-200 bg-white rounded-xl text-slate-700 hover:bg-slate-50 min-h-[38px]"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  Transfer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteTarget(selectedMember);
                    setDeleteReason('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium border border-red-200 bg-red-50 rounded-xl text-red-700 hover:bg-red-100 min-h-[38px]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </>
            )}
            {onRecordPayment && selectedMember.status === 'active' && (
              <button
                type="button"
                onClick={() => onRecordPayment(selectedMember)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium bg-slate-900 text-white rounded-xl hover:bg-slate-800 min-h-[38px]"
              >
                Record Payment
              </button>
            )}
            <button
              type="button"
              onClick={handleExportMemberStatement}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 min-h-[38px]"
            >
              <Download className="w-4 h-4" />
              Annual Excel Statement
            </button>
          </div>
        </div>

        {/* Print Header */}
        <div className="hidden print-only border-b border-slate-300 pb-3 mb-4">
          <div className="text-lg font-bold">{settings.saccoName} — Member Savings Receipt & Statement</div>
          <div className="text-sm">
            Member: {selectedMember.fullName} ({selectedMember.memberCode}) · Group: {currentGroup?.name} · Year: {accountYear}
          </div>
        </div>

        {/* Account Summary KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Total Accumulated Savings</div>
            <div className="mt-1.5 text-xl font-semibold text-emerald-700 tabular-nums">
              {formatUgx(memberTotalAllTime)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">{accountYear} Annual Contributions</div>
            <div className="mt-1.5 text-xl font-semibold text-slate-900 tabular-nums">
              {formatUgx(memberTotalYear)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Weeks Paid ({accountYear})</div>
            <div className="mt-1.5 text-xl font-semibold text-slate-900 tabular-nums">
              {paidWeeks} weeks
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Missed vs. Unrecorded</div>
            <div className="mt-1.5 text-sm font-medium text-slate-900 tabular-nums">
              {missedWeeks} missed (UGX 0) · {unrecordedWeeks} not recorded
            </div>
          </div>
        </div>

        {/* Balances per Category */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-3">Balance by Savings Category</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2 pr-4">Category</th>
                  <th className="py-2 px-4 text-right">{accountYear} Total</th>
                  <th className="py-2 pl-4 text-right">All-Time Accumulated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {memberCategoryBalances.map((cb) => (
                  <tr key={cb.id}>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">{cb.name}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      {formatUgx(cb.yearTotal)}
                    </td>
                    <td className="py-2.5 pl-4 text-right tabular-nums font-medium text-emerald-700">
                      {formatUgx(cb.allTime)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 52-Week Matrix */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="text-base font-semibold text-slate-900">
              52-Week Contribution Status ({accountYear})
            </h2>
            <div className="text-xs text-slate-600">
              Green = Paid · Amber = Recorded Zero (Missed) · Neutral = Group Not Yet Recorded
            </div>
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-8 lg:grid-cols-[repeat(13,minmax(0,1fr))] gap-2">
            {weeklyMatrix.map((w) => {
              const cls =
                w.state === 'paid'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : w.state === 'zero_missed'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-slate-50 border-slate-200 text-slate-500';
              return (
                <div
                  key={w.week}
                  title={`Week ${w.week}: ${
                    w.state === 'paid'
                      ? formatUgx(w.total)
                      : w.state === 'zero_missed'
                      ? 'Contributed UGX 0 (Missed)'
                      : 'Group not recorded yet'
                  }`}
                  className={`border rounded-lg p-2 text-center ${cls}`}
                >
                  <div className="text-[11px] font-semibold">W{w.week}</div>
                  <div className="text-[10px] tabular-nums truncate mt-0.5">
                    {w.state === 'paid'
                      ? w.total.toLocaleString()
                      : w.state === 'zero_missed'
                      ? '0'
                      : '—'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Full Transaction Ledger */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              Transaction History (Preserves Original Group Attribution)
            </h2>
            {canEditAccountTxs && (
              <span className="text-xs text-slate-500">
                Edit or delete erroneous entries below — totals update automatically and are audited.
              </span>
            )}
          </div>

          {/* Mobile cards for transactions */}
          <div className="md:hidden space-y-2.5">
            {memberTxs.length === 0 ? (
              <div className="py-6 text-center text-sm text-slate-500">
                No savings transactions recorded for this member yet.
              </div>
            ) : (
              memberTxs.map((tx) => (
                <div key={tx.id} className="border border-slate-200 rounded-xl p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-medium text-sm text-slate-900">{tx.categoryNameSnapshot}</div>
                      <div className="text-xs text-slate-500">
                        {tx.year} · W{tx.weekNumber} · {tx.groupNameSnapshot}
                      </div>
                    </div>
                    <div className="tabular-nums font-semibold text-sm text-emerald-700">
                      {formatUgx(tx.amountUgx)}
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {tx.entryType}
                    {tx.correctionReason ? ` · ${tx.correctionReason}` : ''}
                  </div>
                  {canEditAccountTxs && onEditTransaction && onDeleteTransaction && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTx(tx);
                          setEditTxAmount(String(tx.amountUgx));
                          setEditTxCategoryId(tx.categoryId);
                          setEditTxWeek(String(tx.weekNumber));
                          setEditTxReason('');
                        }}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 min-h-[36px]"
                      >
                        Edit Entry
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeletingTx(tx);
                          setDeleteTxReason('');
                        }}
                        className="px-3 py-1.5 text-xs font-medium border border-red-200 rounded-lg text-red-700 bg-red-50 min-h-[36px]"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2 pr-3">Year / Week</th>
                  <th className="py-2 px-3">Group At Transaction</th>
                  <th className="py-2 px-3">Category</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3 text-right">Amount</th>
                  <th className="py-2 px-3">Recorded At</th>
                  {canEditAccountTxs && <th className="py-2 pl-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {memberTxs.length === 0 ? (
                  <tr>
                    <td colSpan={canEditAccountTxs ? 7 : 6} className="py-8 text-center text-slate-500">
                      No savings transactions recorded for this member yet.
                    </td>
                  </tr>
                ) : (
                  memberTxs.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2.5 pr-3 tabular-nums text-xs">
                        {tx.year} · W{tx.weekNumber}
                      </td>
                      <td className="py-2.5 px-3 text-slate-800">{tx.groupNameSnapshot}</td>
                      <td className="py-2.5 px-3 text-slate-800">{tx.categoryNameSnapshot}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        {tx.entryType}
                        {tx.correctionReason ? ` (${tx.correctionReason})` : ''}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-medium">
                        {formatUgx(tx.amountUgx)}
                      </td>
                      <td className="py-2.5 px-3 text-xs tabular-nums text-slate-500">
                        {tx.recordedAtClient.slice(0, 19).replace('T', ' ')}
                      </td>
                      {canEditAccountTxs && onEditTransaction && onDeleteTransaction && (
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap no-print">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTx(tx);
                                setEditTxAmount(String(tx.amountUgx));
                                setEditTxCategoryId(tx.categoryId);
                                setEditTxWeek(String(tx.weekNumber));
                                setEditTxReason('');
                              }}
                              className="px-2 py-1 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeletingTx(tx);
                                setDeleteTxReason('');
                              }}
                              className="px-2 py-1 text-xs font-medium border border-red-200 rounded-lg text-red-700 hover:bg-red-50"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {memberTransfers.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-base font-semibold text-slate-900 mb-3">Group Transfer History</h2>
            <div className="divide-y divide-slate-100 text-sm">
              {memberTransfers.map((tr) => (
                <div key={tr.id} className="py-2.5 flex flex-wrap justify-between gap-2">
                  <div>
                    <span className="font-medium">{tr.fromGroupName}</span> →{' '}
                    <span className="font-medium">{tr.toGroupName}</span> · {tr.reason}
                  </div>
                  <div className="text-xs font-mono text-slate-500">
                    {tr.transferredAt.slice(0, 10)} by {tr.transferredByName}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Member Management & Accounts</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Permanent member IDs, group transfers with historical attribution, soft deactivation, and individual savings accounts.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800"
          >
            <Plus className="w-4 h-4" />
            Add Member
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search members..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-xl min-h-[42px]"
          />
        </div>

        <select
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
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
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | MemberStatus)}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
        >
          <option value="all">Active & Inactive</option>
          <option value="active">Active Only</option>
          <option value="inactive">Inactive Only</option>
          <option value="soft_deleted">Soft Deleted</option>
        </select>
      </div>

      {/* Mobile Member Cards */}
      <div className="md:hidden space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
            No members match the selected filters.
          </div>
        ) : (
          filtered.map((m) => {
            const grp = groupMap.get(m.currentGroupId);
            const mTotal = sumUgx(
              transactions.filter((t) => t.memberId === m.id).map((t) => t.amountUgx)
            );
            return (
              <div key={m.id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => setSelectedMemberId(m.id)}
                      className="font-semibold text-base text-slate-900 hover:text-emerald-700 text-left"
                    >
                      {m.fullName}
                    </button>
                    <div className="text-xs tabular-nums text-slate-500">
                      {m.memberCode} · {m.phone}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold capitalize ${
                      m.status === 'active'
                        ? 'text-emerald-700'
                        : m.status === 'inactive'
                        ? 'text-amber-700'
                        : 'text-red-600'
                    }`}
                  >
                    {m.status === 'soft_deleted' ? 'Deleted' : m.status}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100">
                  <span className="text-slate-600">{grp?.name || m.currentGroupId}</span>
                  <span className="tabular-nums font-semibold text-emerald-700">
                    {formatUgx(mTotal)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {onRecordPayment && m.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => onRecordPayment(m)}
                      className="flex-1 px-3 py-2.5 text-xs font-semibold bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 min-h-[42px]"
                    >
                      Record Payment
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedMemberId(m.id)}
                    className="px-3 py-2.5 text-xs font-medium bg-slate-900 text-white rounded-xl min-h-[42px]"
                  >
                    Account
                  </button>
                  {canManage && m.status !== 'soft_deleted' && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEdit(m)}
                        className="px-3 py-2.5 text-xs font-medium border border-slate-200 text-slate-700 rounded-xl min-h-[42px]"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTransferTarget(m);
                          const other = groups.find((g) => g.id !== m.currentGroupId && g.isActive);
                          setToGroupId(other?.id || '');
                          setTransferReason('');
                        }}
                        className="px-3 py-2.5 text-xs font-medium border border-slate-200 text-slate-700 rounded-xl min-h-[42px]"
                      >
                        Transfer
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteTarget(m);
                          setDeleteReason('');
                        }}
                        className="px-3 py-2.5 text-xs font-medium border border-red-200 bg-red-50 text-red-700 rounded-xl min-h-[42px]"
                      >
                        Delete
                      </button>
                    </>
                  )}
                  {isSuperAdmin && m.status === 'soft_deleted' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteTarget(m);
                        setDeleteReason('');
                      }}
                      className="px-3 py-2.5 text-xs font-medium border border-red-300 bg-red-50 text-red-700 rounded-xl min-h-[42px]"
                    >
                      Permanent Delete
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Member Table */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-2xl overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <th className="py-3 px-4">Member ID</th>
              <th className="py-3 px-4">Full Name</th>
              <th className="py-3 px-4">Telephone</th>
              <th className="py-3 px-4">Assigned Group</th>
              <th className="py-3 px-4 text-right">Accumulated Savings</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-500">
                  No members match the selected filters.
                </td>
              </tr>
            ) : (
              filtered.map((m) => {
                const grp = groupMap.get(m.currentGroupId);
                const mTotal = sumUgx(
                  transactions.filter((t) => t.memberId === m.id).map((t) => t.amountUgx)
                );
                return (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs text-slate-700">{m.memberCode}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => setSelectedMemberId(m.id)}
                        className="font-medium text-slate-900 hover:text-emerald-700 text-left"
                      >
                        {m.fullName}
                      </button>
                      <div className="text-xs text-slate-500">Joined {m.registrationDate}</div>
                    </td>
                    <td className="py-3 px-4 tabular-nums text-xs text-slate-700">{m.phone}</td>
                    <td className="py-3 px-4 text-slate-700">{grp?.name || m.currentGroupId}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium">
                      {formatUgx(mTotal)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`text-xs font-medium ${
                          m.status === 'active'
                            ? 'text-emerald-700'
                            : m.status === 'inactive'
                            ? 'text-amber-700'
                            : 'text-red-600'
                        }`}
                      >
                        {m.status === 'soft_deleted' ? 'Soft Deleted' : m.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {onRecordPayment && m.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => onRecordPayment(m)}
                            className="px-2.5 py-1 text-xs font-medium bg-emerald-700 text-white rounded-md hover:bg-emerald-800 whitespace-nowrap"
                          >
                            Record Payment
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedMemberId(m.id)}
                          className="px-2.5 py-1 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
                        >
                          Account
                        </button>
                        {canManage && m.status !== 'soft_deleted' && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEdit(m)}
                              className="px-2 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setTransferTarget(m);
                                const other = groups.find((g) => g.id !== m.currentGroupId && g.isActive);
                                setToGroupId(other?.id || '');
                                setTransferReason('');
                              }}
                              title="Transfer between groups"
                              className="p-1.5 text-slate-600 border border-slate-200 rounded-md hover:bg-slate-50"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onSaveMember(
                                  {
                                    id: m.id,
                                    memberCode: m.memberCode,
                                    fullName: m.fullName,
                                    phone: m.phone,
                                    currentGroupId: m.currentGroupId,
                                    registrationDate: m.registrationDate,
                                    status: m.status === 'active' ? 'inactive' : 'active',
                                  },
                                  m
                                )
                              }
                              title={m.status === 'active' ? 'Deactivate' : 'Reactivate'}
                              className="p-1.5 text-amber-700 border border-amber-200 rounded-md hover:bg-amber-50"
                            >
                              {m.status === 'active' ? (
                                <UserX className="w-3.5 h-3.5" />
                              ) : (
                                <UserCheck className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onSaveMember(
                                  {
                                    id: m.id,
                                    memberCode: m.memberCode,
                                    fullName: m.fullName,
                                    phone: m.phone,
                                    currentGroupId: m.currentGroupId,
                                    registrationDate: m.registrationDate,
                                    status: 'soft_deleted',
                                    deletedAt: new Date().toISOString(),
                                  },
                                  m
                                )
                              }
                              title="Soft delete member (preserves financial history)"
                              className="p-1.5 text-red-600 border border-red-200 rounded-md hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {isSuperAdmin && m.status === 'soft_deleted' && (
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteTarget(m);
                              setDeleteReason('');
                            }}
                            className="px-2 py-1 text-xs font-medium text-red-700 border border-red-300 rounded-md hover:bg-red-50"
                          >
                            Permanent Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Member Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <h2 className="text-lg font-semibold text-slate-900">
              {editing ? 'Edit Member Details' : 'Register New Member'}
            </h2>
            {editing && (
              <p className="text-xs text-slate-500">
                Editing name or telephone preserves all historical savings transaction snapshots.
              </p>
            )}
            {formError && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                {formError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>Permanent Member ID</span>
                <input
                  required
                  disabled={Boolean(editing)}
                  value={memberCode}
                  onChange={(e) => setMemberCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-100"
                />
              </label>
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>Registration Date</span>
                <input
                  type="date"
                  required
                  value={registrationDate}
                  onChange={(e) => setRegistrationDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </label>
            </div>
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Full Name</span>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Telephone Number (07... or +256...)</span>
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </label>
            {!editing && (
              <label className="block text-xs font-medium text-slate-700 space-y-1">
                <span>Assigned Savings Group</span>
                <select
                  required
                  value={currentGroupId}
                  onChange={(e) => setCurrentGroupId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.groupCode})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 text-sm font-medium border border-slate-200 rounded-lg text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800"
              >
                {saving ? 'Saving...' : 'Save Member'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Transfer Member Modal */}
      {transferTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleTransferSubmit}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <h2 className="text-lg font-semibold text-slate-900">Transfer Member Group</h2>
            <p className="text-xs text-slate-600">
              Transferring <strong>{transferTarget.fullName}</strong> from{' '}
              <strong>{groupMap.get(transferTarget.currentGroupId)?.name}</strong>. All previous transactions remain attributed to their original group.
            </p>
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Destination Group</span>
              <select
                required
                value={toGroupId}
                onChange={(e) => setToGroupId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">Select destination group...</option>
                {groups
                  .filter((g) => g.id !== transferTarget.currentGroupId)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.groupCode})
                    </option>
                  ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Transfer Reason</span>
              <input
                required
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTransferTarget(null)}
                className="px-4 py-2 text-sm border border-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !toGroupId}
                className="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg"
              >
                Confirm Transfer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Member Modal (Soft or Permanent for Super Admin) */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await onPermanentDeleteMember(
                deleteTarget,
                deleteReason.trim() || 'Removed by Super Admin'
              );
              setDeleteTarget(null);
              if (selectedMemberId === deleteTarget.id) setSelectedMemberId(null);
            }}
            className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-lg font-semibold text-red-700">
              Delete Member — {deleteTarget.fullName}
            </h2>
            <p className="text-xs text-slate-600">
              Existing transactions count:{' '}
              {transactions.filter((t) => t.memberId === deleteTarget.id).length}. Use Soft Delete to preserve savings history, or Permanent Delete (Super Admin) to erase the member record.
            </p>
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Authorization Reason</span>
              <input
                required
                minLength={3}
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-sm border border-slate-200 rounded-xl"
              >
                Cancel
              </button>
              {deleteTarget.status !== 'soft_deleted' && (
                <button
                  type="button"
                  onClick={async () => {
                    await onSaveMember(
                      {
                        id: deleteTarget.id,
                        memberCode: deleteTarget.memberCode,
                        fullName: deleteTarget.fullName,
                        phone: deleteTarget.phone,
                        currentGroupId: deleteTarget.currentGroupId,
                        registrationDate: deleteTarget.registrationDate,
                        status: 'soft_deleted',
                        deletedAt: new Date().toISOString(),
                      },
                      deleteTarget
                    );
                    setDeleteTarget(null);
                    if (selectedMemberId === deleteTarget.id) setSelectedMemberId(null);
                  }}
                  className="px-4 py-2 text-sm font-medium bg-amber-600 text-white rounded-xl hover:bg-amber-700"
                >
                  Soft Delete
                </button>
              )}
              {isSuperAdmin && (
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-red-600 text-white rounded-xl hover:bg-red-700"
                >
                  Permanent Delete
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Edit Member Transaction Modal */}
      {editingTx && onEditTransaction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setTxActionBusy(true);
              try {
                const chosenCat = categories.find((c) => c.id === editTxCategoryId);
                const updated: SavingsTransaction = {
                  ...editingTx,
                  amountUgx: parseWholeUgx(editTxAmount),
                  categoryId: chosenCat ? chosenCat.id : editingTx.categoryId,
                  categoryNameSnapshot: chosenCat
                    ? chosenCat.name
                    : editingTx.categoryNameSnapshot,
                  weekNumber: Math.min(52, Math.max(1, Number(editTxWeek) || editingTx.weekNumber)),
                  entryType: 'correction',
                  correctionReason: editTxReason.trim(),
                };
                await onEditTransaction(editingTx, updated, editTxReason.trim());
                setEditingTx(null);
              } finally {
                setTxActionBusy(false);
              }
            }}
            className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-lg font-semibold text-slate-900">
              Edit Member Transaction Entry
            </h2>
            <p className="text-xs text-slate-600">
              Correcting an entry automatically recalculates weekly group totals and records an audit entry.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>Amount (UGX)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  required
                  value={editTxAmount}
                  onChange={(e) => setEditTxAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl font-mono"
                />
              </label>
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>Week Number (1–52)</span>
                <input
                  type="number"
                  min={1}
                  max={52}
                  required
                  value={editTxWeek}
                  onChange={(e) => setEditTxWeek(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl font-mono"
                />
              </label>
            </div>
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Savings Category</span>
              <select
                value={editTxCategoryId}
                onChange={(e) => setEditTxCategoryId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Reason for Correction</span>
              <input
                required
                minLength={3}
                value={editTxReason}
                onChange={(e) => setEditTxReason(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="px-4 py-2 text-sm border border-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={txActionBusy}
                className="px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 disabled:opacity-60"
              >
                {txActionBusy ? 'Saving...' : 'Save Correction'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Member Transaction Modal */}
      {deletingTx && onDeleteTransaction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setTxActionBusy(true);
              try {
                await onDeleteTransaction(deletingTx, deleteTxReason.trim());
                setDeletingTx(null);
              } finally {
                setTxActionBusy(false);
              }
            }}
            className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-lg font-semibold text-red-700">Delete Erroneous Entry</h2>
            <p className="text-xs text-slate-600">
              Remove <strong>{formatUgx(deletingTx.amountUgx)}</strong> ({deletingTx.categoryNameSnapshot}, W{deletingTx.weekNumber}/{deletingTx.year}) and recalculate totals?
            </p>
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Reason for Deletion</span>
              <input
                required
                minLength={3}
                value={deleteTxReason}
                onChange={(e) => setDeleteTxReason(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingTx(null)}
                className="px-4 py-2 text-sm border border-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={txActionBusy}
                className="px-4 py-2 text-sm font-medium bg-red-600 text-white rounded-xl hover:bg-red-700 disabled:opacity-60"
              >
                {txActionBusy ? 'Deleting...' : 'Delete Entry'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
