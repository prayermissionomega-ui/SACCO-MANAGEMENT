import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Edit2,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type { Member, SavingsGroup, SavingsTransaction, WeeklySession } from '../types/sacco.ts';
import { formatUgx, getLocalIsoDate, normalizeUgandaPhone, sumUgx } from '../utils/ugx.ts';

interface Props {
  groups: SavingsGroup[];
  members: Member[];
  sessions: WeeklySession[];
  transactions: SavingsTransaction[];
  canManage: boolean;
  canManageMembers: boolean;
  canRecordWeekly: boolean;
  isSuperAdmin: boolean;
  onSaveGroup: (
    payload: Omit<SavingsGroup, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'> & { id?: string },
    previous?: SavingsGroup
  ) => Promise<void>;
  onDeleteGroup: (group: SavingsGroup, reason: string) => Promise<void>;
  onSaveMember: (
    payload: Omit<Member, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'> & { id?: string },
    previous?: Member
  ) => Promise<void>;
  onPermanentDeleteMember: (member: Member, reason: string) => Promise<void>;
  onOpenMembersForGroup: (groupId: string) => void;
  onOpenWeeklyForGroup: (groupId: string, memberId?: string) => void;
  onOpenMemberAccount: (memberId: string) => void;
}

export const GroupsView: React.FC<Props> = ({
  groups,
  members,
  sessions,
  transactions,
  canManage,
  canManageMembers,
  canRecordWeekly,
  isSuperAdmin,
  onSaveGroup,
  onDeleteGroup,
  onSaveMember,
  onPermanentDeleteMember,
  onOpenMembersForGroup,
  onOpenWeeklyForGroup,
  onOpenMemberAccount,
}) => {
  const [search, setSearch] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [memberSearch, setMemberSearch] = useState('');

  // Group Add/Edit Modal
  const [editing, setEditing] = useState<SavingsGroup | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [groupCode, setGroupCode] = useState('');
  const [name, setName] = useState('');
  const [chairName, setChairName] = useState('');
  const [chairPhone, setChairPhone] = useState('');
  const [nabakyalaName, setNabakyalaName] = useState('');
  const [nabakyalaPhone, setNabakyalaPhone] = useState('');
  const [registrationDate, setRegistrationDate] = useState(getLocalIsoDate());
  const [isActive, setIsActive] = useState(true);

  // Delete Group Modal
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<SavingsGroup | null>(null);
  const [deleteGroupReason, setDeleteGroupReason] = useState('');

  // Inline Member Add/Edit Modal inside Selected Group
  const [showMemberForm, setShowMemberForm] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [memberCode, setMemberCode] = useState('');
  const [memberFullName, setMemberFullName] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [memberRegDate, setMemberRegDate] = useState(getLocalIsoDate());
  const [memberErr, setMemberErr] = useState('');

  // Delete Member Modal
  const [deleteMemberTarget, setDeleteMemberTarget] = useState<Member | null>(null);
  const [deleteMemberReason, setDeleteMemberReason] = useState('');

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) || null,
    [groups, selectedGroupId]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups.filter(
      (g) =>
        !q ||
        g.name.toLowerCase().includes(q) ||
        g.groupCode.toLowerCase().includes(q) ||
        g.chairpersonName.toLowerCase().includes(q) ||
        g.nabakyalaName.toLowerCase().includes(q)
    );
  }, [groups, search]);

  const openNew = () => {
    setEditing(null);
    setGroupCode(`GRP-${String(groups.length + 1).padStart(3, '0')}`);
    setName('');
    setChairName('');
    setChairPhone('');
    setNabakyalaName('');
    setNabakyalaPhone('');
    setRegistrationDate(getLocalIsoDate());
    setIsActive(true);
    setError('');
    setShowForm(true);
  };

  const openEdit = (g: SavingsGroup) => {
    setEditing(g);
    setGroupCode(g.groupCode);
    setName(g.name);
    setChairName(g.chairpersonName);
    setChairPhone(g.chairpersonPhone);
    setNabakyalaName(g.nabakyalaName);
    setNabakyalaPhone(g.nabakyalaPhone);
    setRegistrationDate(g.registrationDate);
    setIsActive(g.isActive);
    setError('');
    setShowForm(true);
  };

  const openAddMemberForGroup = (grpId: string) => {
    setSelectedGroupId(grpId);
    setEditingMember(null);
    setMemberCode(`MEM-${String(members.length + 1).padStart(4, '0')}`);
    setMemberFullName('');
    setMemberPhone('');
    setMemberRegDate(getLocalIsoDate());
    setMemberErr('');
    setShowMemberForm(true);
  };

  const openEditMember = (m: Member) => {
    setEditingMember(m);
    setMemberCode(m.memberCode);
    setMemberFullName(m.fullName);
    setMemberPhone(m.phone);
    setMemberRegDate(m.registrationDate);
    setMemberErr('');
    setShowMemberForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const pChair = normalizeUgandaPhone(chairPhone);
    const pNab = normalizeUgandaPhone(nabakyalaPhone);
    if (!pChair.valid) {
      setError(`Chairperson phone: ${pChair.reason}`);
      return;
    }
    if (!pNab.valid) {
      setError(`Nabakyala phone: ${pNab.reason}`);
      return;
    }
    setSaving(true);
    try {
      await onSaveGroup(
        {
          ...(editing ? { id: editing.id } : {}),
          groupCode,
          name,
          chairpersonName: chairName,
          chairpersonPhone: pChair.normalized,
          nabakyalaName,
          nabakyalaPhone: pNab.normalized,
          registrationDate,
          isActive,
        },
        editing || undefined
      );
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save group');
    } finally {
      setSaving(false);
    }
  };

  const handleMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup) return;
    setMemberErr('');
    const p = normalizeUgandaPhone(memberPhone);
    if (!p.valid) {
      setMemberErr(p.reason || 'Invalid telephone number');
      return;
    }
    setSaving(true);
    try {
      await onSaveMember(
        {
          ...(editingMember ? { id: editingMember.id } : {}),
          memberCode,
          fullName: memberFullName,
          phone: p.normalized,
          currentGroupId: editingMember ? editingMember.currentGroupId : selectedGroup.id,
          registrationDate: memberRegDate,
          status: editingMember ? editingMember.status : 'active',
        },
        editingMember || undefined
      );
      setShowMemberForm(false);
    } catch (err) {
      setMemberErr(err instanceof Error ? err.message : 'Unable to save member');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'Group ID',
      'Group Name',
      'Chairperson',
      'Chairperson Phone',
      'Nabakyala',
      'Nabakyala Phone',
      'Registration Date',
      'Status',
    ];
    const rows = filtered.map((g) => [
      g.groupCode,
      g.name,
      g.chairpersonName,
      g.chairpersonPhone,
      g.nabakyalaName,
      g.nabakyalaPhone,
      g.registrationDate,
      g.isActive ? 'Active' : 'Inactive',
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SACCO_GROUPS_${getLocalIsoDate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Dedicated Group Workspace when a group is selected
  if (selectedGroup) {
    const groupAllMembers = members.filter(
      (m) => m.currentGroupId === selectedGroup.id && m.status !== 'soft_deleted'
    );
    const q = memberSearch.trim().toLowerCase();
    const visibleMembers = groupAllMembers
      .filter(
        (m) =>
          !q ||
          m.fullName.toLowerCase().includes(q) ||
          m.memberCode.toLowerCase().includes(q) ||
          m.phone.toLowerCase().includes(q)
      )
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    const grpSessions = sessions.filter((s) => s.groupId === selectedGroup.id);
    const grpTotalUgx = sumUgx(
      transactions
        .filter((t) => t.groupIdAtTx === selectedGroup.id)
        .map((t) => t.amountUgx)
    );
    const canDeleteEmpty = isSuperAdmin && groupAllMembers.length === 0 && grpSessions.length === 0;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedGroupId(null);
                setMemberSearch('');
              }}
              className="mt-0.5 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 bg-white rounded-xl text-slate-700 hover:bg-slate-50 min-h-[40px]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              All Groups
            </button>
            <div>
              <h1 className="text-2xl font-semibold text-slate-900">{selectedGroup.name}</h1>
              <p className="text-xs text-slate-600 mt-0.5">
                {selectedGroup.groupCode} · Chair: {selectedGroup.chairpersonName} ({selectedGroup.chairpersonPhone}) · Nabakyala: {selectedGroup.nabakyalaName} ({selectedGroup.nabakyalaPhone})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canRecordWeekly && (
              <button
                type="button"
                onClick={() => onOpenWeeklyForGroup(selectedGroup.id)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 min-h-[42px]"
              >
                <ClipboardList className="w-4 h-4" />
                Record Payments
              </button>
            )}
            {canManageMembers && (
              <button
                type="button"
                onClick={() => openAddMemberForGroup(selectedGroup.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-slate-900 text-white rounded-xl hover:bg-slate-800 min-h-[42px]"
              >
                <UserPlus className="w-4 h-4" />
                Add Member
              </button>
            )}
            {canManage && (
              <button
                type="button"
                onClick={() => openEdit(selectedGroup)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium border border-slate-200 bg-white text-slate-700 rounded-xl hover:bg-slate-50 min-h-[42px]"
              >
                <Edit2 className="w-3.5 h-3.5" />
                Edit Group
              </button>
            )}
            {canDeleteEmpty && (
              <button
                type="button"
                onClick={() => {
                  setDeleteGroupTarget(selectedGroup);
                  setDeleteGroupReason('');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium border border-red-200 bg-red-50 text-red-700 rounded-xl hover:bg-red-100 min-h-[42px]"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )}
          </div>
        </div>

        {/* Group Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500">Group Members</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
              {groupAllMembers.length}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500">Total Group Savings</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-emerald-700">
              {formatUgx(grpTotalUgx)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500">Weeks Recorded</div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
              {grpSessions.length}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500">Group Status</div>
            <div
              className={`mt-1 text-lg font-semibold ${
                selectedGroup.isActive ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {selectedGroup.isActive ? 'Active' : 'Inactive'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Search members..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-xl min-h-[42px]"
            />
          </div>
          <button
            type="button"
            onClick={() => onOpenMembersForGroup(selectedGroup.id)}
            className="text-xs font-medium text-emerald-800 hover:underline"
          >
            View in Members &amp; Accounts
          </button>
        </div>

        {/* Mobile Member Cards in Group */}
        <div className="md:hidden space-y-3">
          {visibleMembers.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
              No members in {selectedGroup.name} yet.
            </div>
          ) : (
            visibleMembers.map((m) => {
              const total = sumUgx(
                transactions.filter((t) => t.memberId === m.id).map((t) => t.amountUgx)
              );
              return (
                <div key={m.id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <button
                        type="button"
                        onClick={() => onOpenMemberAccount(m.id)}
                        className="font-semibold text-base text-slate-900 hover:text-emerald-700 text-left"
                      >
                        {m.fullName}
                      </button>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {m.memberCode} · {m.phone}
                      </div>
                    </div>
                    <div className="text-right">
                      <div
                        className={`text-xs font-semibold capitalize ${
                          m.status === 'active' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {m.status}
                      </div>
                      <div className="text-xs tabular-nums font-semibold text-slate-900">
                        {formatUgx(total)}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canRecordWeekly && m.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => onOpenWeeklyForGroup(selectedGroup.id, m.id)}
                        className="flex-1 px-3 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-xl min-h-[40px]"
                      >
                        Record Payment
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenMemberAccount(m.id)}
                      className="px-3 py-2 text-xs font-medium bg-slate-900 text-white rounded-xl min-h-[40px]"
                    >
                      Account
                    </button>
                    {canManageMembers && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditMember(m)}
                          className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-xl text-slate-700 min-h-[40px]"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteMemberTarget(m);
                            setDeleteMemberReason('');
                          }}
                          className="px-3 py-2 text-xs font-medium border border-red-200 rounded-xl text-red-700 bg-red-50 min-h-[40px]"
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Member Table in Group */}
        <div className="hidden md:block bg-white border border-slate-200 rounded-2xl overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Member ID</th>
                <th className="py-3 px-4">Full Name</th>
                <th className="py-3 px-4">Telephone</th>
                <th className="py-3 px-4 text-right">Accumulated Savings</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleMembers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    No members in {selectedGroup.name} yet. Click &quot;Add Member&quot; above to add names to this group.
                  </td>
                </tr>
              ) : (
                visibleMembers.map((m) => {
                  const total = sumUgx(
                    transactions.filter((t) => t.memberId === m.id).map((t) => t.amountUgx)
                  );
                  return (
                    <tr key={m.id} className="hover:bg-emerald-50/30">
                      <td className="py-3 px-4 font-mono text-xs text-slate-600">{m.memberCode}</td>
                      <td className="py-3 px-4 font-medium text-slate-900">
                        <button
                          type="button"
                          onClick={() => onOpenMemberAccount(m.id)}
                          className="hover:text-emerald-700 text-left"
                        >
                          {m.fullName}
                        </button>
                      </td>
                      <td className="py-3 px-4 tabular-nums text-xs text-slate-700">{m.phone}</td>
                      <td className="py-3 px-4 text-right tabular-nums font-medium text-emerald-700">
                        {formatUgx(total)}
                      </td>
                      <td className="py-3 px-4 capitalize text-xs font-medium">
                        <span className={m.status === 'active' ? 'text-emerald-700' : 'text-amber-700'}>
                          {m.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {canRecordWeekly && m.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => onOpenWeeklyForGroup(selectedGroup.id, m.id)}
                              className="px-2.5 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800"
                            >
                              Record Payment
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenMemberAccount(m.id)}
                            className="px-2.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
                          >
                            Account
                          </button>
                          {canManageMembers && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditMember(m)}
                                className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteMemberTarget(m);
                                  setDeleteMemberReason('');
                                }}
                                className="px-2.5 py-1.5 text-xs font-medium border border-red-200 rounded-lg text-red-700 hover:bg-red-50"
                              >
                                Delete
                              </button>
                            </>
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

        {/* Modals rendered below */}
        {renderModals()}
      </div>
    );
  }

  function renderModals() {
    return (
      <>
        {showForm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <form
              onSubmit={handleSubmit}
              className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <h2 className="text-lg font-semibold text-slate-900">
                {editing ? 'Edit Savings Group' : 'Register Savings Group'}
              </h2>
              {error && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
                  {error}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Unique Group ID</span>
                  <input
                    required
                    disabled={Boolean(editing)}
                    value={groupCode}
                    onChange={(e) => setGroupCode(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl disabled:bg-slate-100"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Registration Date</span>
                  <input
                    type="date"
                    required
                    value={registrationDate}
                    onChange={(e) => setRegistrationDate(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                  />
                </label>
              </div>
              <label className="block text-xs font-medium text-slate-700 space-y-1">
                <span>Group Name</span>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Chairperson Full Name</span>
                  <input
                    required
                    value={chairName}
                    onChange={(e) => setChairName(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Chairperson Phone</span>
                  <input
                    required
                    value={chairPhone}
                    onChange={(e) => setChairPhone(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl font-mono"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Nabakyala Full Name</span>
                  <input
                    required
                    value={nabakyalaName}
                    onChange={(e) => setNabakyalaName(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Nabakyala Phone</span>
                  <input
                    required
                    value={nabakyalaPhone}
                    onChange={(e) => setNabakyalaPhone(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl font-mono"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                Group is active
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-4 py-2 text-sm font-medium border border-slate-200 rounded-xl text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Group'}
                </button>
              </div>
            </form>
          </div>
        )}

        {showMemberForm && selectedGroup && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <form
              onSubmit={handleMemberSubmit}
              className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
            >
              <h2 className="text-lg font-semibold text-slate-900">
                {editingMember ? 'Edit Member' : `Add Member to ${selectedGroup.name}`}
              </h2>
              {memberErr && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
                  {memberErr}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Member ID</span>
                  <input
                    required
                    disabled={Boolean(editingMember)}
                    value={memberCode}
                    onChange={(e) => setMemberCode(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl disabled:bg-slate-100"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Registration Date</span>
                  <input
                    type="date"
                    required
                    value={memberRegDate}
                    onChange={(e) => setMemberRegDate(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                  />
                </label>
              </div>
              <label className="block text-xs font-medium text-slate-700 space-y-1">
                <span>Full Name</span>
                <input
                  required
                  value={memberFullName}
                  onChange={(e) => setMemberFullName(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700 space-y-1">
                <span>Telephone Number</span>
                <input
                  required
                  value={memberPhone}
                  onChange={(e) => setMemberPhone(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl font-mono"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowMemberForm(false)}
                  className="px-4 py-2 text-sm border border-slate-200 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-xl hover:bg-emerald-800"
                >
                  {saving ? 'Saving...' : 'Save Member'}
                </button>
              </div>
            </form>
          </div>
        )}

        {deleteMemberTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-semibold text-red-700">
                Delete Member — {deleteMemberTarget.fullName}
              </h2>
              <p className="text-xs text-slate-600">
                Choose Soft Delete to preserve savings history, or Permanent Delete (Super Admin) to remove the member record.
              </p>
              <label className="block text-xs font-medium text-slate-700 space-y-1">
                <span>Reason</span>
                <input
                  value={deleteMemberReason}
                  onChange={(e) => setDeleteMemberReason(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                />
              </label>
              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteMemberTarget(null)}
                  className="px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onSaveMember(
                      {
                        id: deleteMemberTarget.id,
                        memberCode: deleteMemberTarget.memberCode,
                        fullName: deleteMemberTarget.fullName,
                        phone: deleteMemberTarget.phone,
                        currentGroupId: deleteMemberTarget.currentGroupId,
                        registrationDate: deleteMemberTarget.registrationDate,
                        status: 'soft_deleted',
                        deletedAt: new Date().toISOString(),
                      },
                      deleteMemberTarget
                    );
                    setDeleteMemberTarget(null);
                  }}
                  className="px-3.5 py-2 text-sm font-medium bg-amber-600 text-white rounded-xl hover:bg-amber-700"
                >
                  Soft Delete
                </button>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onPermanentDeleteMember(
                        deleteMemberTarget,
                        deleteMemberReason.trim() || 'Removed by Super Admin'
                      );
                      setDeleteMemberTarget(null);
                    }}
                    className="px-3.5 py-2 text-sm font-medium bg-red-600 text-white rounded-xl hover:bg-red-700"
                  >
                    Permanent Delete
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {deleteGroupTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await onDeleteGroup(
                  deleteGroupTarget,
                  deleteGroupReason.trim() || 'Empty group removed by Super Admin'
                );
                setDeleteGroupTarget(null);
                setSelectedGroupId(null);
              }}
              className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
            >
              <h2 className="text-lg font-semibold text-red-700">
                Delete Group — {deleteGroupTarget.name}
              </h2>
              <p className="text-xs text-slate-600">
                This group has no members or recorded weeks. Deletion is permanently audited.
              </p>
              <label className="block text-xs font-medium text-slate-700 space-y-1">
                <span>Reason</span>
                <input
                  required
                  value={deleteGroupReason}
                  onChange={(e) => setDeleteGroupReason(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
                />
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteGroupTarget(null)}
                  className="px-4 py-2 text-sm border border-slate-200 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium bg-red-600 text-white rounded-xl"
                >
                  Confirm Delete
                </button>
              </div>
            </form>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Group Management</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Select any group to view all member names, add members, edit group details, or record weekly payments.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium border border-slate-200 bg-white text-slate-700 rounded-xl hover:bg-slate-50 min-h-[42px]"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          {canManage && (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 min-h-[42px]"
            >
              <Plus className="w-4 h-4" />
              Register Group
            </button>
          )}
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search groups..."
          className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-700 min-h-[42px]"
        />
      </div>

      {/* Mobile Group Cards */}
      <div className="md:hidden space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
            No savings groups found.
          </div>
        ) : (
          filtered.map((g) => {
            const memCount = members.filter(
              (m) => m.currentGroupId === g.id && m.status === 'active'
            ).length;
            const grpSessions = sessions.filter((s) => s.groupId === g.id);
            const totalUgx = grpSessions.reduce((sum, s) => sum + s.totalCollectedUgx, 0);
            const canDeleteEmpty = isSuperAdmin && memCount === 0 && grpSessions.length === 0;
            return (
              <div key={g.id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                <button
                  type="button"
                  onClick={() => setSelectedGroupId(g.id)}
                  className="w-full flex items-start justify-between gap-2 text-left"
                >
                  <div>
                    <div className="font-semibold text-base text-slate-900 flex items-center gap-1">
                      {g.name}
                      <ChevronRight className="w-4 h-4 text-emerald-700" />
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {g.groupCode} · Reg {g.registrationDate}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      g.isActive ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {g.isActive ? 'Active' : 'Inactive'}
                  </span>
                </button>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                  <div>
                    <div className="text-[11px] text-slate-400">Chairperson</div>
                    <div className="font-medium text-slate-800">{g.chairpersonName}</div>
                    <div className="tabular-nums">{g.chairpersonPhone}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Nabakyala</div>
                    <div className="font-medium text-slate-800">{g.nabakyalaName}</div>
                    <div className="tabular-nums">{g.nabakyalaPhone}</div>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                  <span className="text-slate-600">
                    <strong className="tabular-nums text-slate-900">{memCount}</strong> members
                  </span>
                  <span className="tabular-nums font-semibold text-emerald-700">
                    {formatUgx(totalUgx)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedGroupId(g.id)}
                    className="flex-1 px-3 py-2.5 text-xs font-semibold bg-slate-900 text-white rounded-xl min-h-[42px]"
                  >
                    Open Group ({memCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenWeeklyForGroup(g.id)}
                    className="flex-1 px-3 py-2.5 text-xs font-semibold bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 min-h-[42px]"
                  >
                    Record Payments
                  </button>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => openEdit(g)}
                      className="px-3 py-2.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50 min-h-[42px]"
                    >
                      Edit
                    </button>
                  )}
                  {canDeleteEmpty && (
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteGroupTarget(g);
                        setDeleteGroupReason('');
                      }}
                      className="px-3 py-2.5 text-xs font-medium text-red-700 border border-red-200 bg-red-50 rounded-xl min-h-[42px]"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Group Table */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-2xl overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <th className="py-3 px-4">Group ID</th>
              <th className="py-3 px-4">Group Name</th>
              <th className="py-3 px-4">Chairperson</th>
              <th className="py-3 px-4">Nabakyala</th>
              <th className="py-3 px-4 text-right">Members</th>
              <th className="py-3 px-4 text-right">Recorded Total</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-500">
                  No savings groups found.
                </td>
              </tr>
            ) : (
              filtered.map((g) => {
                const memCount = members.filter(
                  (m) => m.currentGroupId === g.id && m.status === 'active'
                ).length;
                const grpSessions = sessions.filter((s) => s.groupId === g.id);
                const totalUgx = grpSessions.reduce((sum, s) => sum + s.totalCollectedUgx, 0);
                const canDeleteEmpty = isSuperAdmin && memCount === 0 && grpSessions.length === 0;
                return (
                  <tr key={g.id} className="hover:bg-emerald-50/30">
                    <td className="py-3 px-4 font-mono text-xs text-slate-700">{g.groupCode}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => setSelectedGroupId(g.id)}
                        className="font-semibold text-slate-900 hover:text-emerald-700 text-left flex items-center gap-1"
                      >
                        {g.name}
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                      </button>
                      <div className="text-xs text-slate-500">Reg: {g.registrationDate}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-900">{g.chairpersonName}</div>
                      <div className="text-xs tabular-nums text-slate-500">{g.chairpersonPhone}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-900">{g.nabakyalaName}</div>
                      <div className="text-xs tabular-nums text-slate-500">{g.nabakyalaPhone}</div>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">{memCount}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium">
                      {formatUgx(totalUgx)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`text-xs font-medium ${
                          g.isActive ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {g.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedGroupId(g.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50"
                        >
                          <Users className="w-3.5 h-3.5" />
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenWeeklyForGroup(g.id)}
                          className="px-2.5 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap"
                        >
                          Record Payments
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEdit(g)}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onSaveGroup(
                                  {
                                    id: g.id,
                                    groupCode: g.groupCode,
                                    name: g.name,
                                    chairpersonName: g.chairpersonName,
                                    chairpersonPhone: g.chairpersonPhone,
                                    nabakyalaName: g.nabakyalaName,
                                    nabakyalaPhone: g.nabakyalaPhone,
                                    registrationDate: g.registrationDate,
                                    isActive: !g.isActive,
                                  },
                                  g
                                )
                              }
                              className="px-2.5 py-1.5 text-xs font-medium text-amber-700 border border-amber-200 rounded-lg hover:bg-amber-50"
                            >
                              {g.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                          </>
                        )}
                        {canDeleteEmpty && (
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteGroupTarget(g);
                              setDeleteGroupReason('');
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50"
                          >
                            Delete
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

      {renderModals()}
    </div>
  );
};
