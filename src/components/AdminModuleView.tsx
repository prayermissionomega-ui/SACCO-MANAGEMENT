import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  DatabaseBackup,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type {
  AuditLog,
  BackupRecord,
  Member,
  OfflineQueuedSession,
  PermissionCode,
  RoleCode,
  RolePermissionMatrix,
  SavingsCategory,
  SavingsGroup,
  SavingsTransaction,
  SyncConflict,
  SystemSettings,
  UserProfile,
  WeeklySession,
} from '../types/sacco.ts';
import { authFetch } from '../lib/firebase.ts';
import { ALL_PERMISSIONS } from '../utils/rbac.ts';
import { prepareSingleSegmentSms } from '../utils/smsSegment.ts';
import { formatUgx, getCurrentDateDetails, getLocalIsoDate } from '../utils/ugx.ts';

interface Props {
  activeSubTab: 'users' | 'audit' | 'settings' | 'backups' | 'sync';
  currentUser: UserProfile;
  settings: SystemSettings;
  roleMatrices: RolePermissionMatrix[];
  users: UserProfile[];
  auditLogs: AuditLog[];
  backups: BackupRecord[];
  conflicts: SyncConflict[];
  queuedSessions: OfflineQueuedSession[];
  groups: SavingsGroup[];
  members: Member[];
  categories: SavingsCategory[];
  sessions: WeeklySession[];
  transactions: SavingsTransaction[];
  isOnline: boolean;
  syncingNow: boolean;
  canManageUsers: boolean;
  canViewAudit: boolean;
  canManageSettings: boolean;
  canManageBackups: boolean;
  canResolveConflicts: boolean;
  onUpdateUser: (target: UserProfile, previous?: UserProfile) => Promise<void>;
  onSaveRoleMatrix: (matrix: RolePermissionMatrix) => Promise<void>;
  onSaveSettings: (settings: SystemSettings) => Promise<void>;
  onCreateBackup: (label: string) => Promise<void>;
  onRestoreBackupJson: (parsed: Record<string, unknown>) => Promise<void>;
  onTriggerSync: () => Promise<void>;
  onResolveConflict: (
    conflict: SyncConflict,
    decision: 'resolved_keep_server' | 'resolved_apply_offline' | 'resolved_merged',
    notes: string
  ) => Promise<void>;
}

export const AdminModuleView: React.FC<Props> = ({
  activeSubTab,
  settings,
  roleMatrices,
  users,
  auditLogs,
  backups,
  conflicts,
  queuedSessions,
  groups,
  members,
  categories,
  isOnline,
  syncingNow,
  canManageUsers,
  canViewAudit,
  canManageSettings,
  canManageBackups,
  canResolveConflicts,
  onUpdateUser,
  onSaveRoleMatrix,
  onSaveSettings,
  onCreateBackup,
  onRestoreBackupJson,
  onTriggerSync,
  onResolveConflict,
}) => {
  const todayDetails = getCurrentDateDetails();

  // Settings form state — kept in sync whenever Firestore settings update
  const [formSettings, setFormSettings] = useState<SystemSettings>(settings);
  const [thresholdsInput, setThresholdsInput] = useState(
    (settings.lowCreditThresholds || [100, 50, 10]).join(', ')
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [gatewayTestMsg, setGatewayTestMsg] = useState('');
  const [gatewayTestOk, setGatewayTestOk] = useState<boolean | null>(null);
  const [testingGateway, setTestingGateway] = useState(false);
  const [banner, setBanner] = useState('');

  useEffect(() => {
    setFormSettings(settings);
    setThresholdsInput((settings.lowCreditThresholds || [100, 50, 10]).join(', '));
  }, [settings]);

  // Audit filters
  const [auditSearch, setAuditSearch] = useState('');

  // Backup state
  const [backupLabel, setBackupLabel] = useState(
    `SACCO_Backup_${getLocalIsoDate()}`
  );
  const [restoreError, setRestoreError] = useState('');

  // Conflict resolution notes
  const [conflictNotes, setConflictNotes] = useState<Record<string, string>>({});

  const smsCategoryChoices = useMemo(() => {
    const names = new Set<string>(['Saving']);
    for (const c of categories) {
      if (c.name.trim()) names.add(c.name.trim());
    }
    return Array.from(names);
  }, [categories]);

  const smsPreviews = useMemo(() => {
    const targetCat = formSettings.smsContentOptions.smsCategoryName || 'Saving';
    const sampleGrp = groups[0]?.name || 'Twekembe Central';
    const sampleNames =
      members.length >= 2
        ? [members[0].fullName, members[1].fullName]
        : members.length === 1
        ? [members[0].fullName, 'Prossy Namazzi']
        : ['Josephat Ssemogerere', 'Prossy Namazzi'];
    return sampleNames.map((name, idx) =>
      prepareSingleSegmentSms({
        saccoName: formSettings.saccoName || 'Uganda SACCO',
        memberName: name,
        groupName: sampleGrp,
        weekNumber: todayDetails.weekNumber,
        year: todayDetails.year,
        recordingDate: todayDetails.isoDate,
        weekTotalUgx: idx === 0 ? 20000 : 15000,
        primaryCategoryName: targetCat,
        primaryCategoryUgx: idx === 0 ? 20000 : 15000,
        accumulatedBalanceUgx: idx === 0 ? 180000 : 95000,
        options: formSettings.smsContentOptions,
      })
    );
  }, [formSettings, groups, members, todayDetails]);

  const filteredAudits = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter(
      (a) =>
        !q ||
        a.action.toLowerCase().includes(q) ||
        a.actorName.toLowerCase().includes(q) ||
        a.entityType.toLowerCase().includes(q) ||
        (a.reason || '').toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  if (activeSubTab === 'users') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">User & Role Management</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Manage authenticated staff accounts, active status, and configurable SACCO role permissions.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">Staff Member</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.uid}>
                  <td className="py-3 px-4 font-medium text-slate-900">{u.fullName}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{u.email}</td>
                  <td className="py-3 px-4">
                    {canManageUsers ? (
                      <select
                        value={u.role}
                        onChange={(e) =>
                          onUpdateUser({ ...u, role: e.target.value as RoleCode }, u)
                        }
                        className="px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-white"
                      >
                        <option value="super_admin">Super Administrator</option>
                        <option value="admin">Administrator</option>
                        <option value="chairperson">Group Chairperson</option>
                        <option value="recorder">Group Recorder</option>
                        <option value="auditor">Auditor</option>
                        <option value="viewer">Report Viewer</option>
                      </select>
                    ) : (
                      <span className="text-xs capitalize">{u.role.replace('_', ' ')}</span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`text-xs font-medium ${
                        u.isActive ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {u.isActive ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    {canManageUsers && (
                      <button
                        type="button"
                        onClick={() => onUpdateUser({ ...u, isActive: !u.isActive }, u)}
                        className="px-2.5 py-1 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50"
                      >
                        {u.isActive ? 'Disable' : 'Enable'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            <h2 className="text-base font-semibold text-slate-900">Role Permission Matrix</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-2.5 px-3">Permission</th>
                  {roleMatrices.map((rm) => (
                    <th key={rm.roleCode} className="py-2.5 px-3 text-center">
                      {rm.roleName}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ALL_PERMISSIONS.map((perm) => (
                  <tr key={perm.code}>
                    <td className="py-2.5 px-3 font-medium text-slate-800">{perm.label}</td>
                    {roleMatrices.map((rm) => {
                      const checked = rm.permissions.includes(perm.code);
                      return (
                        <td key={rm.roleCode} className="py-2.5 px-3 text-center">
                          <input
                            type="checkbox"
                            disabled={!canManageUsers}
                            checked={checked}
                            onChange={() => {
                              const nextPerms: PermissionCode[] = checked
                                ? rm.permissions.filter((p) => p !== perm.code)
                                : [...rm.permissions, perm.code];
                              onSaveRoleMatrix({ ...rm, permissions: nextPerms });
                            }}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (activeSubTab === 'audit') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Immutable Audit Trail</h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Every financial recording, finalization, reopening, transfer, SMS approval, and setting change is logged permanently.
            </p>
          </div>
          <input
            type="text"
            value={auditSearch}
            onChange={(e) => setAuditSearch(e.target.value)}
            placeholder="Search audit log..."
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg w-72"
          />
        </div>

        {!canViewAudit ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
            Audit Trail access is restricted to Super Administrator, Administrator, and Auditor roles.
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">User & Role</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Entity</th>
                  <th className="py-3 px-4">Reason / Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAudits.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      No audit logs found.
                    </td>
                  </tr>
                ) : (
                  filteredAudits.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 px-4 tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        {log.createdAt.slice(0, 19).replace('T', ' ')}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{log.actorName}</div>
                        <div className="text-xs text-slate-500">{log.actorRole}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-800">{log.action}</td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-600">
                        {log.entityType} · {log.entityId}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">
                        {log.reason || 'Recorded'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  if (activeSubTab === 'settings') {
    const activeSmsCategory = formSettings.smsContentOptions.smsCategoryName || 'Saving';
    const weeklyRules = formSettings.weeklyRules || {
      allowPartial: true,
      allowZero: true,
      requireDigitalSignOff: true,
    };
    const offlineSyncSettings = formSettings.offlineSyncSettings || {
      autoSyncOnReconnect: true,
      conflictStrategy: 'manual_review' as const,
    };
    const backupSettings = formSettings.backupSettings || {
      reminderDays: 7,
    };

    const handleTestSmsGateway = async () => {
      setTestingGateway(true);
      setGatewayTestMsg('');
      setGatewayTestOk(null);
      try {
        const resp = await authFetch(
          `/api/sms/balance?gateway=${encodeURIComponent(formSettings.smsGateway)}`
        );
        const data = (await resp.json()) as {
          configured?: boolean;
          connected?: boolean;
          message?: string;
          error?: string;
        };
        if (!resp.ok) {
          setGatewayTestOk(false);
          setGatewayTestMsg(data.error || `Check failed (HTTP ${resp.status})`);
        } else {
          setGatewayTestOk(data.connected ?? Boolean(data.configured));
          setGatewayTestMsg(data.message || 'Gateway checked.');
        }
      } catch (err) {
        setGatewayTestOk(false);
        setGatewayTestMsg(err instanceof Error ? err.message : 'Unable to reach SMS proxy');
      } finally {
        setTestingGateway(false);
      }
    };

    return (
      <div className="space-y-6 max-w-4xl">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">System Settings</h1>
            <p className="text-sm text-slate-600 mt-0.5">
              All SACCO, SMS gateway, Saving-only SMS filters, weekly recording rules, offline sync, and backup reminders are active below.
            </p>
          </div>
          <div className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
            Auto-detected: {todayDetails.displayLabel}
          </div>
        </div>

        {!canManageSettings && (
          <div className="p-3.5 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl">
            Read-only view: sign in as Administrator or Super Administrator to modify and save system settings.
          </div>
        )}

        {banner && (
          <div className="p-3.5 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl">
            {banner}
          </div>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!canManageSettings) return;
            setSavingSettings(true);
            setBanner('');
            try {
              const parsedThresholds = thresholdsInput
                .split(',')
                .map((s) => Number.parseInt(s.trim(), 10))
                .filter((n) => Number.isFinite(n) && n >= 0);
              await onSaveSettings({
                ...formSettings,
                lowCreditThresholds: parsedThresholds.length > 0 ? parsedThresholds : [100, 50, 10],
                smsContentOptions: {
                  ...formSettings.smsContentOptions,
                  smsCategoryName: formSettings.smsContentOptions.smsCategoryName || 'Saving',
                  messageGreeting: formSettings.smsContentOptions.messageGreeting || 'Dear',
                  templateVersion: (formSettings.smsContentOptions.templateVersion || 1) + 1,
                },
                weeklyRules,
                offlineSyncSettings,
                backupSettings,
              });
              setBanner('All system & SMS settings saved and activated across the app.');
            } finally {
              setSavingSettings(false);
            }
          }}
          className="space-y-6"
        >
          {/* Organization & Calendar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Organization &amp; Financial Year</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>SACCO Organization Name</span>
                <input
                  required
                  disabled={!canManageSettings}
                  value={formSettings.saccoName}
                  onChange={(e) => setFormSettings({ ...formSettings, saccoName: e.target.value })}
                  className="w-full px-3 py-2.5 min-h-[44px] text-sm border border-slate-200 rounded-xl bg-white disabled:bg-slate-100"
                />
              </label>
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>Active Financial Year (Jan–Dec)</span>
                <div className="flex gap-2">
                  <input
                    type="number"
                    disabled={!canManageSettings}
                    value={formSettings.activeYear}
                    onChange={(e) =>
                      setFormSettings({ ...formSettings, activeYear: Number(e.target.value) })
                    }
                    className="flex-1 px-3 py-2.5 min-h-[44px] text-sm border border-slate-200 rounded-xl font-mono disabled:bg-slate-100"
                  />
                  {canManageSettings && (
                    <button
                      type="button"
                      onClick={() =>
                        setFormSettings({ ...formSettings, activeYear: todayDetails.year })
                      }
                      className="px-3 py-2 min-h-[44px] text-xs font-medium border border-slate-200 rounded-xl hover:bg-slate-50 whitespace-nowrap"
                    >
                      Use {todayDetails.year}
                    </button>
                  )}
                </div>
              </label>
            </div>
          </div>

          {/* Active SMS Gateway Configuration */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">SMS Gateway Configuration (BulkSMS Uganda)</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Active gateway mode, optional Sender ID, low-credit thresholds, and live connection check.
                </p>
              </div>
              <button
                type="button"
                disabled={!isOnline || testingGateway}
                onClick={handleTestSmsGateway}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium border border-emerald-200 bg-emerald-50 text-emerald-900 rounded-xl hover:bg-emerald-100 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testingGateway ? 'animate-spin' : ''}`} />
                {testingGateway ? 'Checking...' : 'Check Gateway Status'}
              </button>
            </div>

            {gatewayTestMsg && (
              <div
                className={`p-3 text-xs border rounded-xl ${
                  gatewayTestOk === true
                    ? 'text-emerald-900 bg-emerald-50 border-emerald-200'
                    : gatewayTestOk === false
                    ? 'text-red-800 bg-red-50 border-red-200'
                    : 'text-slate-800 bg-slate-50 border-slate-200'
                }`}
              >
                {gatewayTestMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>SMS Gateway Mode</span>
                <select
                  disabled={!canManageSettings}
                  value={formSettings.smsGateway === 'manual' ? 'manual' : 'bulksms_uganda'}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      smsGateway: e.target.value as SystemSettings['smsGateway'],
                    })
                  }
                  className="w-full px-3 py-2.5 min-h-[44px] text-sm border border-slate-200 rounded-xl bg-white disabled:bg-slate-100"
                >
                  <option value="bulksms_uganda">BulkSMS Uganda (Live API)</option>
                  <option value="manual">Manual / Offline Mode</option>
                </select>
              </label>
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>Approved Sender ID (Optional)</span>
                <input
                  disabled={!canManageSettings}
                  value={formSettings.smsSenderId || ''}
                  onChange={(e) => setFormSettings({ ...formSettings, smsSenderId: e.target.value })}
                  className="w-full px-3 py-2.5 min-h-[44px] text-sm border border-slate-200 rounded-xl font-mono disabled:bg-slate-100"
                />
              </label>
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>Low-Credit Thresholds</span>
                <input
                  disabled={!canManageSettings}
                  value={thresholdsInput}
                  onChange={(e) => setThresholdsInput(e.target.value)}
                  className="w-full px-3 py-2.5 min-h-[44px] text-sm border border-slate-200 rounded-xl font-mono disabled:bg-slate-100"
                />
              </label>
            </div>
          </div>

          {/* SMS Content & Category Rules + Live Personalized Preview */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                SMS Message Rules &amp; Personalized Content (1-Segment Enforced)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Messages vary by each registered member&apos;s name and include only the selected savings category&apos;s weekly amount paid and total balance. MUNOMUKABI and other categories stay recorded without being sent in SMS.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>Savings Category Reflected in SMS</span>
                <select
                  disabled={!canManageSettings}
                  value={activeSmsCategory}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      smsContentOptions: {
                        ...formSettings.smsContentOptions,
                        smsCategoryName: e.target.value,
                      },
                    })
                  }
                  className="w-full px-3 py-2.5 min-h-[44px] text-sm border border-slate-200 rounded-xl bg-white disabled:bg-slate-100"
                >
                  {smsCategoryChoices.map((catName) => (
                    <option key={catName} value={catName}>
                      {catName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>Personalized Greeting Prefix</span>
                <input
                  disabled={!canManageSettings}
                  value={formSettings.smsContentOptions.messageGreeting || 'Dear'}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      smsContentOptions: {
                        ...formSettings.smsContentOptions,
                        messageGreeting: e.target.value,
                      },
                    })
                  }
                  maxLength={16}
                  className="w-full px-3 py-2.5 min-h-[44px] text-sm border border-slate-200 rounded-xl disabled:bg-slate-100"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-slate-700">
              {[
                { key: 'includeMemberName', label: 'Include Registered Member Name' },
                { key: 'includeAmount', label: 'Include Weekly Amount Paid' },
                { key: 'includeAccumulatedBalance', label: 'Include Total Accumulated Saving' },
                { key: 'includeWeekNumber', label: 'Include Saving Week Number' },
                { key: 'includeDate', label: 'Include Recording Date' },
                { key: 'includeGroupName', label: 'Include Group Name' },
                { key: 'includeCategory', label: `Include Category Label (${activeSmsCategory})` },
                { key: 'includeExtraCategories', label: 'Include Other Categories (Keep OFF to exclude MUNOMUKABI)' },
              ].map((opt) => (
                <label
                  key={opt.key}
                  className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-100 bg-slate-50/60 min-h-[44px] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    disabled={!canManageSettings}
                    checked={Boolean(
                      formSettings.smsContentOptions[
                        opt.key as keyof typeof formSettings.smsContentOptions
                      ]
                    )}
                    onChange={(e) =>
                      setFormSettings({
                        ...formSettings,
                        smsContentOptions: {
                          ...formSettings.smsContentOptions,
                          [opt.key]: e.target.checked,
                        },
                      })
                    }
                    className="w-4 h-4 accent-emerald-700"
                  />
                  <span className="text-xs sm:text-sm leading-tight">{opt.label}</span>
                </label>
              ))}
            </div>

            {/* Live Personalized Preview */}
            <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900">
                <MessageSquare className="w-4 h-4" />
                <span>Live SMS Preview (Varies per Registered Member)</span>
              </div>
              {smsPreviews.map((p, idx) => (
                <div key={idx} className="bg-white border border-emerald-100 rounded-lg p-3 space-y-1">
                  <div className="text-xs text-slate-900 break-words leading-relaxed">{p.finalMessage}</div>
                  <div className="text-[11px] tabular-nums text-slate-500">
                    {p.analysis.charCount}/{p.analysis.limit} {p.analysis.encoding} chars · {p.analysis.segmentCount} segment
                    {p.omittedFields.length > 0 ? ` · Auto-shortened: ${p.omittedFields.join(', ')}` : ''}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Weekly Recording, Offline Sync & Backup Rules */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h2 className="text-base font-semibold text-slate-900">Weekly Recording Rules</h2>
              <label className="flex items-center gap-3 text-sm text-slate-700 min-h-[40px] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManageSettings}
                  checked={weeklyRules.allowPartial}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      weeklyRules: { ...weeklyRules, allowPartial: e.target.checked },
                    })
                  }
                  className="w-4 h-4 accent-emerald-700"
                />
                Allow partial weekly payments
              </label>
              <label className="flex items-center gap-3 text-sm text-slate-700 min-h-[40px] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManageSettings}
                  checked={weeklyRules.allowZero}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      weeklyRules: { ...weeklyRules, allowZero: e.target.checked },
                    })
                  }
                  className="w-4 h-4 accent-emerald-700"
                />
                Allow UGX 0 (missed week) entries
              </label>
              <label className="flex items-center gap-3 text-sm text-slate-700 min-h-[40px] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManageSettings}
                  checked={weeklyRules.requireDigitalSignOff}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      weeklyRules: { ...weeklyRules, requireDigitalSignOff: e.target.checked },
                    })
                  }
                  className="w-4 h-4 accent-emerald-700"
                />
                Require Chairperson &amp; Nabakyala digital sign-off to finalize
              </label>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Offline Sync &amp; Backup Reminders</h2>
              <label className="flex items-center gap-3 text-sm text-slate-700 min-h-[40px] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManageSettings}
                  checked={offlineSyncSettings.autoSyncOnReconnect}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      offlineSyncSettings: {
                        ...offlineSyncSettings,
                        autoSyncOnReconnect: e.target.checked,
                      },
                    })
                  }
                  className="w-4 h-4 accent-emerald-700"
                />
                Auto-sync queued offline recordings on reconnect
              </label>
              <div className="text-xs text-slate-500">
                Conflict policy: <strong>Flag for manual review</strong> before merging
              </div>
              <label className="block text-xs font-medium text-slate-700 space-y-1">
                <span>Backup Reminder Interval (Days)</span>
                <input
                  type="number"
                  min={1}
                  max={90}
                  disabled={!canManageSettings}
                  value={backupSettings.reminderDays}
                  onChange={(e) =>
                    setFormSettings({
                      ...formSettings,
                      backupSettings: {
                        ...backupSettings,
                        reminderDays: Math.max(1, Number(e.target.value) || 7),
                      },
                    })
                  }
                  className="w-full px-3 py-2 min-h-[42px] text-sm tabular-nums border border-slate-200 rounded-xl disabled:bg-slate-100"
                />
              </label>
            </div>
          </div>

          {canManageSettings && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="w-full sm:w-auto px-6 py-3 min-h-[46px] text-sm font-medium bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 transition-colors"
              >
                {savingSettings ? 'Saving Settings...' : 'Save & Activate All Settings'}
              </button>
            </div>
          )}
        </form>
      </div>
    );
  }

  if (activeSubTab === 'backups') {
    const reminderDays = settings.backupSettings?.reminderDays || 7;
    const latestBackupAt = backups[0]?.createdAt;
    const daysSinceBackup = latestBackupAt
      ? Math.floor((Date.now() - new Date(latestBackupAt).getTime()) / 86400000)
      : null;
    const backupOverdue = daysSinceBackup === null || daysSinceBackup >= reminderDays;
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Backup & Restore</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Download complete SACCO financial backups as portable JSON archives and restore verified records.
          </p>
        </div>

        {backupOverdue && (
          <div className="p-3.5 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              {daysSinceBackup === null
                ? `Backup reminder (every ${reminderDays} days): No backup snapshot has been downloaded yet.`
                : `Backup reminder: Last snapshot was ${daysSinceBackup} days ago (interval: ${reminderDays} days).`}
            </span>
          </div>
        )}
        {banner && (
          <div className="p-3.5 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl">
            {banner}
          </div>
        )}
        {restoreError && (
          <div className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl">
            {restoreError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <DatabaseBackup className="w-4 h-4 text-emerald-700" />
              <h2 className="text-base font-semibold text-slate-900">Create Full SACCO Backup</h2>
            </div>
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Backup Snapshot Label</span>
              <input
                value={backupLabel}
                onChange={(e) => setBackupLabel(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </label>
            <button
              type="button"
              disabled={!canManageBackups}
              onClick={async () => {
                await onCreateBackup(backupLabel);
                setBanner('Backup snapshot downloaded and logged to audit trail.');
              }}
              className="px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50"
            >
              Download JSON Backup Snapshot
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Upload className="w-4 h-4 text-slate-700" />
              <h2 className="text-base font-semibold text-slate-900">Restore from Backup Archive</h2>
            </div>
            <p className="text-xs text-slate-600">
              Select a previously exported SACCO Ledger Pro JSON backup file. Restoring merges missing records safely and logs an audit entry.
            </p>
            <input
              type="file"
              accept="application/json,.json"
              disabled={!canManageBackups}
              onChange={async (e) => {
                setRestoreError('');
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const text = await file.text();
                  const parsed = JSON.parse(text) as Record<string, unknown>;
                  if (!parsed.groups || !parsed.members) {
                    throw new Error('Invalid SACCO backup file structure');
                  }
                  await onRestoreBackupJson(parsed);
                  setBanner(`Restored backup archive: ${file.name}`);
                } catch (err) {
                  setRestoreError(err instanceof Error ? err.message : 'Restore failed');
                }
              }}
              className="text-sm text-slate-700"
            />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-3">Backup History</h2>
          <div className="divide-y divide-slate-100 text-sm">
            {backups.length === 0 ? (
              <p className="text-slate-500 py-4">No backups recorded yet.</p>
            ) : (
              backups.map((b) => (
                <div key={b.id} className="py-2.5 flex flex-wrap justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900">{b.label}</div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {b.recordCount} total records · By {b.createdByName}
                    </div>
                  </div>
                  <div className="text-xs tabular-nums text-slate-500">
                    {b.createdAt.slice(0, 19).replace('T', ' ')}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  // Default SubTab: Offline Data Management & Synchronization
  const pendingConflicts = conflicts.filter((c) => c.status === 'pending_review');
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Offline Data & Synchronization
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Local IndexedDB cache status, queued offline recordings, and manual conflict review.
          </p>
        </div>

        <button
          type="button"
          disabled={!isOnline || syncingNow || queuedSessions.length === 0}
          onClick={onTriggerSync}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${syncingNow ? 'animate-spin' : ''}`} />
          {syncingNow ? 'Synchronizing...' : `Sync Queued Changes (${queuedSessions.length})`}
        </button>
      </div>

      {/* Queued Offline Sessions */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Queued Offline Weekly Recordings ({queuedSessions.length})
        </h2>
        {queuedSessions.length === 0 ? (
          <p className="text-sm text-slate-500 py-3">
            All local changes are fully synchronized with the cloud database.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 text-sm">
            {queuedSessions.map((q) => (
              <div key={q.localId} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-slate-900">
                    {q.session.groupNameSnapshot} · Week {q.session.weekNumber}, {q.session.year}
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    {q.transactions.length} entries · {formatUgx(q.session.totalCollectedUgx)} · Queued{' '}
                    {q.queuedAt.slice(0, 19).replace('T', ' ')}
                  </div>
                  {q.errorMessage && (
                    <div className="text-xs text-red-600 mt-0.5">{q.errorMessage}</div>
                  )}
                </div>
                <span className="text-xs capitalize text-amber-700 font-semibold">
                  {q.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Conflict Review Workspace */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600" />
          <h2 className="text-base font-semibold text-slate-900">
            Conflicting Offline Edits Flagged for Manual Review ({pendingConflicts.length})
          </h2>
        </div>

        {pendingConflicts.length === 0 ? (
          <p className="text-sm text-slate-500">No unresolved synchronization conflicts.</p>
        ) : (
          <div className="space-y-4">
            {pendingConflicts.map((c) => {
              const serverTotal = Number(c.serverSnapshot.totalCollectedUgx || 0);
              const offlineSession = c.offlinePayload.session as WeeklySession | undefined;
              const offlineTotal = Number(offlineSession?.totalCollectedUgx || 0);

              return (
                <div key={c.id} className="border border-amber-200 bg-amber-50/40 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap justify-between gap-2 text-sm">
                    <div className="font-semibold text-slate-900">
                      {c.groupName} — Week {c.weekNumber}, {c.year}
                    </div>
                    <div className="text-xs text-slate-600">
                      Submitted offline by {c.submittedByName} · {c.createdAt.slice(0, 16)}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="bg-white border border-slate-200 rounded-lg p-3">
                      <div className="font-semibold text-slate-700">Server Version (v{c.serverVersion})</div>
                      <div className="mt-1 tabular-nums text-sm font-medium">{formatUgx(serverTotal)}</div>
                      <div className="text-slate-500 mt-1">
                        Status: {String(c.serverSnapshot.status || 'unknown')}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-lg p-3">
                      <div className="font-semibold text-slate-700">Incoming Offline Edit</div>
                      <div className="mt-1 tabular-nums text-sm font-medium">{formatUgx(offlineTotal)}</div>
                      <div className="text-slate-500 mt-1">
                        Status: {offlineSession?.status || 'draft'}
                      </div>
                    </div>
                  </div>
                  {canResolveConflicts && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        value={conflictNotes[c.id] || ''}
                        onChange={(e) =>
                          setConflictNotes((prev) => ({ ...prev, [c.id]: e.target.value }))
                        }
                        aria-label="Conflict review note"
                        className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onResolveConflict(
                            c,
                            'resolved_keep_server',
                            conflictNotes[c.id] || 'Kept existing server record'
                          )
                        }
                        className="px-3 py-1.5 text-xs font-medium border border-slate-200 bg-white rounded-lg hover:bg-slate-50"
                      >
                        Keep Server Record
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onResolveConflict(
                            c,
                            'resolved_apply_offline',
                            conflictNotes[c.id] || 'Applied offline operator record'
                          )
                        }
                        className="px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800"
                      >
                        Apply Offline Record
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
