import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, CreditCard, Landmark, Plus, X, XCircle } from 'lucide-react';
import { useMandiStore } from '../context/MandiStoreContext';
import { formatNpr, getTodayIso } from '../utils/mandiLogic';
import { computeChequeMetrics } from '../utils/enterpriseLogic';

interface ChequesPDCViewProps {
  openCreateSignal?: number;
}

export const ChequesPDCView: React.FC<ChequesPDCViewProps> = ({ openCreateSignal = 0 }) => {
  const {
    cheques,
    sellers,
    businessUnits,
    activeBusinessUnit,
    addCheque,
    updateChequeStatus,
  } = useMandiStore();

  const [dirFilter, setDirFilter] = useState<'all' | 'received' | 'issued'>('all');
  const [showModal, setShowModal] = useState(false);
  const [direction, setDirection] = useState<'received' | 'issued'>('received');
  const [unitId, setUnitId] = useState(
    activeBusinessUnit !== 'all' ? activeBusinessUnit : businessUnits[0]?.id || 'wholesale'
  );
  const [partyId, setPartyId] = useState('');
  const [chequeNo, setChequeNo] = useState('');
  const [bankName, setBankName] = useState('');
  const [chequeDate, setChequeDate] = useState(getTodayIso());
  const [amount, setAmount] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (openCreateSignal > 0) setShowModal(true);
  }, [openCreateSignal]);

  const today = getTodayIso();

  const filtered = useMemo(() => {
    return cheques.filter((c) => {
      if (activeBusinessUnit !== 'all' && c.businessUnitId !== activeBusinessUnit) return false;
      if (dirFilter !== 'all' && c.direction !== dirFilter) return false;
      return true;
    });
  }, [activeBusinessUnit, cheques, dirFilter]);

  const metrics = useMemo(() => computeChequeMetrics(filtered, today), [filtered, today]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await addCheque({
        chequeNo,
        direction,
        businessUnitId: unitId,
        partyId,
        bankName,
        chequeDate,
        amount: Number(amount),
        referenceNo,
        notes,
      });
      setShowModal(false);
      setChequeNo('');
      setBankName('');
      setAmount('');
      setReferenceNo('');
      setNotes('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save cheque.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Pending Received PDC
          </div>
          <div className="mt-2 font-mono text-xl font-bold tabular-nums text-[#15803D]">
            {formatNpr(metrics.pendingReceivedTotal)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Inward customer cheques</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Pending Issued PDC
          </div>
          <div className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900">
            {formatNpr(metrics.pendingIssuedTotal)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Outward supplier cheques</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Due Today / Overdue
          </div>
          <div className="mt-2 font-mono text-xl font-bold tabular-nums text-amber-700">
            {metrics.dueTodayOrOverdueCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">Ready for bank deposit</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Cleared Bank Volume
          </div>
          <div className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900">
            {formatNpr(metrics.clearedTotal)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {metrics.bouncedCount > 0 ? `${metrics.bouncedCount} bounced alert` : 'Zero bounced cheques'}
          </div>
        </div>
      </div>

      {/* Register Table */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-[#15803D]" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Cheque &amp; PDC Bank Clearance Register
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
              {(['all', 'received', 'issued'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDirFilter(d)}
                  className={`rounded-md px-3 py-1.5 capitalize transition-colors ${
                    dirFilter === d ? 'bg-[#0D241C] text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] min-h-[38px]"
            >
              <Plus className="h-4 w-4" />
              <span>Record Cheque / PDC</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Cheque No &amp; Bank</th>
                <th className="px-4 py-3">Party &amp; Type</th>
                <th className="px-4 py-3">Cheque Date</th>
                <th className="px-4 py-3 text-right">Amount (NPR)</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Clearance Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    No cheques or PDCs recorded yet. Clearing a cheque automatically posts a balanced Bank GL voucher.
                  </td>
                </tr>
              ) : (
                filtered.map((chq) => {
                  const isDue = (chq.status === 'pending' || chq.status === 'deposited') && chq.chequeDate <= today;
                  return (
                    <tr key={chq.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-mono font-bold text-slate-900">{chq.chequeNo}</div>
                        <div className="flex items-center gap-1 text-[11px] text-slate-500">
                          <Landmark className="h-3 w-3" />
                          <span>{chq.bankName}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">{chq.partyName}</div>
                        <div className="text-[11px] capitalize text-slate-500">
                          {chq.direction === 'received' ? 'Received (Inward)' : 'Issued (Outward)'}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700">
                        {chq.chequeDate}
                        {isDue && (
                          <div className="flex items-center gap-1 text-[10px] font-sans font-semibold text-amber-700">
                            <AlertTriangle className="h-3 w-3" />
                            <span>Due for deposit</span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-slate-900">
                        {formatNpr(chq.amount)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${
                            chq.status === 'cleared'
                              ? 'bg-emerald-50 text-emerald-700'
                              : chq.status === 'bounced'
                                ? 'bg-red-50 text-red-700'
                                : chq.status === 'deposited'
                                  ? 'bg-sky-50 text-sky-700'
                                  : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {chq.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {chq.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => void updateChequeStatus(chq.id, 'deposited')}
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Deposit
                            </button>
                          )}
                          {(chq.status === 'pending' || chq.status === 'deposited') && (
                            <>
                              <button
                                type="button"
                                onClick={() => void updateChequeStatus(chq.id, 'cleared')}
                                className="inline-flex items-center gap-1 rounded-md bg-[#15803D] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#166534]"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                <span>Clear &amp; Post GL</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void updateChequeStatus(chq.id, 'bounced')}
                                className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                              >
                                <XCircle className="h-3 w-3" />
                                <span>Bounce</span>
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
      </section>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="font-display text-base font-bold text-slate-900">Record Cheque / PDC</h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4 p-5">
              {errorMsg && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="chq-dir" className="block text-xs font-semibold text-slate-700">
                    Cheque Type
                  </label>
                  <select
                    id="chq-dir"
                    value={direction}
                    onChange={(e) => setDirection(e.target.value as 'received' | 'issued')}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="received">Received from Customer</option>
                    <option value="issued">Issued to Supplier</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="chq-unit" className="block text-xs font-semibold text-slate-700">
                    Karobar Unit
                  </label>
                  <select
                    id="chq-unit"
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
                <div className="sm:col-span-2">
                  <label htmlFor="chq-party" className="block text-xs font-semibold text-slate-700">
                    Party
                  </label>
                  <select
                    id="chq-party"
                    required
                    value={partyId}
                    onChange={(e) => setPartyId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Select party...</option>
                    {sellers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.shopName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="chq-no" className="block text-xs font-semibold text-slate-700">
                    Cheque Number
                  </label>
                  <input
                    id="chq-no"
                    type="text"
                    required
                    value={chequeNo}
                    onChange={(e) => setChequeNo(e.target.value)}
                    placeholder="e.g. 00459122"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="chq-bank" className="block text-xs font-semibold text-slate-700">
                    Bank Name
                  </label>
                  <input
                    id="chq-bank"
                    type="text"
                    required
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="e.g. Nabil Bank / NIC Asia"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="chq-date" className="block text-xs font-semibold text-slate-700">
                    Cheque / PDC Date
                  </label>
                  <input
                    id="chq-date"
                    type="date"
                    required
                    value={chequeDate}
                    onChange={(e) => setChequeDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="chq-amt" className="block text-xs font-semibold text-slate-700">
                    Amount (NPR)
                  </label>
                  <input
                    id="chq-amt"
                    type="number"
                    min={1}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="50000"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="chq-notes" className="block text-xs font-semibold text-slate-700">
                    Reference / Remarks
                  </label>
                  <input
                    id="chq-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Invoice ref or bank branch note"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#15803D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                >
                  {submitting ? 'Saving...' : 'Save Cheque'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
