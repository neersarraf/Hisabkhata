import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Printer, Search, X } from 'lucide-react';
import type { BalanceSide, Subledger, SubledgerType } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import { formatNpr } from '../utils/mandiLogic';
import {
  buildCsv,
  computeControlReconciliation,
  computeSubledgerBalances,
  computeSubledgerStatement,
  downloadCsv,
} from '../utils/accountingLogic';

interface SubledgersViewProps {
  openCreateSignal?: number;
  initialSelectedSubledgerId?: string;
}

const SUBLEDGER_TYPE_LABELS: Record<SubledgerType, string> = {
  customer: 'Customer (Debtor)',
  supplier: 'Supplier (Creditor)',
  transporter: 'Transporter / Bhada',
  bank: 'Bank Account',
  godown: 'Godown / Stock',
  expense: 'Expense Head',
  staff: 'Staff / Employee',
  other: 'Other Subledger',
};

export const SubledgersView: React.FC<SubledgersViewProps> = ({
  openCreateSignal = 0,
  initialSelectedSubledgerId,
}) => {
  const { glAccounts, subledgers, vouchers, createSubledger, toggleSubledgerStatus } = useMandiStore();
  const [parentGlFilter, setParentGlFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<'all' | SubledgerType>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedSubledger, setSelectedSubledger] = useState<Subledger | null>(null);

  // Create form state
  const sortedGlOptions = useMemo(() => {
    return [...glAccounts]
      .filter((g) => g.isActive)
      .sort((a, b) => Number(b.isControlAccount) - Number(a.isControlAccount) || a.code.localeCompare(b.code));
  }, [glAccounts]);

  const [glAccountId, setGlAccountId] = useState(sortedGlOptions[0]?.id || '');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [subledgerType, setSubledgerType] = useState<SubledgerType>('customer');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [openingSide, setOpeningSide] = useState<BalanceSide>('debit');
  const [phone, setPhone] = useState('');
  const [panVatNo, setPanVatNo] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (openCreateSignal > 0) {
      setShowCreateModal(true);
    }
  }, [openCreateSignal]);

  useEffect(() => {
    if (!glAccountId && sortedGlOptions[0]) {
      setGlAccountId(sortedGlOptions[0].id);
      setOpeningSide(sortedGlOptions[0].normalBalance);
    }
  }, [glAccountId, sortedGlOptions]);

  useEffect(() => {
    if (initialSelectedSubledgerId) {
      const found = subledgers.find((s) => s.id === initialSelectedSubledgerId);
      if (found) setSelectedSubledger(found);
    }
  }, [initialSelectedSubledgerId, subledgers]);

  const subBalances = useMemo(
    () => computeSubledgerBalances(subledgers, vouchers),
    [subledgers, vouchers]
  );

  const reconciliations = useMemo(
    () => computeControlReconciliation(glAccounts, subledgers, vouchers),
    [glAccounts, subledgers, vouchers]
  );

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return subBalances.filter((row) => {
      if (parentGlFilter !== 'all' && row.subledger.glAccountId !== parentGlFilter) return false;
      if (typeFilter !== 'all' && row.subledger.subledgerType !== typeFilter) return false;
      if (!q) return true;
      return (
        row.subledger.code.toLowerCase().includes(q) ||
        row.subledger.name.toLowerCase().includes(q) ||
        row.subledger.glAccountCode.toLowerCase().includes(q) ||
        (row.subledger.panVatNo || '').toLowerCase().includes(q)
      );
    });
  }, [parentGlFilter, searchTerm, subBalances, typeFilter]);

  const statementLines = useMemo(() => {
    if (!selectedSubledger) return [];
    return computeSubledgerStatement(selectedSubledger, vouchers);
  }, [selectedSubledger, vouchers]);

  const handleParentChange = (nextGlId: string) => {
    setGlAccountId(nextGlId);
    const parent = glAccounts.find((g) => g.id === nextGlId);
    if (parent) {
      setOpeningSide(parent.normalBalance);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      await createSubledger({
        code,
        name,
        glAccountId,
        subledgerType,
        openingBalance: Number(openingBalance) || 0,
        openingSide,
        phone,
        panVatNo,
        notes,
      });
      setCode('');
      setName('');
      setOpeningBalance('0');
      setPhone('');
      setPanVatNo('');
      setNotes('');
      setShowCreateModal(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create Subledger.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportAll = () => {
    const csv = buildCsv(
      ['Subledger Code', 'Subledger Name', 'Parent GL', 'Type', 'Phone', 'PAN/VAT', 'Opening Dr', 'Opening Cr', 'Period Dr', 'Period Cr', 'Closing Balance', 'Side'],
      subBalances.map((r) => [
        r.subledger.code,
        r.subledger.name,
        `${r.subledger.glAccountCode} ${r.subledger.glAccountName}`,
        r.subledger.subledgerType,
        r.subledger.phone || '',
        r.subledger.panVatNo || '',
        r.openingDebit,
        r.openingCredit,
        r.periodDebit,
        r.periodCredit,
        r.closingBalance,
        r.closingSide.toUpperCase(),
      ])
    );
    downloadCsv('vyaparkhata-subledgers.csv', csv);
  };

  const handleExportStatement = () => {
    if (!selectedSubledger) return;
    const csv = buildCsv(
      ['Date', 'Voucher No', 'Type', 'Narration', 'Reference', 'Debit (NPR)', 'Credit (NPR)', 'Running Balance', 'Side'],
      statementLines.map((l) => [
        l.date,
        l.voucherNo,
        l.voucherType,
        l.narration,
        l.referenceNo || '',
        l.debit,
        l.credit,
        l.runningBalance,
        l.runningSide.toUpperCase(),
      ])
    );
    downloadCsv(`statement-${selectedSubledger.code.toLowerCase()}.csv`, csv);
  };

  return (
    <div className="space-y-6">
      {/* Control Account Reconciliation Strip */}
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="font-display text-sm font-bold text-slate-900">
            Control GL vs. Subledger Reconciliation
          </h2>
          <span className="text-xs text-slate-500">
            Click any Control GL card to filter its subledgers
          </span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {reconciliations.map((rec) => {
            const isSelected = parentGlFilter === rec.glAccountId;
            return (
              <button
                key={rec.glAccountId}
                type="button"
                onClick={() =>
                  setParentGlFilter((curr) => (curr === rec.glAccountId ? 'all' : rec.glAccountId))
                }
                className={`rounded-xl border p-4 text-left transition-colors ${
                  isSelected
                    ? 'border-[#15803D] bg-emerald-50/40'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] font-bold text-slate-500">
                      GL {rec.glCode}
                    </div>
                    <div className="mt-0.5 text-xs font-bold text-slate-900 truncate">
                      {rec.glName}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${
                      rec.isReconciled ? 'text-[#15803D]' : 'text-amber-700'
                    }`}
                  >
                    {rec.isReconciled && <CheckCircle2 className="h-3.5 w-3.5" />}
                    {rec.isReconciled ? 'Reconciled' : `Diff ${formatNpr(rec.difference)}`}
                  </span>
                </div>
                <div className="mt-3 flex items-baseline justify-between border-t border-slate-100 pt-2.5 text-xs">
                  <span className="text-slate-500">{rec.subledgerCount} Subledgers</span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    {formatNpr(Math.abs(rec.subledgerNetDebit))}{' '}
                    <span className="text-[10px] font-semibold text-slate-500">
                      {rec.subledgerNetDebit >= 0 ? 'Dr' : 'Cr'}
                    </span>
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter & Actions */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search code, name, PAN..."
              aria-label="Search subledgers"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs sm:w-52"
            />
          </div>
          <select
            aria-label="Filter by Parent GL"
            value={parentGlFilter}
            onChange={(e) => setParentGlFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700"
          >
            <option value="all">All Parent GLs</option>
            {glAccounts.map((g) => (
              <option key={g.id} value={g.id}>
                {g.code} — {g.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by Subledger Type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | SubledgerType)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700"
          >
            <option value="all">All Types</option>
            {(Object.keys(SUBLEDGER_TYPE_LABELS) as SubledgerType[]).map((t) => (
              <option key={t} value={t}>
                {SUBLEDGER_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[38px]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Subledgers Directory Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Subledger Account</th>
                <th className="px-4 py-3">Parent Control GL</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3 text-right">Opening</th>
                <th className="px-4 py-3 text-right">Closing Balance</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.map((row) => {
                const sub = row.subledger;
                const openVal = row.openingDebit || row.openingCredit;
                return (
                  <tr key={sub.id} className={`hover:bg-slate-50/80 ${sub.isActive ? '' : 'opacity-55'}`}>
                    <td className="px-4 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {sub.code}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{sub.name}</div>
                      {(sub.phone || sub.panVatNo || sub.notes) && (
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {[sub.phone, sub.panVatNo ? `PAN: ${sub.panVatNo}` : '', sub.notes]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      <span className="font-mono font-semibold text-slate-900">{sub.glAccountCode}</span>{' '}
                      <span className="text-slate-500">{sub.glAccountName}</span>
                    </td>
                    <td className="px-4 py-3 capitalize text-slate-600 whitespace-nowrap">
                      {sub.subledgerType}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                      {openVal > 0
                        ? `${formatNpr(openVal)} ${row.openingDebit > 0 ? 'Dr' : 'Cr'}`
                        : '—'}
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
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setSelectedSubledger(sub)}
                          className="inline-flex items-center gap-1 font-semibold text-[#15803D] hover:underline"
                        >
                          <FileSpreadsheet className="h-3.5 w-3.5" />
                          <span>Statement</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleSubledgerStatus(sub.id)}
                          className="font-semibold text-slate-500 hover:text-slate-900"
                        >
                          {sub.isActive ? 'Archive' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">
                    No subledgers match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Subledger Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">Create Subledger</h3>
                <p className="text-xs text-slate-500">
                  Link a granular party, bank, godown, or expense subledger under any GL account
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close create subledger modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4 p-5">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {formError}
                </div>
              )}

              <div>
                <label htmlFor="sub-gl" className="block text-xs font-semibold text-slate-700">
                  Parent General Ledger (Control Account)
                </label>
                <select
                  id="sub-gl"
                  required
                  value={glAccountId}
                  onChange={(e) => handleParentChange(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {sortedGlOptions.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.code} — {g.name} {g.isControlAccount ? '(Control)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="sub-code" className="block text-xs font-semibold text-slate-700">
                    Subledger Code
                  </label>
                  <input
                    id="sub-code"
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="e.g. BNK-002"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="sub-name" className="block text-xs font-semibold text-slate-700">
                    Subledger Name
                  </label>
                  <input
                    id="sub-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Global IME Bank Balkhu Branch"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="sub-type" className="block text-xs font-semibold text-slate-700">
                    Category
                  </label>
                  <select
                    id="sub-type"
                    value={subledgerType}
                    onChange={(e) => setSubledgerType(e.target.value as SubledgerType)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {(Object.keys(SUBLEDGER_TYPE_LABELS) as SubledgerType[]).map((t) => (
                      <option key={t} value={t}>
                        {SUBLEDGER_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="sub-open" className="block text-xs font-semibold text-slate-700">
                    Opening Balance (Rs.)
                  </label>
                  <input
                    id="sub-open"
                    type="number"
                    min="0"
                    value={openingBalance}
                    onChange={(e) => setOpeningBalance(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="sub-side" className="block text-xs font-semibold text-slate-700">
                    Opening Side
                  </label>
                  <select
                    id="sub-side"
                    value={openingSide}
                    onChange={(e) => setOpeningSide(e.target.value as BalanceSide)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="debit">Debit (Dr)</option>
                    <option value="credit">Credit (Cr)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="sub-phone" className="block text-xs font-semibold text-slate-700">
                    Phone / Contact (Optional)
                  </label>
                  <input
                    id="sub-phone"
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="9851XXXXXX"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sub-pan" className="block text-xs font-semibold text-slate-700">
                    PAN / VAT Number (Optional)
                  </label>
                  <input
                    id="sub-pan"
                    type="text"
                    value={panVatNo}
                    onChange={(e) => setPanVatNo(e.target.value)}
                    placeholder="e.g. 609812345"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="sub-notes" className="block text-xs font-semibold text-slate-700">
                  Notes (Optional)
                </label>
                <input
                  id="sub-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Account number, branch, or credit terms"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                >
                  {submitting ? 'Saving...' : 'Create Subledger'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Subledger Statement Slide-Over Drawer */}
      {selectedSubledger && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <div className="font-mono text-xs font-bold text-[#15803D]">
                  {selectedSubledger.code} · GL {selectedSubledger.glAccountCode} {selectedSubledger.glAccountName}
                </div>
                <h3 className="mt-0.5 font-display text-lg font-bold text-slate-900">
                  {selectedSubledger.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Chronological Subledger Statement (Running Double-Entry Balance)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSubledger(null)}
                aria-label="Close statement drawer"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-5 py-2.5">
              <span className="text-xs text-slate-600">
                {statementLines.length} statement entries
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportStatement}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-5">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Voucher</th>
                    <th className="py-2 pr-3">Particulars</th>
                    <th className="py-2 px-2 text-right">Debit</th>
                    <th className="py-2 px-2 text-right">Credit</th>
                    <th className="py-2 pl-2 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {statementLines.map((line, idx) => (
                    <tr key={`${line.voucherNo}-${idx}`}>
                      <td className="py-2.5 pr-3 font-mono text-slate-600 whitespace-nowrap">
                        {line.date}
                      </td>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {line.voucherNo}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">
                        <div>{line.narration}</div>
                        {line.referenceNo && (
                          <div className="text-[10px] text-slate-400">Ref: {line.referenceNo}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap">
                        {line.debit > 0 ? formatNpr(line.debit) : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-[#15803D] tabular-nums whitespace-nowrap">
                        {line.credit > 0 ? formatNpr(line.credit) : '—'}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatNpr(line.runningBalance)}{' '}
                        <span className="text-[10px] font-semibold text-slate-500">
                          {line.runningSide === 'debit' ? 'Dr' : 'Cr'}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {statementLines.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-xs text-slate-500">
                        No voucher entries recorded against this subledger yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
