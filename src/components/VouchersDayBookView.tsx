import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Download,
  Eye,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Voucher, VoucherLine, VoucherType } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import { formatNpr, getTodayIso } from '../utils/mandiLogic';
import { buildCsv, downloadCsv, validateVoucherLines } from '../utils/accountingLogic';
import { getBusinessUnitLabel } from '../utils/karobarLogic';

interface VouchersDayBookViewProps {
  openNewVoucherSignal?: number;
}

const VOUCHER_TYPE_LABELS: Record<VoucherType, string> = {
  journal: 'Journal (JV)',
  receipt: 'Receipt (RV)',
  payment: 'Payment (PV)',
  contra: 'Contra (CV)',
  sales: 'Sales (SL)',
  purchase: 'Purchase (PUR)',
};

interface DraftLine {
  key: string;
  glAccountId: string;
  subledgerId: string;
  debit: string;
  credit: string;
  lineMemo: string;
}

function makeDraftLine(seedIdx: number, defaultGlId = ''): DraftLine {
  return {
    key: `ln-${Date.now()}-${seedIdx}-${Math.random().toString(36).slice(2, 6)}`,
    glAccountId: defaultGlId,
    subledgerId: '',
    debit: '',
    credit: '',
    lineMemo: '',
  };
}

export const VouchersDayBookView: React.FC<VouchersDayBookViewProps> = ({
  openNewVoucherSignal = 0,
}) => {
  const {
    glAccounts,
    subledgers,
    vouchers,
    settings,
    activeBusinessUnit,
    businessUnits,
    postVoucher,
    voidVoucher,
  } = useMandiStore();
  const [typeFilter, setTypeFilter] = useState<'all' | VoucherType>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [showNewModal, setShowNewModal] = useState(false);
  const [inspectVoucher, setInspectVoucher] = useState<Voucher | null>(null);

  const activeGls = useMemo(
    () => glAccounts.filter((g) => g.isActive).sort((a, b) => a.code.localeCompare(b.code)),
    [glAccounts]
  );

  // New Voucher Form State
  const [voucherType, setVoucherType] = useState<VoucherType>('journal');
  const [voucherDate, setVoucherDate] = useState(getTodayIso());
  const [referenceNo, setReferenceNo] = useState('');
  const [narration, setNarration] = useState('');
  const [draftLines, setDraftLines] = useState<DraftLine[]>(() => [
    makeDraftLine(1),
    makeDraftLine(2),
  ]);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (openNewVoucherSignal > 0) {
      setShowNewModal(true);
    }
  }, [openNewVoucherSignal]);

  const scopedVouchers = useMemo(() => {
    return vouchers.filter((v) => {
      if (activeBusinessUnit === 'all') return true;
      return (v.businessUnitId || 'wholesale') === activeBusinessUnit;
    });
  }, [vouchers, activeBusinessUnit]);

  const filteredVouchers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return scopedVouchers.filter((v) => {
      if (typeFilter !== 'all' && v.voucherType !== typeFilter) return false;
      if (!q) return true;
      return (
        v.voucherNo.toLowerCase().includes(q) ||
        v.narration.toLowerCase().includes(q) ||
        (v.referenceNo || '').toLowerCase().includes(q) ||
        v.lines.some(
          (l) =>
            l.glAccountName.toLowerCase().includes(q) ||
            (l.subledgerName || '').toLowerCase().includes(q)
        )
      );
    });
  }, [searchTerm, typeFilter, scopedVouchers]);

  const kpis = useMemo(() => {
    const posted = scopedVouchers.filter((v) => v.status !== 'void');
    const totalVolume = posted.reduce((s, v) => s + v.totalDebit, 0);
    const receiptsAndSales = posted
      .filter((v) => v.voucherType === 'receipt' || v.voucherType === 'sales')
      .reduce((s, v) => s + v.totalDebit, 0);
    const paymentsAndPurchases = posted
      .filter((v) => v.voucherType === 'payment' || v.voucherType === 'purchase')
      .reduce((s, v) => s + v.totalDebit, 0);
    return {
      postedCount: posted.length,
      totalVolume,
      receiptsAndSales,
      paymentsAndPurchases,
    };
  }, [scopedVouchers]);

  const builtVoucherLines: VoucherLine[] = useMemo(() => {
    return draftLines.map((row) => {
      const gl = glAccounts.find((g) => g.id === row.glAccountId);
      const sub = subledgers.find((s) => s.id === row.subledgerId);
      return {
        glAccountId: row.glAccountId,
        glAccountCode: gl?.code || '',
        glAccountName: gl?.name || '',
        subledgerId: sub?.id || undefined,
        subledgerName: sub?.name || undefined,
        debit: Number(row.debit) || 0,
        credit: Number(row.credit) || 0,
        lineMemo: row.lineMemo || undefined,
      };
    });
  }, [draftLines, glAccounts, subledgers]);

  const validation = useMemo(() => validateVoucherLines(builtVoucherLines), [builtVoucherLines]);

  const updateRow = (key: string, patch: Partial<DraftLine>) => {
    setDraftLines((prev) =>
      prev.map((r) => {
        if (r.key !== key) return r;
        const next = { ...r, ...patch };
        if (patch.glAccountId !== undefined && patch.glAccountId !== r.glAccountId) {
          next.subledgerId = '';
        }
        if (patch.debit !== undefined && Number(patch.debit) > 0) {
          next.credit = '';
        }
        if (patch.credit !== undefined && Number(patch.credit) > 0) {
          next.debit = '';
        }
        return next;
      })
    );
  };

  const addLine = () => {
    if (draftLines.length >= 20) return;
    setDraftLines((prev) => [...prev, makeDraftLine(prev.length + 1)]);
  };

  const removeLine = (key: string) => {
    if (draftLines.length <= 2) return;
    setDraftLines((prev) => prev.filter((r) => r.key !== key));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!narration.trim()) {
      setFormError('Please enter a clear narration explaining this accounting voucher.');
      return;
    }
    if (!validation.valid) {
      setFormError(validation.error || 'Voucher is not balanced.');
      return;
    }
    setSubmitting(true);
    try {
      await postVoucher({
        voucherType,
        voucherDate,
        businessUnitId: activeBusinessUnit !== 'all' ? activeBusinessUnit : 'shared',
        narration,
        referenceNo,
        lines: builtVoucherLines,
      });
      setNarration('');
      setReferenceNo('');
      setDraftLines([makeDraftLine(1), makeDraftLine(2)]);
      setShowNewModal(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to post voucher.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportDayBook = () => {
    const csv = buildCsv(
      ['Date', 'Voucher No', 'Type', 'Status', 'Reference', 'Narration', 'Total Debit (NPR)', 'Total Credit (NPR)'],
      filteredVouchers.map((v) => [
        v.voucherDate,
        v.voucherNo,
        VOUCHER_TYPE_LABELS[v.voucherType],
        v.status,
        v.referenceNo || '',
        v.narration,
        v.totalDebit,
        v.totalCredit,
      ])
    );
    downloadCsv('vyaparkhata-daybook-vouchers.csv', csv);
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Posted Vouchers
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {kpis.postedCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">Double-entry balanced entries</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Day Book Turnover
          </div>
          <div className="mt-1.5 font-mono text-xl font-bold text-slate-900 tabular-nums sm:text-2xl">
            {formatNpr(kpis.totalVolume)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Total Debits = Total Credits</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Sales & Receipts
          </div>
          <div className="mt-1.5 font-mono text-xl font-bold text-[#15803D] tabular-nums sm:text-2xl">
            {formatNpr(kpis.receiptsAndSales)}
          </div>
          <div className="mt-1 text-xs text-slate-500">SL + RV inflow vouchers</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Purchases & Payments
          </div>
          <div className="mt-1.5 font-mono text-xl font-bold text-slate-900 tabular-nums sm:text-2xl">
            {formatNpr(kpis.paymentsAndPurchases)}
          </div>
          <div className="mt-1 text-xs text-slate-500">PUR + PV outflow vouchers</div>
        </div>
      </div>

      {/* Filters & Actions */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'journal', 'receipt', 'payment', 'contra', 'sales', 'purchase'] as const).map(
            (t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  typeFilter === t
                    ? 'bg-[#0D241C] text-white'
                    : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                {t === 'all' ? 'All Vouchers' : VOUCHER_TYPE_LABELS[t]}
              </button>
            )
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search voucher #, narration, GL..."
              aria-label="Search vouchers"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs sm:w-56"
            />
          </div>
          <button
            type="button"
            onClick={handleExportDayBook}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[38px]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Day Book Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Voucher #</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Narration & Account Legs</th>
                <th className="px-4 py-3 text-right">Amount (Dr = Cr)</th>
                <th className="px-4 py-3 text-right">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredVouchers.map((v) => (
                <tr key={v.id} className={`hover:bg-slate-50/80 ${v.status === 'void' ? 'opacity-55 line-through' : ''}`}>
                  <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">
                    {v.voucherDate}
                  </td>
                  <td className="px-4 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                    {v.voucherNo}
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-700 whitespace-nowrap">
                    <div>{VOUCHER_TYPE_LABELS[v.voucherType]}</div>
                    <div className="text-[11px] font-normal text-slate-500">
                      {getBusinessUnitLabel(v.businessUnitId || 'wholesale', businessUnits)}
                      {v.sourceType && v.sourceType !== 'manual' ? ' · Auto' : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{v.narration}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {v.lines
                        .slice(0, 3)
                        .map(
                          (l) =>
                            `${l.debit > 0 ? 'Dr' : 'Cr'} ${l.glAccountCode} ${l.subledgerName || l.glAccountName}`
                        )
                        .join(' · ')}
                      {v.lines.length > 3 ? ` (+${v.lines.length - 3} more)` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                    {formatNpr(v.totalDebit)}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <span
                      className={`text-xs font-semibold capitalize ${
                        v.status === 'posted' ? 'text-[#15803D]' : 'text-red-700'
                      }`}
                    >
                      {v.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setInspectVoucher(v)}
                      className="inline-flex items-center gap-1 font-semibold text-[#15803D] hover:underline"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Inspect</span>
                    </button>
                  </td>
                </tr>
              ))}
              {filteredVouchers.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">
                    No accounting vouchers match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* New Double-Entry Voucher Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 sm:p-4 backdrop-blur-xs">
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Post Double-Entry Accounting Voucher
                </h3>
                <p className="text-xs text-slate-500">
                  Journal (JV), Receipt (RV), Payment (PV), or Contra (CV) — Total Debit must equal Total Credit
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                aria-label="Close new voucher modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                {formError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                    {formError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="vch-type" className="block text-xs font-semibold text-slate-700">
                      Voucher Type
                    </label>
                    <select
                      id="vch-type"
                      value={voucherType}
                      onChange={(e) => setVoucherType(e.target.value as VoucherType)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="journal">Journal Voucher (JV)</option>
                      <option value="receipt">Receipt Voucher (RV)</option>
                      <option value="payment">Payment Voucher (PV)</option>
                      <option value="contra">Contra Voucher (CV)</option>
                      <option value="sales">Sales Voucher (SL)</option>
                      <option value="purchase">Purchase Voucher (PUR)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="vch-date" className="block text-xs font-semibold text-slate-700">
                      Voucher Date
                    </label>
                    <input
                      id="vch-date"
                      type="date"
                      required
                      value={voucherDate}
                      onChange={(e) => setVoucherDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="vch-ref" className="block text-xs font-semibold text-slate-700">
                      Reference / Cheque / Bill #
                    </label>
                    <input
                      id="vch-ref"
                      type="text"
                      value={referenceNo}
                      onChange={(e) => setReferenceNo(e.target.value)}
                      placeholder="e.g. CHQ-4410 / BIL-22"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="vch-narration" className="block text-xs font-semibold text-slate-700">
                    Narration / Particulars
                  </label>
                  <input
                    id="vch-narration"
                    type="text"
                    required
                    value={narration}
                    onChange={(e) => setNarration(e.target.value)}
                    placeholder="e.g. Godown electricity & labor advance paid from counter Nagad"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                {/* Multi-Line Dr / Cr Entry Table */}
                <div className="rounded-lg border border-slate-200">
                  <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3.5 py-2">
                    <span className="text-xs font-bold text-slate-800">
                      Accounting Lines ({draftLines.length})
                    </span>
                    <button
                      type="button"
                      onClick={addLine}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] hover:underline"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Line</span>
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {draftLines.map((row, idx) => {
                      const childSubledgers = subledgers.filter(
                        (s) => s.glAccountId === row.glAccountId && s.isActive
                      );
                      return (
                        <div
                          key={row.key}
                          className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-12 sm:items-end"
                        >
                          <div className="sm:col-span-4">
                            <label
                              htmlFor={`line-gl-${idx}`}
                              className="block text-[11px] font-semibold text-slate-600"
                            >
                              Line {idx + 1} · GL Account
                            </label>
                            <select
                              id={`line-gl-${idx}`}
                              required
                              value={row.glAccountId}
                              onChange={(e) => updateRow(row.key, { glAccountId: e.target.value })}
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                            >
                              <option value="">Select GL Account...</option>
                              {activeGls.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.code} — {g.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-3">
                            <label
                              htmlFor={`line-sub-${idx}`}
                              className="block text-[11px] font-semibold text-slate-600"
                            >
                              Subledger {childSubledgers.length > 0 ? '(Optional)' : '(None)'}
                            </label>
                            <select
                              id={`line-sub-${idx}`}
                              value={row.subledgerId}
                              disabled={childSubledgers.length === 0}
                              onChange={(e) => updateRow(row.key, { subledgerId: e.target.value })}
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:bg-slate-50 disabled:text-slate-400"
                            >
                              <option value="">
                                {childSubledgers.length > 0 ? 'Select Subledger...' : 'N/A'}
                              </option>
                              {childSubledgers.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.code} — {s.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="grid grid-cols-2 gap-2 sm:col-span-4">
                            <div>
                              <label
                                htmlFor={`line-dr-${idx}`}
                                className="block text-[11px] font-semibold text-slate-600"
                              >
                                Debit (Rs.)
                              </label>
                              <input
                                id={`line-dr-${idx}`}
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.debit}
                                onChange={(e) => updateRow(row.key, { debit: e.target.value })}
                                placeholder="0"
                                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs tabular-nums"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor={`line-cr-${idx}`}
                                className="block text-[11px] font-semibold text-slate-600"
                              >
                                Credit (Rs.)
                              </label>
                              <input
                                id={`line-cr-${idx}`}
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.credit}
                                onChange={(e) => updateRow(row.key, { credit: e.target.value })}
                                placeholder="0"
                                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs tabular-nums"
                              />
                            </div>
                          </div>

                          <div className="flex justify-end sm:col-span-1">
                            <button
                              type="button"
                              disabled={draftLines.length <= 2}
                              onClick={() => removeLine(row.key)}
                              aria-label={`Remove line ${idx + 1}`}
                              className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Live Double-Entry Balance Check Bar */}
                <div
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
                    validation.valid
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                      : 'border-amber-200 bg-amber-50/70 text-amber-900'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {validation.valid ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-[#15803D]" />
                        <span>Balanced Double-Entry — Ready to Post</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-4 w-4 text-amber-700" />
                        <span>
                          {validation.difference > 0
                            ? `Out of Balance by ${formatNpr(validation.difference)}`
                            : validation.error || 'Complete at least 2 balanced lines'}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-4 font-mono tabular-nums">
                    <span>
                      Total Dr: <strong>{formatNpr(validation.totalDebit)}</strong>
                    </span>
                    <span>
                      Total Cr: <strong>{formatNpr(validation.totalCredit)}</strong>
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !validation.valid}
                  className="rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? 'Posting...' : 'Post Balanced Voucher'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inspect / Printable Voucher Modal */}
      {inspectVoucher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <div className="font-mono text-xs font-bold text-[#15803D]">
                  {inspectVoucher.voucherNo} · {VOUCHER_TYPE_LABELS[inspectVoucher.voucherType]}
                </div>
                <h3 className="mt-0.5 font-display text-base font-bold text-slate-900">
                  {settings.firmName}
                </h3>
                <p className="text-xs text-slate-500">
                  Date: {inspectVoucher.voucherDate}
                  {inspectVoucher.referenceNo ? ` · Ref: ${inspectVoucher.referenceNo}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectVoucher(null)}
                aria-label="Close voucher detail modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                <strong className="font-semibold text-slate-900">Narration:</strong>{' '}
                {inspectVoucher.narration}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-2 pr-3">GL Account</th>
                      <th className="py-2 pr-3">Subledger</th>
                      <th className="py-2 px-2 text-right">Debit (Rs.)</th>
                      <th className="py-2 pl-2 text-right">Credit (Rs.)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {inspectVoucher.lines.map((line, i) => (
                      <tr key={i}>
                        <td className="py-2.5 pr-3">
                          <span className="font-mono font-bold text-slate-900">
                            {line.glAccountCode}
                          </span>{' '}
                          <span className="text-slate-800">{line.glAccountName}</span>
                          {line.lineMemo && (
                            <div className="text-[11px] text-slate-500">{line.lineMemo}</div>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">
                          {line.subledgerName || '—'}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {line.debit > 0 ? formatNpr(line.debit) : '—'}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono font-semibold text-[#15803D] tabular-nums whitespace-nowrap">
                          {line.credit > 0 ? formatNpr(line.credit) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 font-mono font-bold text-slate-900">
                      <td colSpan={2} className="py-2.5 pr-3">
                        Voucher Total
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums">
                        {formatNpr(inspectVoucher.totalDebit)}
                      </td>
                      <td className="py-2.5 pl-2 text-right tabular-nums">
                        {formatNpr(inspectVoucher.totalCredit)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                <div>
                  {inspectVoucher.status === 'posted' && (
                    <button
                      type="button"
                      onClick={() => {
                        void voidVoucher(inspectVoucher.id);
                        setInspectVoucher({ ...inspectVoucher, status: 'void' });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      <span>Void Voucher</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Print Voucher</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectVoucher(null)}
                    className="rounded-lg bg-[#0D241C] px-4 py-2 text-xs font-semibold text-white"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
