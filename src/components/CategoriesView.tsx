import React, { useMemo, useState } from 'react';
import { MessageSquare, Plus } from 'lucide-react';
import type {
  CategoryScope,
  ContributionRule,
  SavingsCategory,
  SavingsGroup,
  SavingsTransaction,
} from '../types/sacco.ts';
import { formatUgx, isSmsEligibleCategoryName, parseWholeUgx } from '../utils/ugx.ts';

interface Props {
  categories: SavingsCategory[];
  groups: SavingsGroup[];
  transactions: SavingsTransaction[];
  smsCategoryName?: string;
  canManage: boolean;
  isSuperAdmin?: boolean;
  onSaveCategory: (
    payload: Omit<SavingsCategory, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'> & { id?: string },
    previous?: SavingsCategory
  ) => Promise<void>;
  onDeleteCategory?: (category: SavingsCategory, reason: string) => Promise<void>;
}

export const CategoriesView: React.FC<Props> = ({
  categories,
  groups,
  transactions,
  smsCategoryName = 'Saving',
  canManage,
  isSuperAdmin,
  onSaveCategory,
  onDeleteCategory,
}) => {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<SavingsCategory | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SavingsCategory | null>(null);
  const [saving, setSaving] = useState(false);
  const [settingUpDefaults, setSettingUpDefaults] = useState(false);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [scope, setScope] = useState<CategoryScope>('sacco_wide');
  const [groupId, setGroupId] = useState('');
  const [contributionRule, setContributionRule] = useState<ContributionRule>('flexible');
  const [fixedAmountStr, setFixedAmountStr] = useState('5000');
  const [targetAmountStr, setTargetAmountStr] = useState('');
  const [isActive, setIsActive] = useState(true);

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);

  const totalsByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of categories) map.set(c.id, 0);
    for (const t of transactions) {
      map.set(t.categoryId, (map.get(t.categoryId) || 0) + t.amountUgx);
    }
    return map;
  }, [categories, transactions]);

  const hasSavingCat = useMemo(
    () => categories.some((c) => isSmsEligibleCategoryName(c.name, 'Saving')),
    [categories]
  );
  const hasMunomukabiCat = useMemo(
    () => categories.some((c) => c.name.trim().toLowerCase() === 'munomukabi'),
    [categories]
  );

  const handleSetupCoreDefaults = async () => {
    if (!canManage) return;
    setSettingUpDefaults(true);
    try {
      if (!hasSavingCat) {
        await onSaveCategory({
          id: 'cat_saving',
          code: 'CAT-SAVING',
          name: 'Saving',
          description: 'Primary weekly member saving — weekly payment & total balance are sent via SMS',
          scope: 'sacco_wide',
          contributionRule: 'flexible',
          targetAmountUgx: 500000,
          isActive: true,
          sortOrder: 1,
        });
      }
      if (!hasMunomukabiCat) {
        await onSaveCategory({
          id: 'cat_munomukabi',
          code: 'CAT-MUNOMUKABI',
          name: 'MUNOMUKABI',
          description: 'Recorded in ledger & reports only — excluded from member SMS notifications',
          scope: 'sacco_wide',
          contributionRule: 'flexible',
          isActive: true,
          sortOrder: 2,
        });
      }
    } finally {
      setSettingUpDefaults(false);
    }
  };

  const openNew = () => {
    setEditing(null);
    setCode(`CAT-${String(categories.length + 1).padStart(2, '0')}`);
    setName('');
    setDescription('');
    setScope('sacco_wide');
    setGroupId(groups[0]?.id || '');
    setContributionRule('flexible');
    setFixedAmountStr('5000');
    setTargetAmountStr('');
    setIsActive(true);
    setShowForm(true);
  };

  const openEdit = (cat: SavingsCategory) => {
    setEditing(cat);
    setCode(cat.code);
    setName(cat.name);
    setDescription(cat.description || '');
    setScope(cat.scope);
    setGroupId(cat.groupId || groups[0]?.id || '');
    setContributionRule(cat.contributionRule);
    setFixedAmountStr(cat.fixedAmountUgx !== undefined ? String(cat.fixedAmountUgx) : '5000');
    setTargetAmountStr(cat.targetAmountUgx !== undefined ? String(cat.targetAmountUgx) : '');
    setIsActive(cat.isActive);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveCategory(
        {
          ...(editing ? { id: editing.id } : {}),
          code,
          name,
          description,
          scope,
          ...(scope === 'group_specific' ? { groupId } : {}),
          contributionRule,
          ...(contributionRule === 'fixed' ? { fixedAmountUgx: parseWholeUgx(fixedAmountStr) } : {}),
          ...(targetAmountStr.trim() ? { targetAmountUgx: parseWholeUgx(targetAmountStr) } : {}),
          isActive,
          sortOrder: editing?.sortOrder ?? categories.length + 1,
        },
        editing || undefined
      );
      setShowForm(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">Savings Categories</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Only <strong className="text-emerald-800">{smsCategoryName}</strong> is reflected in member SMS messages. MUNOMUKABI and other categories are recorded in full without appearing in SMS.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && (!hasSavingCat || !hasMunomukabiCat) && (
            <button
              type="button"
              disabled={settingUpDefaults}
              onClick={handleSetupCoreDefaults}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] text-sm font-medium border border-emerald-200 bg-emerald-50 text-emerald-900 rounded-xl hover:bg-emerald-100 transition-colors whitespace-nowrap"
            >
              {settingUpDefaults ? 'Creating...' : 'Add Saving & MUNOMUKABI'}
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] text-sm font-medium bg-emerald-700 text-white rounded-xl hover:bg-emerald-800 transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              New Category
            </button>
          )}
        </div>
      </div>

      {/* Mobile card list */}
      <div className="md:hidden space-y-3">
        {categories.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-sm text-slate-500">
            No savings categories configured yet. Tap &quot;Add Saving &amp; MUNOMUKABI&quot; above to start.
          </div>
        ) : (
          categories.map((cat) => {
            const total = totalsByCategory.get(cat.id) || 0;
            const grpName = cat.groupId ? groupMap.get(cat.groupId)?.name || cat.groupId : null;
            const inSms = isSmsEligibleCategoryName(cat.name, smsCategoryName);
            return (
              <div key={cat.id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{cat.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {cat.code} · {cat.scope === 'sacco_wide' ? 'SACCO-wide' : grpName || 'Group'} ·{' '}
                      {cat.contributionRule === 'fixed'
                        ? `Fixed ${formatUgx(cat.fixedAmountUgx || 0)}`
                        : 'Flexible'}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="tabular-nums text-sm font-semibold text-emerald-700">
                      {formatUgx(total)}
                    </div>
                    <div className="text-xs text-slate-500">{cat.isActive ? 'Active' : 'Inactive'}</div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                  <span className={`inline-flex items-center gap-1.5 font-medium ${inSms ? 'text-emerald-700' : 'text-slate-500'}`}>
                    <MessageSquare className="w-3.5 h-3.5" />
                    {inSms ? 'Included in SMS' : 'Recorded only (not in SMS)'}
                  </span>
                  {canManage && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(cat)}
                        className="px-3 py-1.5 min-h-[36px] text-xs font-medium border border-slate-200 rounded-lg text-slate-700"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSaveCategory(
                            {
                              id: cat.id,
                              code: cat.code,
                              name: cat.name,
                              description: cat.description,
                              scope: cat.scope,
                              groupId: cat.groupId,
                              contributionRule: cat.contributionRule,
                              fixedAmountUgx: cat.fixedAmountUgx,
                              targetAmountUgx: cat.targetAmountUgx,
                              isActive: !cat.isActive,
                              sortOrder: cat.sortOrder,
                            },
                            cat
                          )
                        }
                        className="px-3 py-1.5 min-h-[36px] text-xs font-medium border border-amber-200 rounded-lg text-amber-800 bg-amber-50"
                      >
                        {cat.isActive ? 'Pause' : 'Enable'}
                      </button>
                      {isSuperAdmin && onDeleteCategory && total === 0 && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(cat)}
                          className="px-3 py-1.5 min-h-[36px] text-xs font-medium border border-red-200 rounded-lg text-red-700 bg-red-50"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-2xl overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-600">
              <th className="py-3 px-4">Code</th>
              <th className="py-3 px-4">Category Name &amp; Description</th>
              <th className="py-3 px-4">SMS Reporting</th>
              <th className="py-3 px-4">Scope &amp; Rule</th>
              <th className="py-3 px-4 text-right">Target</th>
              <th className="py-3 px-4 text-right">Collected Total</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {categories.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-500">
                  No savings categories configured yet. Click &quot;Add Saving &amp; MUNOMUKABI&quot; or create a category above.
                </td>
              </tr>
            ) : (
              categories.map((cat) => {
                const total = totalsByCategory.get(cat.id) || 0;
                const grpName = cat.groupId ? groupMap.get(cat.groupId)?.name || cat.groupId : null;
                const inSms = isSmsEligibleCategoryName(cat.name, smsCategoryName);
                return (
                  <tr key={cat.id} className="hover:bg-emerald-50/30 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">{cat.code}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{cat.name}</div>
                      {cat.description && (
                        <div className="text-xs text-slate-500">{cat.description}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span className={inSms ? 'font-medium text-emerald-700' : 'text-slate-500'}>
                        {inSms ? 'Included in SMS' : 'Recorded only'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {cat.scope === 'sacco_wide' ? 'SACCO-wide' : `Group: ${grpName || 'Assigned'}`}
                      {' · '}
                      {cat.contributionRule === 'fixed'
                        ? `Fixed (${formatUgx(cat.fixedAmountUgx || 0)})`
                        : 'Flexible'}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-600 whitespace-nowrap">
                      {cat.targetAmountUgx ? formatUgx(cat.targetAmountUgx) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium text-emerald-700 whitespace-nowrap">
                      {formatUgx(total)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${
                          cat.isActive ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {cat.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {canManage && (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEdit(cat)}
                            className="px-2.5 py-1 text-xs font-medium border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onSaveCategory(
                                {
                                  id: cat.id,
                                  code: cat.code,
                                  name: cat.name,
                                  description: cat.description,
                                  scope: cat.scope,
                                  groupId: cat.groupId,
                                  contributionRule: cat.contributionRule,
                                  fixedAmountUgx: cat.fixedAmountUgx,
                                  targetAmountUgx: cat.targetAmountUgx,
                                  isActive: !cat.isActive,
                                  sortOrder: cat.sortOrder,
                                },
                                cat
                              )
                            }
                            className="px-2.5 py-1 text-xs font-medium border border-amber-200 rounded-lg text-amber-800 hover:bg-amber-50"
                          >
                            {cat.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                          {isSuperAdmin && onDeleteCategory && total === 0 && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(cat)}
                              className="px-2.5 py-1 text-xs font-medium border border-red-200 rounded-lg text-red-700 hover:bg-red-50"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <h2 className="text-lg font-semibold text-slate-900">
              {editing ? 'Edit Savings Category' : 'Create Savings Category'}
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>Category Code</span>
                <input
                  required
                  disabled={Boolean(editing)}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg disabled:bg-slate-100"
                />
              </label>
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>Category Name</span>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </label>
            </div>
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Description</span>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>Category Scope</span>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as CategoryScope)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="sacco_wide">SACCO-wide</option>
                  <option value="group_specific">Group-specific</option>
                </select>
              </label>
              {scope === 'group_specific' && (
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Assigned Group</span>
                  <select
                    required
                    value={groupId}
                    onChange={(e) => setGroupId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-slate-700 space-y-1">
                <span>Contribution Rule</span>
                <select
                  value={contributionRule}
                  onChange={(e) => setContributionRule(e.target.value as ContributionRule)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="flexible">Flexible Amount</option>
                  <option value="fixed">Fixed Default Amount</option>
                </select>
              </label>
              {contributionRule === 'fixed' && (
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Fixed Amount (UGX)</span>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={fixedAmountStr}
                    onChange={(e) => setFixedAmountStr(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                  />
                </label>
              )}
            </div>
            <label className="block text-xs font-medium text-slate-700 space-y-1">
              <span>Optional Annual Target (UGX)</span>
              <input
                type="number"
                min={0}
                step={1000}
                value={targetAmountStr}
                onChange={(e) => setTargetAmountStr(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              Category is active and included in weekly recording & reports
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 text-sm border border-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800"
              >
                {saving ? 'Saving...' : 'Save Category'}
              </button>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && onDeleteCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-semibold text-red-700">
              Delete Category — {deleteTarget.name}
            </h2>
            <p className="text-xs text-slate-600">
              This category has no recorded savings transactions. Confirm deletion?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-sm border border-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onDeleteCategory(deleteTarget, 'Unused category removed by Super Admin');
                  setDeleteTarget(null);
                }}
                className="px-4 py-2 text-sm font-medium bg-red-600 text-white rounded-xl hover:bg-red-700"
              >
                Delete Category
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
