import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Edit3, PackagePlus, Trash2, X } from 'lucide-react';
import type { StockBatch } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import { formatNpr, getBatchFreshness } from '../utils/mandiLogic';
import { inferBusinessUnitId } from '../utils/karobarLogic';

interface GodownStockViewProps {
  openAddItemSignal?: number;
}

const BUSINESS_CATEGORIES = ['Stationery Shop', 'Wholesale Trading', 'General Store'] as const;
const UNIT_OPTIONS = ['Box', 'Pack', 'Carton', 'Ream', 'Dozen', 'Bora', 'Piece'] as const;

export const GodownStockView: React.FC<GodownStockViewProps> = ({ openAddItemSignal = 0 }) => {
  const {
    mandiRates,
    stockBatches,
    spoilageLogs,
    activeBusinessUnit,
    businessUnits,
    updateMandiRate,
    createCatalogItem,
    logSpoilage,
  } = useMandiStore();

  const [catalogCategory, setCatalogCategory] = useState<'all' | 'stationery' | 'wholesale'>('all');
  const [filter, setFilter] = useState<'all' | 'fresh' | 'aging' | 'depleted'>('all');
  const [editingGradeId, setEditingGradeId] = useState<string | null>(null);
  const [rateInput, setRateInput] = useState('');

  // Add New Product / Item Modal State
  const [showAddItemModal, setShowAddItemModal] = useState(false);
  const [itemName, setItemName] = useState('');
  const [itemBusinessUnitId, setItemBusinessUnitId] = useState<string>(
    activeBusinessUnit !== 'all' ? activeBusinessUnit : 'stationery'
  );
  const [itemCategory, setItemCategory] = useState<string>('Stationery Shop');
  const [itemUnit, setItemUnit] = useState<string>('Pack');
  const [itemPiecesPerUnit, setItemPiecesPerUnit] = useState('12');
  const [itemSellingRate, setItemSellingRate] = useState('');
  const [itemOpeningStock, setItemOpeningStock] = useState('25');
  const [itemPurchaseCost, setItemPurchaseCost] = useState('');
  const [itemReorderLevel, setItemReorderLevel] = useState('15');
  const [itemOrigin, setItemOrigin] = useState('New Road / Local Supplier');
  const [itemError, setItemError] = useState('');
  const [submittingItem, setSubmittingItem] = useState(false);

  // Spoilage / Damage Modal State
  const [spoilageBatch, setSpoilageBatch] = useState<StockBatch | null>(null);
  const [spoilBoras, setSpoilBoras] = useState('1');
  const [spoilReason, setSpoilReason] = useState('Damaged / water spoilage in storage');
  const [spoilError, setSpoilError] = useState('');

  useEffect(() => {
    if (openAddItemSignal > 0) {
      if (activeBusinessUnit !== 'all') {
        setItemBusinessUnitId(activeBusinessUnit);
        setItemCategory(activeBusinessUnit === 'stationery' ? 'Stationery Shop' : 'Wholesale Trading');
      }
      setShowAddItemModal(true);
    }
  }, [openAddItemSignal, activeBusinessUnit]);

  const effectiveUnitFilter =
    activeBusinessUnit !== 'all'
      ? activeBusinessUnit
      : catalogCategory !== 'all'
        ? catalogCategory
        : 'all';

  const filteredRates = useMemo(() => {
    return mandiRates.filter((r) => {
      const unitId = inferBusinessUnitId(r.businessUnitId, `${r.gradeName} ${r.nepalLabel}`);
      if (effectiveUnitFilter !== 'all' && unitId !== effectiveUnitFilter) return false;
      return true;
    });
  }, [mandiRates, effectiveUnitFilter]);

  const filteredBatches = stockBatches.filter((b) => {
    const unitId = inferBusinessUnitId(b.businessUnitId, b.gradeName);
    if (effectiveUnitFilter !== 'all' && unitId !== effectiveUnitFilter) return false;
    const fresh = getBatchFreshness(b.arrivalDate);
    if (filter === 'depleted') return b.status === 'depleted' || b.remainingBoras === 0;
    if (filter === 'fresh') return b.status === 'active' && fresh.level === 'fresh';
    if (filter === 'aging') return b.status === 'active' && fresh.level !== 'fresh';
    return true;
  });

  const handleStartEditRate = (gradeId: string, currentRate: number) => {
    setEditingGradeId(gradeId);
    setRateInput(String(currentRate));
  };

  const handleSaveRate = async (gradeId: string) => {
    const parsed = Number(rateInput);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    await updateMandiRate(gradeId, parsed, true);
    setEditingGradeId(null);
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setItemError('');
    const selling = Number(itemSellingRate);
    const pcs = Number(itemPiecesPerUnit);
    const openQty = Number(itemOpeningStock) || 0;
    if (!itemName.trim()) {
      setItemError('Please enter a product or item name.');
      return;
    }
    if (!Number.isFinite(selling) || selling < 1) {
      setItemError('Selling rate per unit must be at least Rs. 1.');
      return;
    }
    if (!Number.isFinite(pcs) || pcs < 1 || pcs > 500) {
      setItemError('Pieces per pack/unit must be between 1 and 500.');
      return;
    }
    setSubmittingItem(true);
    try {
      await createCatalogItem({
        businessUnitId: itemBusinessUnitId,
        gradeName: itemName.trim(),
        category: itemCategory,
        unitLabel: itemUnit,
        piecesPerBora: pcs,
        ratePerBora: selling,
        openingStock: openQty,
        purchaseCostPerUnit: itemPurchaseCost ? Number(itemPurchaseCost) : undefined,
        reorderLevel: Number(itemReorderLevel) || 15,
        origin: itemOrigin.trim() || itemCategory,
      });
      setItemName('');
      setItemSellingRate('');
      setItemPurchaseCost('');
      setItemOpeningStock('25');
      setShowAddItemModal(false);
    } catch (err) {
      setItemError(err instanceof Error ? err.message : 'Unable to add item.');
    } finally {
      setSubmittingItem(false);
    }
  };

  const handleSubmitSpoilage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!spoilageBatch) return;
    setSpoilError('');
    const count = Number(spoilBoras);
    if (!Number.isFinite(count) || count <= 0 || count > spoilageBatch.remainingBoras) {
      setSpoilError(`Enter a valid quantity between 1 and ${spoilageBatch.remainingBoras}.`);
      return;
    }
    await logSpoilage(spoilageBatch.id, count, spoilReason);
    setSpoilageBatch(null);
    setSpoilBoras('1');
  };

  return (
    <div className="space-y-6">
      {/* Multi-Business Product Catalog & Live Rate Board */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900">
              Product Catalog &amp; Live Rate Board (Aaj Ko Bhau)
            </h2>
            <p className="text-xs text-slate-500">
              Manage Stationery Shop items, Wholesale trading products, and published NPR rates across Billing &amp; Buyer Portal
            </p>
          </div>
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                ['all', `All (${mandiRates.length})`],
                ['stationery', 'Stationery Shop'],
                ['wholesale', 'Wholesale / Mandi'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setCatalogCategory(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  catalogCategory === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 divide-y divide-slate-200 md:grid-cols-2 lg:grid-cols-3 md:divide-y-0">
          {filteredRates.length === 0 ? (
            <div className="col-span-full px-5 py-10 text-center text-xs text-slate-500">
              No items in this business category yet. Use <strong>Add Item</strong> above to add Stationery or Wholesale products.
            </div>
          ) : (
            filteredRates.map((rate) => {
              const isEditing = editingGradeId === rate.gradeId;
              return (
                <div
                  key={rate.gradeId}
                  className="p-5 flex flex-col justify-between gap-4 border-b border-slate-100 md:border-r last:border-b-0"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">{rate.gradeName}</div>
                    <div className="mt-0.5 text-xs text-slate-500">{rate.nepalLabel}</div>
                  </div>

                  {isEditing ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="1"
                        aria-label={`New unit rate for ${rate.gradeName}`}
                        value={rateInput}
                        onChange={(e) => setRateInput(e.target.value)}
                        className="w-32 rounded-lg border border-[#15803D] px-3 py-2 font-mono text-sm font-semibold tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveRate(rate.gradeId)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#15803D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#166534] min-h-[38px]"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingGradeId(null)}
                        aria-label="Cancel rate edit"
                        className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-end justify-between gap-2">
                      <div>
                        <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                          {formatNpr(rate.ratePerBora)}
                          <span className="ml-1 font-sans text-xs font-normal text-slate-500">/ Unit</span>
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                          Rs. {rate.ratePerGoti} / Pc · {rate.availableBoras} in stock
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleStartEditRate(rate.gradeId, rate.ratePerBora)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[38px]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Update Rate</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* FIFO Batch Inventory */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900">
              Godown &amp; Shop Stock Batches (FIFO Allocation)
            </h2>
            <p className="text-xs text-slate-500">
              Oldest stock lots are automatically billed first · Purchase cost is hidden from Buyer Portal
            </p>
          </div>
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                ['all', 'All'],
                ['fresh', 'Fresh'],
                ['aging', 'Aging 5d+'],
                ['depleted', 'Depleted'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setFilter(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  filter === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-5 py-3">Batch &amp; Product Item</th>
                <th className="px-4 py-3">Received &amp; Age</th>
                <th className="px-4 py-3 text-right">Remaining / Initial</th>
                <th className="px-4 py-3 text-right">Landed Cost / Unit</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredBatches.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-xs text-slate-500">
                    No stock batches match this filter.
                  </td>
                </tr>
              ) : (
                filteredBatches.map((batch) => {
                  const fresh = getBatchFreshness(batch.arrivalDate);
                  const freshClass =
                    batch.status === 'depleted'
                      ? 'text-slate-400'
                      : fresh.level === 'critical'
                        ? 'text-red-700 font-semibold'
                        : fresh.level === 'aging'
                          ? 'text-amber-700 font-semibold'
                          : 'text-emerald-700 font-medium';

                  return (
                    <tr key={batch.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="px-5 py-3.5">
                        <div className="font-medium text-slate-900">
                          <span className="font-mono text-xs font-semibold text-slate-600 mr-2">
                            {batch.batchCode}
                          </span>
                          {batch.gradeName}
                        </div>
                        <div className="text-xs text-slate-500">
                          {batch.origin} · {batch.piecesPerBora} Pcs/Unit
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-mono text-xs text-slate-700">{batch.arrivalDate}</div>
                        <div className={`text-xs ${freshClass}`}>
                          {batch.status === 'depleted' ? 'Depleted' : fresh.label}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                        <div className="text-sm font-semibold text-slate-900">
                          {batch.remainingBoras} / {batch.initialBoras} Units
                        </div>
                        {batch.spoiledBoras > 0 && (
                          <div className="text-red-600">Damaged: {batch.spoiledBoras} Units</div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-sm text-slate-800 tabular-nums">
                        {formatNpr(batch.landedCostPerBora)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {batch.remainingBoras > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSpoilageBatch(batch);
                              setSpoilBoras('1');
                              setSpoilError('');
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-red-700 transition-colors whitespace-nowrap"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Log Damage</span>
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">Cleared</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Damage / Spoilage Logs */}
      {spoilageLogs.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="font-display text-sm font-bold text-slate-900">
              Damage, Spoilage &amp; Wastage Write-Off Log
            </h3>
          </div>
          <div className="divide-y divide-slate-100">
            {spoilageLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold text-slate-800">{log.batchCode}</span> ·{' '}
                  <span className="font-medium text-slate-900">{log.gradeName}</span> ·{' '}
                  <span className="text-slate-600">{log.reason}</span>
                </div>
                <div className="font-mono font-semibold text-red-700 tabular-nums">
                  -{log.borasLost} Units ({formatNpr(log.estimatedLossNpr)} loss)
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Add New Product / Item Modal (Stationery, Wholesale, General Store) */}
      {showAddItemModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <PackagePlus className="h-4 w-4 text-[#15803D]" />
                <h3 className="font-display text-base font-bold text-slate-900">
                  Add Product / Catalog Item
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddItemModal(false)}
                aria-label="Close add item modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleAddItem} className="space-y-4 p-5">
              {itemError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {itemError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="cat-unit-biz" className="block text-xs font-semibold text-slate-700">
                    Karobar Unit
                  </label>
                  <select
                    id="cat-unit-biz"
                    value={itemBusinessUnitId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setItemBusinessUnitId(nextId);
                      setItemCategory(nextId === 'stationery' ? 'Stationery Shop' : 'Wholesale Trading');
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {businessUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="cat-biz" className="block text-xs font-semibold text-slate-700">
                    Category Label
                  </label>
                  <select
                    id="cat-biz"
                    value={itemCategory}
                    onChange={(e) => setItemCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {BUSINESS_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="cat-unit" className="block text-xs font-semibold text-slate-700">
                    Selling Pack / Unit
                  </label>
                  <select
                    id="cat-unit"
                    value={itemUnit}
                    onChange={(e) => setItemUnit(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="cat-name" className="block text-xs font-semibold text-slate-700">
                  Product / Item Name
                </label>
                <input
                  id="cat-name"
                  type="text"
                  required
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  placeholder="e.g. Classmate Register 200pg (Pack of 12) or A4 Paper 75 GSM"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="cat-pcs" className="block text-xs font-semibold text-slate-700">
                    Pieces per {itemUnit}
                  </label>
                  <input
                    id="cat-pcs"
                    type="number"
                    min="1"
                    max="500"
                    required
                    value={itemPiecesPerUnit}
                    onChange={(e) => setItemPiecesPerUnit(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="cat-rate" className="block text-xs font-semibold text-slate-700">
                    Selling Rate per {itemUnit} (NPR)
                  </label>
                  <input
                    id="cat-rate"
                    type="number"
                    min="1"
                    required
                    value={itemSellingRate}
                    onChange={(e) => setItemSellingRate(e.target.value)}
                    placeholder="e.g. 960"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="cat-stock" className="block text-xs font-semibold text-slate-700">
                    Opening Stock ({itemUnit}s)
                  </label>
                  <input
                    id="cat-stock"
                    type="number"
                    min="0"
                    value={itemOpeningStock}
                    onChange={(e) => setItemOpeningStock(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="cat-cost" className="block text-xs font-semibold text-slate-700">
                    Cost / {itemUnit} (Optional)
                  </label>
                  <input
                    id="cat-cost"
                    type="number"
                    min="0"
                    value={itemPurchaseCost}
                    onChange={(e) => setItemPurchaseCost(e.target.value)}
                    placeholder="Auto-est."
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="cat-reorder" className="block text-xs font-semibold text-slate-700">
                    Low-Stock Alert Level
                  </label>
                  <input
                    id="cat-reorder"
                    type="number"
                    min="0"
                    value={itemReorderLevel}
                    onChange={(e) => setItemReorderLevel(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="cat-origin" className="block text-xs font-semibold text-slate-700">
                  Supplier / Warehouse Source
                </label>
                <input
                  id="cat-origin"
                  type="text"
                  value={itemOrigin}
                  onChange={(e) => setItemOrigin(e.target.value)}
                  placeholder="e.g. New Road Stationery Market / Birgunj"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setShowAddItemModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingItem}
                  className="rounded-lg bg-[#15803D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                >
                  {submittingItem ? 'Saving...' : 'Save Catalog Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Damage / Spoilage Modal */}
      {spoilageBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <h3 className="font-display text-base font-bold text-slate-900">
                  Log Stock Damage — {spoilageBatch.batchCode}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSpoilageBatch(null)}
                aria-label="Close damage modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitSpoilage} className="space-y-4 p-5">
              {spoilError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {spoilError}
                </div>
              )}
              <div className="text-xs text-slate-600">
                Item: <strong className="text-slate-900">{spoilageBatch.gradeName}</strong> · Available:{' '}
                <strong className="font-mono text-slate-900">{spoilageBatch.remainingBoras} Units</strong>
              </div>
              <div>
                <label htmlFor="spoil-boras" className="block text-xs font-semibold text-slate-700">
                  Damaged / Spoiled Units
                </label>
                <input
                  id="spoil-boras"
                  type="number"
                  min="1"
                  max={spoilageBatch.remainingBoras}
                  required
                  value={spoilBoras}
                  onChange={(e) => setSpoilBoras(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
                <div className="mt-1 text-xs text-slate-500 tabular-nums">
                  Estimated cost write-off:{' '}
                  <strong className="font-mono text-red-700">
                    {formatNpr((Number(spoilBoras) || 0) * spoilageBatch.landedCostPerBora)}
                  </strong>
                </div>
              </div>
              <div>
                <label htmlFor="spoil-reason" className="block text-xs font-semibold text-slate-700">
                  Reason
                </label>
                <input
                  id="spoil-reason"
                  type="text"
                  required
                  value={spoilReason}
                  onChange={(e) => setSpoilReason(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSpoilageBatch(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
                >
                  Deduct Damaged Stock
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
