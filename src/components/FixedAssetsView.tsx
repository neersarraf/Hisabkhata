import React, { useEffect, useMemo, useState } from 'react';
import { HardDrive, Plus, RotateCcw, X } from 'lucide-react';
import { useMandiStore } from '../context/MandiStoreContext';
import { formatNpr, getTodayIso } from '../utils/mandiLogic';
import { computeAssetDepreciation } from '../utils/enterpriseLogic';

interface FixedAssetsViewProps {
  openCreateSignal?: number;
}

const ASSET_CATEGORIES = [
  'Equipment & Weighing',
  'Delivery Vehicle',
  'Computer & POS Hardware',
  'Furniture & Fixtures',
  'Godown Racks & Pallets',
  'Office Machinery',
  'Other Fixed Asset',
];

export const FixedAssetsView: React.FC<FixedAssetsViewProps> = ({ openCreateSignal = 0 }) => {
  const {
    fixedAssets,
    businessUnits,
    activeBusinessUnit,
    addFixedAsset,
    toggleFixedAssetStatus,
  } = useMandiStore();

  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disposed'>('all');
  const [showModal, setShowModal] = useState(false);

  const [assetCode, setAssetCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState(ASSET_CATEGORIES[0]);
  const [unitId, setUnitId] = useState(
    activeBusinessUnit !== 'all' ? activeBusinessUnit : businessUnits[0]?.id || 'wholesale'
  );
  const [purchaseDate, setPurchaseDate] = useState(getTodayIso());
  const [purchaseCost, setPurchaseCost] = useState('');
  const [depreciationRatePct, setDepreciationRatePct] = useState('15');
  const [salvageValue, setSalvageValue] = useState('0');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (openCreateSignal > 0) setShowModal(true);
  }, [openCreateSignal]);

  const today = getTodayIso();

  const enriched = useMemo(() => {
    return fixedAssets
      .filter((a) => {
        if (activeBusinessUnit !== 'all' && a.businessUnitId !== activeBusinessUnit) return false;
        if (statusFilter !== 'all' && a.status !== statusFilter) return false;
        return true;
      })
      .map((asset) => ({
        asset,
        dep: computeAssetDepreciation(asset, today),
      }));
  }, [activeBusinessUnit, fixedAssets, statusFilter, today]);

  const totals = useMemo(() => {
    let totalCost = 0;
    let totalAccDep = 0;
    let totalNbv = 0;
    let activeCount = 0;
    let disposedCount = 0;

    for (const row of enriched) {
      if (row.asset.status === 'active') {
        activeCount += 1;
        totalCost += row.asset.purchaseCost;
        totalAccDep += row.dep.accumulatedDepreciation;
        totalNbv += row.dep.netBookValue;
      } else {
        disposedCount += 1;
      }
    }
    return { totalCost, totalAccDep, totalNbv, activeCount, disposedCount };
  }, [enriched]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await addFixedAsset({
        assetCode,
        name,
        category,
        businessUnitId: unitId,
        purchaseDate,
        purchaseCost: Number(purchaseCost),
        depreciationRatePct: Number(depreciationRatePct),
        salvageValue: Number(salvageValue) || 0,
        location,
        notes,
      });
      setShowModal(false);
      setAssetCode('');
      setName('');
      setPurchaseCost('');
      setDepreciationRatePct('15');
      setSalvageValue('0');
      setLocation('');
      setNotes('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to register fixed asset.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Gross Asset Cost
          </div>
          <div className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900">
            {formatNpr(totals.totalCost)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Active capitalized assets</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Accumulated Depreciation
          </div>
          <div className="mt-2 font-mono text-xl font-bold tabular-nums text-amber-700">
            {formatNpr(totals.totalAccDep)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Straight-line up to {today}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Net Book Value (NBV)
          </div>
          <div className="mt-2 font-mono text-xl font-bold tabular-nums text-[#15803D]">
            {formatNpr(totals.totalNbv)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Current Balance Sheet value</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Active Assets
          </div>
          <div className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900">
            {totals.activeCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {totals.disposedCount > 0 ? `${totals.disposedCount} disposed / retired` : 'All assets active'}
          </div>
        </div>
      </div>

      {/* Asset Register Table */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-[#15803D]" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Fixed Assets &amp; Straight-Line Depreciation Register
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
              {(['all', 'active', 'disposed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-md px-3 py-1.5 capitalize transition-colors ${
                    statusFilter === st ? 'bg-[#0D241C] text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] min-h-[38px]"
            >
              <Plus className="h-4 w-4" />
              <span>Register Fixed Asset</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Code &amp; Asset Name</th>
                <th className="px-4 py-3">Category &amp; Location</th>
                <th className="px-4 py-3">Purchase Date</th>
                <th className="px-4 py-3 text-right">Purchase Cost</th>
                <th className="px-4 py-3 text-right">Rate / Salvage</th>
                <th className="px-4 py-3 text-right">Acc. Depr.</th>
                <th className="px-4 py-3 text-right">Net Book Value</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {enriched.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                    No fixed assets registered yet. Add weighing scales, delivery vehicles, POS computers, or godown racks to track live depreciation.
                  </td>
                </tr>
              ) : (
                enriched.map(({ asset, dep }) => (
                  <tr key={asset.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-mono font-bold text-slate-900">{asset.assetCode}</div>
                      <div className="font-medium text-slate-700">{asset.name}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800">{asset.category}</div>
                      <div className="text-[11px] text-slate-500">{asset.location || 'Main Premises'}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700">
                      <div>{asset.purchaseDate}</div>
                      <div className="text-[10px] text-slate-500">{dep.monthsElapsed} mo elapsed</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {formatNpr(asset.purchaseCost)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                      <div>{asset.depreciationRatePct}% / yr</div>
                      <div className="text-[10px] text-slate-400">Salvage {formatNpr(asset.salvageValue)}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-700">
                      {formatNpr(dep.accumulatedDepreciation)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-[#15803D]">
                      {formatNpr(dep.netBookValue)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${
                          asset.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {asset.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void toggleFixedAssetStatus(asset.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>{asset.status === 'active' ? 'Mark Disposed' : 'Reactivate'}</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Register Fixed Asset Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="font-display text-base font-bold text-slate-900">Register Fixed Asset</h3>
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
                  <label htmlFor="ast-code" className="block text-xs font-semibold text-slate-700">
                    Asset Code
                  </label>
                  <input
                    id="ast-code"
                    type="text"
                    required
                    value={assetCode}
                    onChange={(e) => setAssetCode(e.target.value)}
                    placeholder="e.g. AST-001"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ast-unit" className="block text-xs font-semibold text-slate-700">
                    Karobar Unit
                  </label>
                  <select
                    id="ast-unit"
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
                  <label htmlFor="ast-name" className="block text-xs font-semibold text-slate-700">
                    Asset Name
                  </label>
                  <input
                    id="ast-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Digital Platform Weighing Scale 500kg"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ast-cat" className="block text-xs font-semibold text-slate-700">
                    Category
                  </label>
                  <select
                    id="ast-cat"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {ASSET_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ast-date" className="block text-xs font-semibold text-slate-700">
                    Purchase Date
                  </label>
                  <input
                    id="ast-date"
                    type="date"
                    required
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ast-cost" className="block text-xs font-semibold text-slate-700">
                    Purchase Cost (NPR)
                  </label>
                  <input
                    id="ast-cost"
                    type="number"
                    min={1}
                    required
                    value={purchaseCost}
                    onChange={(e) => setPurchaseCost(e.target.value)}
                    placeholder="45000"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ast-rate" className="block text-xs font-semibold text-slate-700">
                    Annual Depr. Rate (%)
                  </label>
                  <input
                    id="ast-rate"
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    required
                    value={depreciationRatePct}
                    onChange={(e) => setDepreciationRatePct(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ast-salvage" className="block text-xs font-semibold text-slate-700">
                    Salvage Value (NPR)
                  </label>
                  <input
                    id="ast-salvage"
                    type="number"
                    min={0}
                    value={salvageValue}
                    onChange={(e) => setSalvageValue(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ast-loc" className="block text-xs font-semibold text-slate-700">
                    Location / Branch
                  </label>
                  <input
                    id="ast-loc"
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Main Godown Kalimati"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="ast-notes" className="block text-xs font-semibold text-slate-700">
                    Serial No / Remarks
                  </label>
                  <input
                    id="ast-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Warranty info or supplier bill ref"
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
                  {submitting ? 'Saving...' : 'Save Asset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
