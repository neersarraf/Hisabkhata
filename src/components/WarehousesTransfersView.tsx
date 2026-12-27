import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, MapPin, Plus, Truck, Warehouse, X } from 'lucide-react';
import { useMandiStore } from '../context/MandiStoreContext';
import { getTodayIso } from '../utils/mandiLogic';

interface WarehousesTransfersViewProps {
  openCreateSignal?: number;
}

export const WarehousesTransfersView: React.FC<WarehousesTransfersViewProps> = ({
  openCreateSignal = 0,
}) => {
  const {
    warehouses,
    stockTransfers,
    mandiRates,
    businessUnits,
    activeBusinessUnit,
    addWarehouse,
    toggleWarehouseStatus,
    createStockTransfer,
    updateStockTransferStatus,
  } = useMandiStore();

  const [showWhModal, setShowWhModal] = useState(false);
  const [showTrfModal, setShowTrfModal] = useState(false);

  // Warehouse form
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [unitId, setUnitId] = useState(
    activeBusinessUnit !== 'all' ? activeBusinessUnit : businessUnits[0]?.id || 'wholesale'
  );
  const [address, setAddress] = useState('');
  const [managerName, setManagerName] = useState('');
  const [phone, setPhone] = useState('');
  const [capacityUnits, setCapacityUnits] = useState('1000');

  // Transfer form
  const [transferDate, setTransferDate] = useState(getTodayIso());
  const [fromWhId, setFromWhId] = useState('');
  const [toWhId, setToWhId] = useState('');
  const [gradeId, setGradeId] = useState('');
  const [quantity, setQuantity] = useState('10');
  const [driverInfo, setDriverInfo] = useState('');
  const [notes, setNotes] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (openCreateSignal > 0) setShowWhModal(true);
  }, [openCreateSignal]);

  const handleSaveWh = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await addWarehouse({
        code,
        name,
        businessUnitId: unitId,
        address,
        managerName,
        phone,
        capacityUnits: Number(capacityUnits) || 1000,
      });
      setShowWhModal(false);
      setCode('');
      setName('');
      setAddress('');
      setManagerName('');
      setPhone('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save warehouse.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await createStockTransfer({
        transferDate,
        fromWarehouseId: fromWhId,
        toWarehouseId: toWhId,
        gradeId,
        quantity: Number(quantity),
        driverInfo,
        notes,
      });
      setShowTrfModal(false);
      setQuantity('10');
      setDriverInfo('');
      setNotes('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create stock transfer.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Warehouses / Godowns Directory */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Warehouse className="h-4 w-4 text-[#15803D]" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Godowns &amp; Branch Store Locations
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setShowWhModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D241C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 min-h-[38px]"
            >
              <Plus className="h-4 w-4" />
              <span>Add Godown / Store</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setShowTrfModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] min-h-[38px]"
            >
              <Truck className="h-4 w-4" />
              <span>New Stock Transfer</span>
            </button>
          </div>
        </div>

        <div className="p-5">
          {warehouses.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center text-xs text-slate-500">
              No godown or branch store locations added yet. Add your Main Godown and Retail Counter to track inter-branch stock transfers.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {warehouses.map((w) => (
                <div key={w.id} className="rounded-xl border border-slate-200 bg-slate-50/40 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-[11px] font-bold text-[#15803D]">{w.code}</span>
                      <h3 className="text-sm font-bold text-slate-900">{w.name}</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => void toggleWarehouseStatus(w.id)}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${
                        w.status === 'active'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {w.status}
                    </button>
                  </div>
                  <div className="mt-2 space-y-1 text-xs text-slate-600">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span>{w.address}</span>
                    </div>
                    <div>
                      Manager: <strong className="text-slate-800">{w.managerName}</strong> · {w.phone}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      Capacity: {w.capacityUnits.toLocaleString('en-IN')} units
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Stock Transfer Slips */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="font-display text-base font-bold text-slate-900">
            Inter-Godown Stock Transfer Log
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Transfer No &amp; Date</th>
                <th className="px-4 py-3">Route (From → To)</th>
                <th className="px-4 py-3">Item &amp; Quantity</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stockTransfers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No inter-godown stock transfers recorded yet.
                  </td>
                </tr>
              ) : (
                stockTransfers.map((trf) => (
                  <tr key={trf.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono">
                      <div className="font-bold text-slate-900">{trf.transferNo}</div>
                      <div className="text-[11px] text-slate-500">{trf.transferDate}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 font-medium text-slate-800">
                        <span>{trf.fromWarehouseName}</span>
                        <ArrowRight className="h-3.5 w-3.5 text-[#15803D]" />
                        <span>{trf.toWarehouseName}</span>
                      </div>
                      {trf.driverInfo && (
                        <div className="text-[11px] text-slate-500">Vehicle/Driver: {trf.driverInfo}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-800">{trf.gradeName}</div>
                      <div className="font-mono text-[11px] font-bold text-slate-700">
                        Qty: {trf.quantity}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${
                          trf.status === 'completed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : trf.status === 'cancelled'
                              ? 'bg-red-50 text-red-700'
                              : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {trf.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {trf.status === 'in_transit' && (
                        <button
                          type="button"
                          onClick={() => void updateStockTransferStatus(trf.id, 'completed')}
                          className="inline-flex items-center gap-1 rounded-md bg-[#15803D] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#166534]"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Mark Received</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add Warehouse Modal */}
      {showWhModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="font-display text-base font-bold text-slate-900">Add Godown / Store</h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowWhModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveWh} className="space-y-3 p-5">
              {errorMsg && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="wh-code" className="block text-xs font-semibold text-slate-700">
                    Code
                  </label>
                  <input
                    id="wh-code"
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="e.g. GDW-01"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wh-unit" className="block text-xs font-semibold text-slate-700">
                    Karobar Unit
                  </label>
                  <select
                    id="wh-unit"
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
                  <label htmlFor="wh-name" className="block text-xs font-semibold text-slate-700">
                    Godown / Store Name
                  </label>
                  <input
                    id="wh-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Kalimati Main Godown"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="wh-addr" className="block text-xs font-semibold text-slate-700">
                    Address
                  </label>
                  <input
                    id="wh-addr"
                    type="text"
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Kalimati, Kathmandu"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wh-mgr" className="block text-xs font-semibold text-slate-700">
                    In-charge / Manager
                  </label>
                  <input
                    id="wh-mgr"
                    type="text"
                    required
                    value={managerName}
                    onChange={(e) => setManagerName(e.target.value)}
                    placeholder="Manager name"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wh-phone" className="block text-xs font-semibold text-slate-700">
                    Phone
                  </label>
                  <input
                    id="wh-phone"
                    type="text"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="98XXXXXXXX"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="wh-cap" className="block text-xs font-semibold text-slate-700">
                    Capacity (Units)
                  </label>
                  <input
                    id="wh-cap"
                    type="number"
                    min={1}
                    value={capacityUnits}
                    onChange={(e) => setCapacityUnits(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowWhModal(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#15803D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
                >
                  {submitting ? 'Saving...' : 'Save Location'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Transfer Modal */}
      {showTrfModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="font-display text-base font-bold text-slate-900">
                Create Inter-Godown Stock Transfer
              </h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowTrfModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveTransfer} className="space-y-3 p-5">
              {errorMsg && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="trf-from" className="block text-xs font-semibold text-slate-700">
                    From Godown
                  </label>
                  <select
                    id="trf-from"
                    required
                    value={fromWhId}
                    onChange={(e) => setFromWhId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Select source...</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="trf-to" className="block text-xs font-semibold text-slate-700">
                    To Godown
                  </label>
                  <select
                    id="trf-to"
                    required
                    value={toWhId}
                    onChange={(e) => setToWhId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Select destination...</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="trf-item" className="block text-xs font-semibold text-slate-700">
                    Item
                  </label>
                  <select
                    id="trf-item"
                    required
                    value={gradeId}
                    onChange={(e) => setGradeId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Select catalog item...</option>
                    {mandiRates.map((m) => (
                      <option key={m.gradeId} value={m.gradeId}>
                        {m.gradeName} (Stock: {m.availableBoras})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="trf-qty" className="block text-xs font-semibold text-slate-700">
                    Quantity
                  </label>
                  <input
                    id="trf-qty"
                    type="number"
                    min={1}
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="trf-date" className="block text-xs font-semibold text-slate-700">
                    Transfer Date
                  </label>
                  <input
                    id="trf-date"
                    type="date"
                    required
                    value={transferDate}
                    onChange={(e) => setTransferDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="trf-driver" className="block text-xs font-semibold text-slate-700">
                    Vehicle / Driver Info
                  </label>
                  <input
                    id="trf-driver"
                    type="text"
                    value={driverInfo}
                    onChange={(e) => setDriverInfo(e.target.value)}
                    placeholder="e.g. Tempo BA-2-CHA-9011"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTrfModal(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#15803D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
                >
                  {submitting ? 'Creating...' : 'Create Transfer Slip'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
