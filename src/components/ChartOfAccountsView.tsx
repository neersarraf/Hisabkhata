import React, { useEffect, useMemo, useState } from 'react';
import { Download, Layers, Search, X } from 'lucide-react';
import type { BalanceSide, GLGroup } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import { formatNpr } from '../utils/mandiLogic';
import {
  buildCsv,
  computeGlBalances,
  downloadCsv,
  getDefaultNormalBalance,
} from '../utils/accountingLogic';

interface ChartOfAccountsViewProps {
  openCreateSignal?: number;
}

const GROUP_LABELS: Record<GLGroup, string> = {
  asset: 'Assets',
  liability: 'Liabilities',
  equity: 'Equity & Capital',
  income: 'Income / Revenue',
  expense: 'Expenses & COGS',
};

const GROUP_ORDER: GLGroup[] = ['asset', 'liability', 'equity', 'income', 'expense'];

export const ChartOfAccountsView: React.FC<ChartOfAccountsViewProps> = ({ openCreateSignal = 0 }) => {
  const { glAccounts, subledgers, vouchers, createGLAccount, toggleGLAccountStatus } = useMandiStore();
  const [groupFilter, setGroupFilter] = useState<'all' | GLGroup>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [showModal, setShowModal] = useState(false);

  // Form state
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [group, setGroup] = useState<GLGroup>('expense');
  const [normalBalance, setNormalBalance] = useState<BalanceSide>('debit');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [openingSide, setOpeningSide] = useState<BalanceSide>('debit');
  const [isControlAccount, setIsControlAccount] = useState(false);
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (openCreateSignal > 0) {
      setShowModal(true);
    }
  }, [openCreateSignal]);

  const glBalances = useMemo(() => computeGlBalances(glAccounts, vouchers), [glAccounts, vouchers]);

  const subledgerCountByGl = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of subledgers) {
      map.set(s.glAccountId, (map.get(s.glAccountId) || 0) + 1);
    }
    return map;
  }, [subledgers]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return glBalances.filter((row) => {
      if (groupFilter !== 'all' && row.account.group !== groupFilter) return false;
      if (!q) return true;
      return (
        row.account.code.toLowerCase().includes(q) ||
        row.account.name.toLowerCase().includes(q) ||
        (row.account.description || '').toLowerCase().includes(q)
      );
    });
  }, [glBalances, groupFilter, searchTerm]);

  const summary = useMemo(() => {
    const totalDebit = glBalances.reduce((s, r) => s + r.closingDebit, 0);
    const totalCredit = glBalances.reduce((s, r) => s + r.closingCredit, 0);
    const controlCount = glAccounts.filter((g) => g.isControlAccount).length;
    return { totalDebit, totalCredit, controlCount, isBalanced: Math.abs(totalDebit - totalCredit) < 0.01 };
  }, [glAccounts, glBalances]);

  const handleGroupChange = (nextGroup: GLGroup) => {
    setGroup(nextGroup);
    const def = getDefaultNormalBalance(nextGroup);
    setNormalBalance(def);
    setOpeningSide(def);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      await createGLAccount({
        code,
        name,
        group,
        normalBalance,
        openingBalance: Number(openingBalance) || 0,
        openingSide,
        isControlAccount,
        description,
      });
      setCode('');
      setName('');
      setOpeningBalance('0');
      setDescription('');
      setIsControlAccount(false);
      setShowModal(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create GL Account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildCsv(
      ['GL Code', 'Account Name', 'Group', 'Control Account', 'Opening Dr', 'Opening Cr', 'Period Dr', 'Period Cr', 'Closing Balance', 'Side', 'Status'],
      glBalances.map((r) => [
        r.account.code,
        r.account.name,
        GROUP_LABELS[r.account.group],
        r.account.isControlAccount ? 'Yes' : 'No',
        r.openingDebit,
        r.openingCredit,
        r.periodDebit,
        r.periodCredit,
        r.closingBalance,
        r.closingSide.toUpperCase(),
        r.account.isActive ? 'Active' : 'Archived',
      ])
    );
    downloadCsv('vyaparkhata-chart-of-accounts.csv', csv);
  };

  return (
    <div className="space-y-6">
      {/* Executive KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Chart of Accounts
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {glAccounts.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {summary.controlCount} Control GLs with Subledgers
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Total Closing Debit
          </div>
          <div className="mt-1.5 font-mono text-xl font-bold text-slate-900 tabular-nums sm:text-2xl">
            {formatNpr(summary.totalDebit)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Assets + Expenses Dr</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Total Closing Credit
          </div>
          <div className="mt-1.5 font-mono text-xl font-bold text-slate-900 tabular-nums sm:text-2xl">
            {formatNpr(summary.totalCredit)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Liabilities + Equity + Income Cr</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Ledger Integrity
          </div>
          <div
            className={`mt-1.5 font-display text-lg font-bold sm:text-xl ${
              summary.isBalanced ? 'text-[#15803D]' : 'text-amber-700'
            }`}
          >
            {summary.isBalanced ? 'Balanced (Dr = Cr)' : 'Opening Diff'}
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            Diff: {formatNpr(Math.abs(summary.totalDebit - summary.totalCredit))}
          </div>
        </div>
      </div>

      {/* Filter & Actions Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-2 sm:border-b-0 sm:pb-0">
          {(['all', ...GROUP_ORDER] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGroupFilter(g)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                groupFilter === g
                  ? 'bg-[#0D241C] text-white'
                  : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
              }`}
            >
              {g === 'all' ? 'All Groups' : GROUP_LABELS[g]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search GL code or name..."
              aria-label="Search General Ledger accounts"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs text-slate-800 sm:w-56"
            />
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[38px]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Chart of Accounts Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">GL Code</th>
                <th className="px-4 py-3">Account Name & Hierarchy</th>
                <th className="px-4 py-3">Group</th>
                <th className="px-4 py-3 text-right">Opening</th>
                <th className="px-4 py-3 text-right">Period Dr</th>
                <th className="px-4 py-3 text-right">Period Cr</th>
                <th className="px-4 py-3 text-right">Closing Balance</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.map((row) => {
                const subCount = subledgerCountByGl.get(row.account.id) || 0;
                const openingVal = row.openingDebit || row.openingCredit;
                const openingTag = row.openingDebit > 0 ? 'Dr' : row.openingCredit > 0 ? 'Cr' : '';
                return (
                  <tr
                    key={row.account.id}
                    className={`hover:bg-slate-50/80 ${row.account.isActive ? '' : 'opacity-55'}`}
                  >
                    <td className="px-4 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {row.account.code}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{row.account.name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        {row.account.isControlAccount && (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#15803D]">
                            <Layers className="h-3 w-3" />
                            Control Account ({subCount} subledgers)
                          </span>
                        )}
                        {row.account.description && (
                          <span className="truncate max-w-md">{row.account.description}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 capitalize whitespace-nowrap">
                      {row.account.group}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                      {openingVal > 0 ? `${formatNpr(openingVal)} ${openingTag}` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {row.periodDebit > 0 ? formatNpr(row.periodDebit) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {row.periodCredit > 0 ? formatNpr(row.periodCredit) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                      <span className={row.closingSide === 'debit' ? 'text-slate-900' : 'text-[#15803D]'}>
                        {formatNpr(row.closingBalance)}{' '}
                        <span className="text-[10px] font-semibold uppercase text-slate-500">
                          {row.closingSide === 'debit' ? 'Dr' : 'Cr'}
                        </span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void toggleGLAccountStatus(row.account.id)}
                        className="text-xs font-semibold text-slate-600 hover:text-slate-900 hover:underline"
                      >
                        {row.account.isActive ? 'Archive' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-xs text-slate-500">
                    No General Ledger accounts match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create GL Account Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Create General Ledger (GL) Account
                </h3>
                <p className="text-xs text-slate-500">
                  Add a new account code to your Nepal wholesale Chart of Accounts
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label="Close create GL modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-5">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="gl-code" className="block text-xs font-semibold text-slate-700">
                    GL Code
                  </label>
                  <input
                    id="gl-code"
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="e.g. 5060"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="gl-name" className="block text-xs font-semibold text-slate-700">
                    GL Account Name
                  </label>
                  <input
                    id="gl-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Office Electricity & Internet"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="gl-group" className="block text-xs font-semibold text-slate-700">
                    Account Group
                  </label>
                  <select
                    id="gl-group"
                    value={group}
                    onChange={(e) => handleGroupChange(e.target.value as GLGroup)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="asset">Asset (1xxx)</option>
                    <option value="liability">Liability (2xxx)</option>
                    <option value="equity">Equity / Capital (3xxx)</option>
                    <option value="income">Income / Sales (4xxx)</option>
                    <option value="expense">Expense / COGS (5xxx)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="gl-normal" className="block text-xs font-semibold text-slate-700">
                    Normal Balance Side
                  </label>
                  <select
                    id="gl-normal"
                    value={normalBalance}
                    onChange={(e) => setNormalBalance(e.target.value as BalanceSide)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="debit">Debit (Dr)</option>
                    <option value="credit">Credit (Cr)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="gl-opening" className="block text-xs font-semibold text-slate-700">
                    Opening Balance (Rs.)
                  </label>
                  <input
                    id="gl-opening"
                    type="number"
                    min="0"
                    step="1"
                    value={openingBalance}
                    onChange={(e) => setOpeningBalance(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="gl-opening-side" className="block text-xs font-semibold text-slate-700">
                    Opening Side
                  </label>
                  <select
                    id="gl-opening-side"
                    value={openingSide}
                    onChange={(e) => setOpeningSide(e.target.value as BalanceSide)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="debit">Debit (Dr)</option>
                    <option value="credit">Credit (Cr)</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="gl-desc" className="block text-xs font-semibold text-slate-700">
                  Description / Usage Note (Optional)
                </label>
                <input
                  id="gl-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Monthly NEA electricity & fiber bills for Kalimati godown"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isControlAccount}
                  onChange={(e) => setIsControlAccount(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#15803D]"
                />
                <span>
                  <strong className="font-semibold text-slate-900">Control Account (Subledger Parent)</strong>
                  <span className="block text-slate-500">
                    Enable subledgers under this GL for party-wise, bank-wise, or godown-wise breakdown & reconciliation.
                  </span>
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                >
                  {submitting ? 'Saving...' : 'Create GL Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
