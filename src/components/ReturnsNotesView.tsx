import React, { useEffect, useMemo, useState } from 'react';
import { Plus, RotateCcw, X } from 'lucide-react';
import { useMandiStore } from '../context/MandiStoreContext';
import { formatNpr, getTodayIso } from '../utils/mandiLogic';
import { getBusinessUnitLabel, inferBusinessUnitId } from '../utils/karobarLogic';

interface ReturnsNotesViewProps {
  openNewReturnSignal?: number;
}

export const ReturnsNotesView: React.FC<ReturnsNotesViewProps> = ({ openNewReturnSignal = 0 }) => {
  const {
    returnNotes,
    sellers,
    mandiRates,
    settings,
    activeBusinessUnit,
    businessUnits,
    createReturnNote,
  } = useMandiStore();

  const [tab, setTab] = useState<'all' | 'sales_return' | 'purchase_return'>('all');
  const [showNewModal, setShowNewModal] = useState(false);

  // New Return Note Form State
  const [noteType, setNoteType] = useState<'sales_return' | 'purchase_return'>('sales_return');
  const [noteDate, setNoteDate] = useState(getTodayIso());
  const [unitId, setUnitId] = useState<string>(
    activeBusinessUnit !== 'all' ? activeBusinessUnit : 'stationery'
  );
  const [partyId, setPartyId] = useState<string>(sellers[0]?.id || '');
  const [gradeId, setGradeId] = useState<string>(mandiRates[0]?.gradeId || '');
  const [quantity, setQuantity] = useState('2');
  const [unitRate, setUnitRate] = useState(String(mandiRates[0]?.ratePerBora || 0));
  const [vatEnabled, setVatEnabled] = useState(false);
  const [refInvoice, setRefInvoice] = useState('');
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (openNewReturnSignal > 0) {
      if (activeBusinessUnit !== 'all') setUnitId(activeBusinessUnit);
      setShowNewModal(true);
    }
  }, [openNewReturnSignal, activeBusinessUnit]);

  const scopedNotes = useMemo(() => {
    return returnNotes.filter((n) => {
      if (activeBusinessUnit !== 'all' && n.businessUnitId !== activeBusinessUnit) return false;
      if (tab !== 'all' && n.noteType !== tab) return false;
      return true;
    });
  }, [returnNotes, activeBusinessUnit, tab]);

  const salesRetTotal = returnNotes
    .filter((n) => n.noteType === 'sales_return' && (activeBusinessUnit === 'all' || n.businessUnitId === activeBusinessUnit))
    .reduce((s, n) => s + n.totalAmount, 0);
  const purchaseRetTotal = returnNotes
    .filter((n) => n.noteType === 'purchase_return' && (activeBusinessUnit === 'all' || n.businessUnitId === activeBusinessUnit))
    .reduce((s, n) => s + n.totalAmount, 0);
  const totalVatReversed = scopedNotes.reduce((s, n) => s + n.vatAmount, 0);

  const defaultVatRate = settings.defaultVatRate ?? 13;
  const previewSubtotal = Math.max(0, (Number(quantity) || 0) * (Number(unitRate) || 0));
  const previewVat = vatEnabled ? Math.round((previewSubtotal * defaultVatRate) / 100) : 0;
  const previewTotal = previewSubtotal + previewVat;

  const eligibleParties = useMemo(() => {
    if (noteType === 'sales_return') {
      const custs = sellers.filter((s) => (s.partyType || 'customer') === 'customer');
      return custs.length > 0 ? custs : sellers;
    }
    const sups = sellers.filter((s) => s.partyType === 'supplier');
    return sups.length > 0 ? sups : sellers;
  }, [sellers, noteType]);

  const handleItemChange = (nextGradeId: string) => {
    setGradeId(nextGradeId);
    const matched = mandiRates.find((r) => r.gradeId === nextGradeId);
    if (matched) {
      setUnitRate(String(matched.ratePerBora));
      setUnitId(inferBusinessUnitId(matched.businessUnitId, `${matched.gradeName} ${matched.nepalLabel}`));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const targetPartyId = partyId || eligibleParties[0]?.id;
    const targetGradeId = gradeId || mandiRates[0]?.gradeId;
    if (!targetPartyId || !targetGradeId) {
      setFormError('Select a Party and Product Item.');
      return;
    }
    if (Number(quantity) <= 0 || Number(unitRate) <= 0 || !reason.trim()) {
      setFormError('Enter valid Quantity, Rate, and Return Reason.');
      return;
    }
    setSubmitting(true);
    try {
      await createReturnNote({
        noteType,
        noteDate,
        businessUnitId: unitId,
        partyId: targetPartyId,
        referenceInvoiceNo: refInvoice.trim() || undefined,
        gradeId: targetGradeId,
        quantity: Number(quantity),
        unitRate: Number(unitRate),
        vatEnabled,
        reason: reason.trim(),
      });
      setReason('');
      setRefInvoice('');
      setShowNewModal(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save return note.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Sales Returns (Credit Notes)</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {formatNpr(salesRetTotal)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Restores stock &amp; credits customer Khata</div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Purchase Returns (Debit Notes)</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {formatNpr(purchaseRetTotal)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Deducts stock &amp; adjusts supplier payable</div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">13% VAT Reversed</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-[#15803D] tabular-nums">
              {formatNpr(totalVatReversed)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Auto-adjusted in Nepal VAT Register &amp; GL</div>
          </div>
        </div>
      </section>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          {(
            [
              ['all', `All Notes (${returnNotes.length})`],
              ['sales_return', 'Sales Returns (Credit Note)'],
              ['purchase_return', 'Purchase Returns (Debit Note)'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setTab(val)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap min-h-[34px] ${
                tab === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            if (activeBusinessUnit !== 'all') setUnitId(activeBusinessUnit);
            setShowNewModal(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] min-h-[38px]"
        >
          <Plus className="h-4 w-4" />
          <span>Issue Credit / Debit Note</span>
        </button>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Note # &amp; Date</th>
                <th className="px-4 py-3">Type &amp; Unit</th>
                <th className="px-4 py-3">Party &amp; Reference</th>
                <th className="px-4 py-3">Returned Item</th>
                <th className="px-4 py-3 text-right">Subtotal + VAT</th>
                <th className="px-4 py-3 text-right">Total Adjusted</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {scopedNotes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                    No Sales Return (Credit Note) or Purchase Return (Debit Note) entries yet.
                  </td>
                </tr>
              ) : (
                scopedNotes.map((rn) => (
                  <tr key={rn.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-900">{rn.noteNo}</div>
                      <div className="font-mono text-[11px] text-slate-500">{rn.noteDate}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div
                        className={`font-semibold ${
                          rn.noteType === 'sales_return' ? 'text-amber-700' : 'text-[#15803D]'
                        }`}
                      >
                        {rn.noteType === 'sales_return' ? 'Credit Note (Sales Return)' : 'Debit Note (Purchase Return)'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {getBusinessUnitLabel(rn.businessUnitId, businessUnits)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{rn.partyName}</div>
                      <div className="text-[11px] text-slate-500">
                        {rn.referenceInvoiceNo ? `Ref ${rn.referenceInvoiceNo} · ` : ''}
                        {rn.reason}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800">{rn.gradeName}</div>
                      <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {rn.quantity} Units × {formatNpr(rn.unitRate)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-700">{formatNpr(rn.subtotal)}</div>
                      <div className="text-[11px] text-slate-500">
                        {rn.vatAmount > 0 ? `VAT ${formatNpr(rn.vatAmount)}` : 'No VAT'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatNpr(rn.totalAmount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: New Return Note */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <RotateCcw className="h-4 w-4 text-[#15803D]" />
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Issue Sales / Purchase Return Note
                  </h3>
                  <p className="text-xs text-slate-500">
                    Adjusts inventory stock, party Khata &amp; auto-posts reversing GL voucher
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                aria-label="Close return note modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-5">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="ret-type" className="block text-xs font-semibold text-slate-700">
                    Return Note Type
                  </label>
                  <select
                    id="ret-type"
                    value={noteType}
                    onChange={(e) => {
                      const next = e.target.value as 'sales_return' | 'purchase_return';
                      setNoteType(next);
                      setPartyId('');
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="sales_return">Sales Return (Credit Note)</option>
                    <option value="purchase_return">Purchase Return (Debit Note)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="ret-unit" className="block text-xs font-semibold text-slate-700">
                    Karobar Unit
                  </label>
                  <select
                    id="ret-unit"
                    value={unitId}
                    onChange={(e) => setUnitId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {businessUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="ret-party" className="block text-xs font-semibold text-slate-700">
                    {noteType === 'sales_return' ? 'Customer Party' : 'Supplier Party'}
                  </label>
                  <select
                    id="ret-party"
                    value={partyId || eligibleParties[0]?.id || ''}
                    onChange={(e) => setPartyId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {eligibleParties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.shopName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="ret-date" className="block text-xs font-semibold text-slate-700">
                    Return Date
                  </label>
                  <input
                    id="ret-date"
                    type="date"
                    required
                    value={noteDate}
                    onChange={(e) => setNoteDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ret-item" className="block text-xs font-semibold text-slate-700">
                  Product / Catalog Item
                </label>
                <select
                  id="ret-item"
                  value={gradeId}
                  onChange={(e) => handleItemChange(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {mandiRates.map((r) => (
                    <option key={r.gradeId} value={r.gradeId}>
                      {r.gradeName} (Stock: {r.availableBoras})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="ret-qty" className="block text-xs font-semibold text-slate-700">
                    Returned Qty
                  </label>
                  <input
                    id="ret-qty"
                    type="number"
                    min="1"
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="ret-rate" className="block text-xs font-semibold text-slate-700">
                    Unit Rate (Rs.)
                  </label>
                  <input
                    id="ret-rate"
                    type="number"
                    min="1"
                    required
                    value={unitRate}
                    onChange={(e) => setUnitRate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label htmlFor="ret-ref" className="block text-xs font-semibold text-slate-700">
                    Original Bill #
                  </label>
                  <input
                    id="ret-ref"
                    type="text"
                    value={refInvoice}
                    onChange={(e) => setRefInvoice(e.target.value)}
                    placeholder="e.g. VK-2026-0820"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={vatEnabled}
                  onChange={(e) => setVatEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-[#15803D]"
                />
                <span>Reverse {defaultVatRate}% Nepal VAT on this Return Note</span>
              </label>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1">
                <div className="flex justify-between text-slate-600">
                  <span>Return Subtotal</span>
                  <span className="font-mono tabular-nums">{formatNpr(previewSubtotal)}</span>
                </div>
                {vatEnabled && (
                  <div className="flex justify-between text-slate-600">
                    <span>Reversed VAT ({defaultVatRate}%)</span>
                    <span className="font-mono tabular-nums">{formatNpr(previewVat)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-slate-900">
                  <span>Total Note Adjustment</span>
                  <span className="font-mono tabular-nums">{formatNpr(previewTotal)}</span>
                </div>
              </div>

              <div>
                <label htmlFor="ret-reason" className="block text-xs font-semibold text-slate-700">
                  Return Reason
                </label>
                <input
                  id="ret-reason"
                  type="text"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Torn covers / excess quantity returned by school"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#15803D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                >
                  {submitting ? 'Posting...' : 'Issue Note & Auto-Post GL'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
