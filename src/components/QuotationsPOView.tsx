import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, CheckCircle2, FileText, Plus, Trash2, X, XCircle } from 'lucide-react';
import { useMandiStore } from '../context/MandiStoreContext';
import { formatNpr, getTodayIso } from '../utils/mandiLogic';
import { addDaysIso } from '../utils/karobarLogic';
import { computeQuotationTotals } from '../utils/enterpriseLogic';

interface QuotationsPOViewProps {
  openCreateSignal?: number;
}

interface DraftRow {
  gradeId: string;
  qty: number;
  unitRate: number;
  discount: number;
}

export const QuotationsPOView: React.FC<QuotationsPOViewProps> = ({ openCreateSignal = 0 }) => {
  const {
    quotations,
    sellers,
    mandiRates,
    businessUnits,
    activeBusinessUnit,
    settings,
    createQuotation,
    updateQuotationStatus,
    convertQuotationToSalesBill,
    showToast,
  } = useMandiStore();

  const [typeFilter, setTypeFilter] = useState<'all' | 'quotation' | 'purchase_order'>('all');
  const [showModal, setShowModal] = useState(false);
  const [docType, setDocType] = useState<'quotation' | 'purchase_order'>('quotation');
  const [unitId, setUnitId] = useState(
    activeBusinessUnit !== 'all' ? activeBusinessUnit : businessUnits[0]?.id || 'wholesale'
  );
  const [partyId, setPartyId] = useState('');
  const [issueDate, setIssueDate] = useState(getTodayIso());
  const [validUntil, setValidUntil] = useState(addDaysIso(getTodayIso(), 15));
  const [vatEnabled, setVatEnabled] = useState(false);
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<DraftRow[]>([
    { gradeId: '', qty: 1, unitRate: 0, discount: 0 },
  ]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [convertingId, setConvertingId] = useState<string | null>(null);

  useEffect(() => {
    if (openCreateSignal > 0) {
      setShowModal(true);
    }
  }, [openCreateSignal]);

  const filtered = useMemo(() => {
    return quotations.filter((q) => {
      if (activeBusinessUnit !== 'all' && q.businessUnitId !== activeBusinessUnit) return false;
      if (typeFilter !== 'all' && q.docType !== typeFilter) return false;
      return true;
    });
  }, [activeBusinessUnit, quotations, typeFilter]);

  const metrics = useMemo(() => {
    const openQuotes = filtered.filter((q) => q.docType === 'quotation' && q.status !== 'cancelled' && q.status !== 'converted');
    const openPOs = filtered.filter((q) => q.docType === 'purchase_order' && q.status !== 'cancelled' && q.status !== 'converted');
    const convertedCount = filtered.filter((q) => q.status === 'converted').length;
    return {
      openQuotesTotal: openQuotes.reduce((s, q) => s + q.totalAmount, 0),
      openQuotesCount: openQuotes.length,
      openPOsTotal: openPOs.reduce((s, q) => s + q.totalAmount, 0),
      openPOsCount: openPOs.length,
      convertedCount,
    };
  }, [filtered]);

  const draftTotals = useMemo(
    () => computeQuotationTotals(rows, vatEnabled, settings.defaultVatRate ?? 13),
    [rows, settings.defaultVatRate, vatEnabled]
  );

  const handleSelectItem = (idx: number, gradeId: string) => {
    const rate = mandiRates.find((r) => r.gradeId === gradeId);
    setRows((prev) =>
      prev.map((r, i) =>
        i === idx ? { ...r, gradeId, unitRate: rate ? rate.ratePerBora : r.unitRate } : r
      )
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const validRows = rows.filter((r) => r.gradeId && r.qty > 0 && r.unitRate > 0);
    if (!partyId) {
      setErrorMsg('Please select a customer or supplier party.');
      return;
    }
    if (validRows.length === 0) {
      setErrorMsg('Add at least one catalog item with valid quantity and rate.');
      return;
    }

    setSubmitting(true);
    try {
      await createQuotation({
        docType,
        businessUnitId: unitId,
        partyId,
        issueDate,
        validUntil,
        lineItems: validRows.map((r) => {
          const item = mandiRates.find((m) => m.gradeId === r.gradeId);
          return {
            gradeId: r.gradeId,
            gradeName: item?.gradeName || r.gradeId,
            piecesPerUnit: item?.piecesPerBora || 1,
            qty: r.qty,
            unitRate: r.unitRate,
            discount: r.discount,
          };
        }),
        vatEnabled,
        notes,
      });
      setShowModal(false);
      setNotes('');
      setRows([{ gradeId: '', qty: 1, unitRate: 0, discount: 0 }]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create document.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConvert = async (quoteId: string, totalAmount: number) => {
    setConvertingId(quoteId);
    try {
      const bill = await convertQuotationToSalesBill(quoteId, totalAmount);
      showToast(`Converted cleanly into Sales Bill ${bill.invoiceNo}!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Conversion failed.', 'warning');
    } finally {
      setConvertingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Open Sales Quotations
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {formatNpr(metrics.openQuotesTotal)}
          </div>
          <div className="mt-1 text-xs text-slate-500">{metrics.openQuotesCount} active estimates</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Open Purchase Orders (PO)
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {formatNpr(metrics.openPOsTotal)}
          </div>
          <div className="mt-1 text-xs text-slate-500">{metrics.openPOsCount} supplier orders</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Converted to Bills
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#15803D]">
            {metrics.convertedCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">1-click quote-to-invoice tracking</div>
        </div>
      </div>

      {/* Filter & Register Table */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#15803D]" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Quotations &amp; Purchase Orders Register
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
              {(['all', 'quotation', 'purchase_order'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`rounded-md px-3 py-1.5 transition-colors ${
                    typeFilter === t ? 'bg-[#0D241C] text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t === 'all' ? 'All' : t === 'quotation' ? 'Quotations' : 'Purchase Orders'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] min-h-[38px]"
            >
              <Plus className="h-4 w-4" />
              <span>New Quote / PO</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Doc No &amp; Type</th>
                <th className="px-4 py-3">Party</th>
                <th className="px-4 py-3">Issue / Valid Until</th>
                <th className="px-4 py-3 text-right">Total (NPR)</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    No quotations or purchase orders created yet. Click <strong>New Quote / PO</strong> to issue your first estimate or supplier PO.
                  </td>
                </tr>
              ) : (
                filtered.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-mono font-bold text-slate-900">{q.docNo}</div>
                      <div className="text-[11px] text-slate-500">
                        {q.docType === 'quotation' ? 'Sales Quotation' : 'Purchase Order'} · {q.lineItems.length} item(s)
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">{q.partyName}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">
                      <div>{q.issueDate}</div>
                      <div className="text-[11px] text-slate-400">Valid: {q.validUntil}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-slate-900">
                      {formatNpr(q.totalAmount)}
                      {q.vatEnabled && (
                        <div className="text-[10px] font-normal text-slate-500">
                          Incl. VAT {formatNpr(q.vatAmount)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${
                          q.status === 'converted'
                            ? 'bg-emerald-50 text-emerald-700'
                            : q.status === 'accepted'
                              ? 'bg-sky-50 text-sky-700'
                              : q.status === 'cancelled'
                                ? 'bg-red-50 text-red-700'
                                : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {q.status}
                        {q.convertedRefNo ? ` (${q.convertedRefNo})` : ''}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {q.docType === 'quotation' && q.status !== 'converted' && q.status !== 'cancelled' && (
                          <button
                            type="button"
                            disabled={convertingId === q.id}
                            onClick={() => void handleConvert(q.id, q.totalAmount)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#15803D] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#166534] disabled:opacity-50"
                          >
                            <ArrowRightLeft className="h-3 w-3" />
                            <span>{convertingId === q.id ? 'Converting...' : 'Convert to Bill'}</span>
                          </button>
                        )}
                        {q.status === 'sent' && (
                          <button
                            type="button"
                            onClick={() => void updateQuotationStatus(q.id, 'accepted')}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                            <span>Accept</span>
                          </button>
                        )}
                        {q.status !== 'converted' && q.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => void updateQuotationStatus(q.id, 'cancelled')}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-red-50 hover:text-red-700"
                          >
                            <XCircle className="h-3 w-3" />
                            <span>Cancel</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Create Quotation / PO Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="font-display text-base font-bold text-slate-900">
                Create Quotation / Purchase Order
              </h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-5">
              {errorMsg && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="qtn-type" className="block text-xs font-semibold text-slate-700">
                    Document Type
                  </label>
                  <select
                    id="qtn-type"
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as 'quotation' | 'purchase_order')}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="quotation">Sales Quotation / Estimate</option>
                    <option value="purchase_order">Supplier Purchase Order (PO)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="qtn-unit" className="block text-xs font-semibold text-slate-700">
                    Karobar Unit
                  </label>
                  <select
                    id="qtn-unit"
                    value={unitId}
                    onChange={(e) => setUnitId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {businessUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="qtn-party" className="block text-xs font-semibold text-slate-700">
                    Party (Customer / Supplier)
                  </label>
                  <select
                    id="qtn-party"
                    required
                    value={partyId}
                    onChange={(e) => setPartyId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Select party...</option>
                    {sellers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.shopName} ({s.partyType || 'customer'})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="qtn-date" className="block text-xs font-semibold text-slate-700">
                      Issue Date
                    </label>
                    <input
                      id="qtn-date"
                      type="date"
                      required
                      value={issueDate}
                      onChange={(e) => setIssueDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="qtn-valid" className="block text-xs font-semibold text-slate-700">
                      Valid Until
                    </label>
                    <input
                      id="qtn-valid"
                      type="date"
                      required
                      value={validUntil}
                      onChange={(e) => setValidUntil(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">Line Items</span>
                  <button
                    type="button"
                    onClick={() =>
                      setRows((prev) => [...prev, { gradeId: '', qty: 1, unitRate: 0, discount: 0 }])
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add Line</span>
                  </button>
                </div>

                {rows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      aria-label={`Item ${idx + 1}`}
                      value={row.gradeId}
                      onChange={(e) => handleSelectItem(idx, e.target.value)}
                      className="col-span-5 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value="">Select item...</option>
                      {mandiRates.map((m) => (
                        <option key={m.gradeId} value={m.gradeId}>
                          {m.gradeName}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      aria-label={`Quantity ${idx + 1}`}
                      value={row.qty}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, qty: Number(e.target.value) } : r))
                        )
                      }
                      placeholder="Qty"
                      className="col-span-2 rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
                    />
                    <input
                      type="number"
                      min={1}
                      aria-label={`Rate ${idx + 1}`}
                      value={row.unitRate}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, unitRate: Number(e.target.value) } : r))
                        )
                      }
                      placeholder="Rate"
                      className="col-span-2 rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      aria-label={`Discount ${idx + 1}`}
                      value={row.discount}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, discount: Number(e.target.value) } : r))
                        )
                      }
                      placeholder="Disc"
                      className="col-span-2 rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
                    />
                    <button
                      type="button"
                      aria-label={`Remove line ${idx + 1}`}
                      disabled={rows.length === 1}
                      onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                      className="col-span-1 flex justify-center text-slate-400 hover:text-red-600 disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-xs">
                  <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={vatEnabled}
                      onChange={(e) => setVatEnabled(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#15803D]"
                    />
                    <span>Apply {settings.defaultVatRate ?? 13}% Nepal VAT</span>
                  </label>
                  <div className="font-mono font-bold text-slate-900">
                    Subtotal: {formatNpr(draftTotals.subtotal)} · VAT: {formatNpr(draftTotals.vatAmount)} ·{' '}
                    <span className="text-[#15803D]">Total: {formatNpr(draftTotals.totalAmount)}</span>
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="qtn-notes" className="block text-xs font-semibold text-slate-700">
                  Terms / Notes
                </label>
                <input
                  id="qtn-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Delivery schedule, payment terms, or remarks"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#15803D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                >
                  {submitting ? 'Saving...' : 'Save Document'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
