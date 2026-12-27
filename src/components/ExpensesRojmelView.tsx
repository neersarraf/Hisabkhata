import React, { useEffect, useMemo, useState } from 'react';
import { Download, Plus, Printer, Wallet, X } from 'lucide-react';
import { useMandiStore } from '../context/MandiStoreContext';
import { formatNpr, getTodayIso } from '../utils/mandiLogic';
import { buildCsv, downloadCsv } from '../utils/accountingLogic';
import { addDaysIso, computeRojmelReport, getBusinessUnitLabel, isDateInRange } from '../utils/karobarLogic';

interface ExpensesRojmelViewProps {
  openAddExpenseSignal?: number;
}

const EXPENSE_CATEGORIES = [
  'Shop Rent & Utilities',
  'Electricity & Internet',
  'Tea, Tiffin & Petty Cash',
  'Local Tempo & Delivery Fare',
  'Hamali & Unloading Labor',
  'Packaging, Bags & Stationery Supplies',
  'Repairs & Maintenance',
  'Other Operating Expense',
] as const;

export const ExpensesRojmelView: React.FC<ExpensesRojmelViewProps> = ({
  openAddExpenseSignal = 0,
}) => {
  const {
    expenses,
    glAccounts,
    vouchers,
    activeBusinessUnit,
    businessUnits,
    addDailyExpense,
  } = useMandiStore();

  const [subTab, setSubTab] = useState<'expenses' | 'rojmel'>('expenses');
  const [datePreset, setDatePreset] = useState<'all' | 'today' | '7d' | 'month'>('all');
  const [showAddModal, setShowAddModal] = useState(false);

  const expenseGlAccounts = useMemo(
    () =>
      glAccounts
        .filter((g) => g.group === 'expense' && g.isActive)
        .sort((a, b) => a.code.localeCompare(b.code)),
    [glAccounts]
  );

  // Add Expense Modal State
  const [expDate, setExpDate] = useState(getTodayIso());
  const [expUnitId, setExpUnitId] = useState<string>(
    activeBusinessUnit !== 'all' ? activeBusinessUnit : 'stationery'
  );
  const [expCategory, setExpCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [expGlId, setExpGlId] = useState<string>(() => {
    const def = glAccounts.find((g) => g.code === '5070') || glAccounts.find((g) => g.code === '5050');
    return def?.id || expenseGlAccounts[0]?.id || '';
  });
  const [expPayMode, setExpPayMode] = useState<'cash' | 'bank'>('cash');
  const [expAmount, setExpAmount] = useState('');
  const [expPaidTo, setExpPaidTo] = useState('');
  const [expRef, setExpRef] = useState('');
  const [expNote, setExpNote] = useState('');
  const [expError, setExpError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (openAddExpenseSignal > 0) {
      if (activeBusinessUnit !== 'all') setExpUnitId(activeBusinessUnit);
      setShowAddModal(true);
    }
  }, [openAddExpenseSignal, activeBusinessUnit]);

  const dateBounds = useMemo(() => {
    const today = getTodayIso();
    if (datePreset === 'today') return { from: today, to: today };
    if (datePreset === '7d') return { from: addDaysIso(today, -6), to: today };
    if (datePreset === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
    return { from: undefined, to: undefined };
  }, [datePreset]);

  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => {
      if (activeBusinessUnit !== 'all' && e.businessUnitId !== activeBusinessUnit) return false;
      return isDateInRange(e.expenseDate, dateBounds.from, dateBounds.to);
    });
  }, [expenses, activeBusinessUnit, dateBounds]);

  const rojmel = useMemo(
    () =>
      computeRojmelReport(
        glAccounts,
        vouchers,
        dateBounds.from,
        dateBounds.to,
        activeBusinessUnit
      ),
    [glAccounts, vouchers, dateBounds, activeBusinessUnit]
  );

  const totalPeriodExpenses = filteredExpenses.reduce((sum, e) => sum + e.amount, 0);

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setExpError('');
    const amt = Number(expAmount);
    if (!expPaidTo.trim() || !Number.isFinite(amt) || amt <= 0) {
      setExpError('Enter who was paid and an expense amount greater than zero.');
      return;
    }
    const targetGl = expGlId || expenseGlAccounts[0]?.id;
    if (!targetGl) {
      setExpError('Select an Expense GL Account.');
      return;
    }
    setSubmitting(true);
    try {
      await addDailyExpense({
        expenseDate: expDate,
        businessUnitId: expUnitId,
        category: expCategory,
        glAccountId: targetGl,
        paymentMode: expPayMode,
        amount: amt,
        paidTo: expPaidTo.trim(),
        referenceNo: expRef.trim() || undefined,
        note: expNote.trim() || undefined,
      });
      setExpAmount('');
      setExpPaidTo('');
      setExpRef('');
      setExpNote('');
      setShowAddModal(false);
    } catch (err) {
      setExpError(err instanceof Error ? err.message : 'Unable to save expense.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    const today = getTodayIso();
    if (subTab === 'expenses') {
      const csv = buildCsv(
        ['Date', 'Ref #', 'Karobar Unit', 'Category', 'GL Account', 'Paid To', 'Mode', 'Amount (NPR)', 'Note'],
        filteredExpenses.map((e) => [
          e.expenseDate,
          e.expenseNo,
          getBusinessUnitLabel(e.businessUnitId, businessUnits),
          e.category,
          e.glAccountName,
          e.paidTo,
          e.paymentMode,
          e.amount,
          e.note || '',
        ])
      );
      downloadCsv(`daily-expenses-${today}.csv`, csv);
      return;
    }

    const csv = buildCsv(
      ['Date', 'Voucher #', 'Account', 'Business Unit', 'Particulars', 'Cash/Bank In', 'Cash/Bank Out', 'Running Balance'],
      rojmel.rows.map((r) => [
        r.date,
        r.voucherNo,
        r.accountName,
        getBusinessUnitLabel(r.businessUnitId, businessUnits),
        r.narration,
        r.cashIn,
        r.cashOut,
        r.runningCash,
      ])
    );
    downloadCsv(`rojmel-cash-book-${today}.csv`, csv);
  };

  return (
    <div className="space-y-6">
      {/* Live Rojmel Cash & Bank KPI Strip */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Live Cash in Hand (1001)</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {formatNpr(rojmel.closingCash)}
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">
              In {formatNpr(rojmel.periodCashIn)} · Out {formatNpr(rojmel.periodCashOut)}
            </div>
          </div>

          <div className="p-5 sm:border-l sm:border-slate-200 lg:border-l-0">
            <div className="text-xs font-medium text-slate-500">Live Bank Balance (1010)</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {formatNpr(rojmel.closingBank)}
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">
              In {formatNpr(rojmel.periodBankIn)} · Out {formatNpr(rojmel.periodBankOut)}
            </div>
          </div>

          <div className="p-5 sm:border-t sm:border-slate-200 lg:border-t-0">
            <div className="text-xs font-medium text-slate-500">Total Liquid Rojmel Closing</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-[#15803D] tabular-nums">
              {formatNpr(rojmel.totalLiquidClosing)}
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">
              Opening {formatNpr(rojmel.openingCash + rojmel.openingBank)}
            </div>
          </div>

          <div className="p-5 sm:border-l sm:border-t sm:border-slate-200 lg:border-l-0 lg:border-t-0">
            <div className="text-xs font-medium text-slate-500">Daily Expenses (Selected Scope)</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {formatNpr(totalPeriodExpenses)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {filteredExpenses.length} expense vouchers auto-posted
            </div>
          </div>
        </div>
      </section>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
            <button
              type="button"
              onClick={() => setSubTab('expenses')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap min-h-[34px] ${
                subTab === 'expenses' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daily Expenses ({filteredExpenses.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('rojmel')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap min-h-[34px] ${
                subTab === 'rojmel' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cash &amp; Bank Book / Rojmel ({rojmel.rows.length})
            </button>
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
            {(
              [
                ['all', 'All'],
                ['today', 'Today'],
                ['7d', '7 Days'],
                ['month', 'This Month'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setDatePreset(val)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  datePreset === val ? 'bg-[#0D241C] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeBusinessUnit !== 'all') setExpUnitId(activeBusinessUnit);
              setShowAddModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] min-h-[38px]"
          >
            <Plus className="h-4 w-4" />
            <span>Add Daily Expense</span>
          </button>
        </div>
      </div>

      {/* Daily Expenses Table */}
      {subTab === 'expenses' ? (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date &amp; Voucher</th>
                  <th className="px-4 py-3">Karobar Unit</th>
                  <th className="px-4 py-3">Category &amp; Expense GL</th>
                  <th className="px-4 py-3">Paid To &amp; Note</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3 text-right">Amount (Rs.)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredExpenses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                      No daily expenses recorded in this period. Click <strong>Add Daily Expense</strong> to log rent, utilities, tempo fare, or petty cash.
                    </td>
                  </tr>
                ) : (
                  filteredExpenses.map((exp) => (
                    <tr key={exp.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900">{exp.expenseNo}</div>
                        <div className="font-mono text-[11px] text-slate-500">{exp.expenseDate}</div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-700 whitespace-nowrap">
                        {getBusinessUnitLabel(exp.businessUnitId, businessUnits)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{exp.category}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          GL · {exp.glAccountName}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">{exp.paidTo}</div>
                        {exp.note && <div className="text-[11px] text-slate-500">{exp.note}</div>}
                      </td>
                      <td className="px-4 py-3 capitalize font-medium text-slate-700 whitespace-nowrap">
                        {exp.paymentMode === 'cash' ? 'Nagad (1001)' : 'Bank (1010)'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatNpr(exp.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Rojmel Cash & Bank Book Table */
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date &amp; Voucher</th>
                  <th className="px-4 py-3">Account</th>
                  <th className="px-4 py-3">Particulars / Narration</th>
                  <th className="px-4 py-3 text-right">Cash / Bank In (+)</th>
                  <th className="px-4 py-3 text-right">Cash / Bank Out (-)</th>
                  <th className="px-4 py-3 text-right">Running Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rojmel.rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                      No cash or bank transactions in the selected date/unit filter.
                    </td>
                  </tr>
                ) : (
                  rojmel.rows.map((row, i) => (
                    <tr key={`${row.voucherNo}-${i}`} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900">{row.voucherNo}</div>
                        <div className="font-mono text-[11px] text-slate-500">{row.date}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-medium text-slate-800">{row.accountName}</div>
                        <div className="text-[11px] text-slate-500">
                          {getBusinessUnitLabel(row.businessUnitId, businessUnits)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-800">{row.narration}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#15803D] tabular-nums whitespace-nowrap">
                        {row.cashIn > 0 ? `+${formatNpr(row.cashIn)}` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-red-700 tabular-nums whitespace-nowrap">
                        {row.cashOut > 0 ? `-${formatNpr(row.cashOut)}` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatNpr(row.runningCash)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Add Daily Expense */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-[#15803D]" />
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Record Daily Expense (Rojmel)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Auto-posts Dr Expense GL / Cr Cash or Bank GL into Day Book
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close add expense modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveExpense} className="space-y-4 p-5">
              {expError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {expError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="exp-date" className="block text-xs font-semibold text-slate-700">
                    Expense Date
                  </label>
                  <input
                    id="exp-date"
                    type="date"
                    required
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="exp-unit" className="block text-xs font-semibold text-slate-700">
                    Karobar Business Unit
                  </label>
                  <select
                    id="exp-unit"
                    value={expUnitId}
                    onChange={(e) => setExpUnitId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {businessUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                    <option value="shared">Shared / Admin Overhead</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="exp-cat" className="block text-xs font-semibold text-slate-700">
                    Expense Category
                  </label>
                  <select
                    id="exp-cat"
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="exp-gl" className="block text-xs font-semibold text-slate-700">
                    Expense GL Ledger Account
                  </label>
                  <select
                    id="exp-gl"
                    value={expGlId}
                    onChange={(e) => setExpGlId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {expenseGlAccounts.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.code} — {g.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="exp-amount" className="block text-xs font-semibold text-slate-700">
                    Amount (NPR)
                  </label>
                  <input
                    id="exp-amount"
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    placeholder="e.g. 2500"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>

                <div>
                  <label htmlFor="exp-mode" className="block text-xs font-semibold text-slate-700">
                    Paid From
                  </label>
                  <select
                    id="exp-mode"
                    value={expPayMode}
                    onChange={(e) => setExpPayMode(e.target.value as 'cash' | 'bank')}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="cash">Counter Cash / Nagad (1001)</option>
                    <option value="bank">Bank Account / QR (1010)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="exp-paidto" className="block text-xs font-semibold text-slate-700">
                    Paid To (Person / Vendor)
                  </label>
                  <input
                    id="exp-paidto"
                    type="text"
                    required
                    value={expPaidTo}
                    onChange={(e) => setExpPaidTo(e.target.value)}
                    placeholder="e.g. NEA Electricity / Landlord / Tempo Driver"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="exp-ref" className="block text-xs font-semibold text-slate-700">
                    Receipt / Bill Ref (Optional)
                  </label>
                  <input
                    id="exp-ref"
                    type="text"
                    value={expRef}
                    onChange={(e) => setExpRef(e.target.value)}
                    placeholder="e.g. BILL-908"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="exp-note" className="block text-xs font-semibold text-slate-700">
                  Note / Narration (Optional)
                </label>
                <input
                  id="exp-note"
                  type="text"
                  value={expNote}
                  onChange={(e) => setExpNote(e.target.value)}
                  placeholder="e.g. Monthly shop electricity and tea kharcha"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#15803D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                >
                  {submitting ? 'Saving...' : 'Save Expense & Auto-Post GL'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
