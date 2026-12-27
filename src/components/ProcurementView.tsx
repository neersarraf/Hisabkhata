import React, { useMemo, useState } from 'react';
import { Calculator, CheckCircle2, Plus, Truck, Users, X } from 'lucide-react';
import type { Shipment } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import { calculateLandedCost, formatNpr, getTodayIso } from '../utils/mandiLogic';
import { addDaysIso, getBusinessUnitLabel, inferBusinessUnitId } from '../utils/karobarLogic';

interface ProcurementViewProps {
  openNewModalSignal?: number;
}

export const ProcurementView: React.FC<ProcurementViewProps> = ({ openNewModalSignal = 0 }) => {
  const {
    shipments,
    suppliers,
    mandiRates,
    settings,
    activeBusinessUnit,
    businessUnits,
    logShipment,
    addSupplier,
    recordSupplierPayment,
  } = useMandiStore();
  const [subTab, setSubTab] = useState<'shipments' | 'suppliers'>('shipments');
  const [showShipmentModal, setShowShipmentModal] = useState(false);
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [settlingShipment, setSettlingShipment] = useState<Shipment | null>(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleMode, setSettleMode] = useState<'cash' | 'bank'>('bank');
  const [settleNote, setSettleNote] = useState('');
  const [lastSignal, setLastSignal] = useState(openNewModalSignal);

  if (openNewModalSignal !== lastSignal) {
    setLastSignal(openNewModalSignal);
    setShowShipmentModal(true);
  }

  // Shipment Form State
  const [businessUnitId, setBusinessUnitId] = useState<string>(
    activeBusinessUnit !== 'all' ? activeBusinessUnit : 'wholesale'
  );
  const [supplierName, setSupplierName] = useState(suppliers[0]?.name || '');
  const [origin, setOrigin] = useState(suppliers[0]?.origin || 'Siliguri, West Bengal');
  const [truckNo, setTruckNo] = useState('');
  const [biltiNo, setBiltiNo] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [gradeId, setGradeId] = useState(mandiRates[0]?.gradeId || 'grade-pani');
  const [boras, setBoras] = useState('100');
  const [piecesPerBora, setPiecesPerBora] = useState(String(mandiRates[0]?.piecesPerBora || 50));
  const [baseCost, setBaseCost] = useState('220000');
  const [freightBhada, setFreightBhada] = useState('18000');
  const [customsBhansar, setCustomsBhansar] = useState('12000');
  const [laborHamali, setLaborHamali] = useState('4000');
  const [otherExpenses, setOtherExpenses] = useState('0');
  const [vatEnabled, setVatEnabled] = useState(false);
  const [paidAmount, setPaidAmount] = useState('100000');
  const [arrivalDate, setArrivalDate] = useState(getTodayIso());
  const [dueDate, setDueDate] = useState(addDaysIso(getTodayIso(), 15));
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Supplier Form State
  const [newSupName, setNewSupName] = useState('');
  const [newSupOrigin, setNewSupOrigin] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');
  const [newSupBorder, setNewSupBorder] = useState('Kakarbhitta Bhansar');
  const [supError, setSupError] = useState('');

  const defaultVatRate = settings.defaultVatRate ?? 13;

  const landedPreview = useMemo(() => {
    const base = calculateLandedCost({
      boras: Number(boras),
      piecesPerBora: Number(piecesPerBora),
      baseCost: Number(baseCost),
      freightBhada: Number(freightBhada),
      customsBhansar: Number(customsBhansar),
      laborHamali: Number(laborHamali),
      otherExpenses: Number(otherExpenses),
    });
    const inputVat = vatEnabled ? Math.round((base.totalLandedCost * defaultVatRate) / 100) : 0;
    const totalWithVat = base.totalLandedCost + inputVat;
    const paid = Math.min(totalWithVat, Math.max(0, Number(paidAmount) || 0));
    const due = Math.max(0, totalWithVat - paid);
    return { ...base, inputVat, totalWithVat, paid, due };
  }, [boras, piecesPerBora, baseCost, freightBhada, customsBhansar, laborHamali, otherExpenses, vatEnabled, defaultVatRate, paidAmount]);

  const scopedShipments = useMemo(() => {
    return shipments.filter((s) => {
      if (activeBusinessUnit === 'all') return true;
      return inferBusinessUnitId(s.businessUnitId, s.gradeName) === activeBusinessUnit;
    });
  }, [shipments, activeBusinessUnit]);

  const totalImportedBoras = scopedShipments.reduce((sum, s) => sum + s.boras, 0);
  const totalPayablesDue = scopedShipments.reduce((sum, s) => sum + (s.dueAmount || 0), 0);
  const totalLandedSpend = scopedShipments.reduce((sum, s) => sum + s.totalLandedCost, 0);

  const handleGradeChange = (nextGradeId: string) => {
    setGradeId(nextGradeId);
    const matched = mandiRates.find((r) => r.gradeId === nextGradeId);
    if (matched) {
      setPiecesPerBora(String(matched.piecesPerBora));
      const inferred = inferBusinessUnitId(matched.businessUnitId, `${matched.gradeName} ${matched.nepalLabel}`);
      setBusinessUnitId(inferred);
    }
  };

  const handleSupplierPick = (name: string) => {
    setSupplierName(name);
    const matched = suppliers.find((s) => s.name === name);
    if (matched) {
      setOrigin(matched.origin);
    }
  };

  const handleSubmitShipment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!supplierName.trim() || !origin.trim() || !truckNo.trim() || !biltiNo.trim()) {
      setFormError('Please enter Supplier, Origin, Vehicle/Challan No., and Bilti/Bill No.');
      return;
    }
    if (Number(boras) <= 0 || Number(piecesPerBora) <= 0 || Number(baseCost) <= 0) {
      setFormError('Units, Pcs/Unit, and Base Purchase Cost must be greater than zero.');
      return;
    }
    setSubmitting(true);
    try {
      const matchedSup = suppliers.find((s) => s.name.toLowerCase() === supplierName.trim().toLowerCase());
      await logShipment({
        businessUnitId,
        supplierId: matchedSup?.id,
        supplierName,
        origin,
        truckNo,
        biltiNo,
        driverPhone,
        gradeId,
        boras: Number(boras),
        piecesPerBora: Number(piecesPerBora),
        baseCost: Number(baseCost),
        freightBhada: Number(freightBhada) || 0,
        customsBhansar: Number(customsBhansar) || 0,
        laborHamali: Number(laborHamali) || 0,
        otherExpenses: Number(otherExpenses) || 0,
        vatEnabled,
        paidAmount: Number(paidAmount) || 0,
        dueDate,
        arrivalDate,
      });
      setTruckNo('');
      setBiltiNo('');
      setDriverPhone('');
      setShowShipmentModal(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save purchase entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setSupError('');
    if (!newSupName.trim() || !newSupOrigin.trim() || newSupPhone.trim().length < 6) {
      setSupError('Please provide Supplier Name, Origin City/Market, and valid contact phone.');
      return;
    }
    await addSupplier({
      name: newSupName.trim(),
      origin: newSupOrigin.trim(),
      phone: newSupPhone.trim(),
      borderPoint: newSupBorder.trim(),
    });
    setNewSupName('');
    setNewSupOrigin('');
    setNewSupPhone('');
    setShowSupplierModal(false);
  };

  const handleSettleSupplierDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlingShipment) return;
    const amt = Number(settleAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    await recordSupplierPayment(settlingShipment.id, amt, settleMode, settleNote);
    setSettlingShipment(null);
    setSettleAmount('');
    setSettleNote('');
  };

  return (
    <div className="space-y-6">
      {/* Top Summary Strip */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Total Purchased Volume</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {totalImportedBoras.toLocaleString('en-IN')} Units
            </div>
            <div className="mt-1 text-xs text-slate-500">{scopedShipments.length} inward purchases logged</div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Total Landed Procurement</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {formatNpr(totalLandedSpend)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Includes Bhada, Bhansar &amp; Hamali · Auto GL Posted</div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Supplier Payable Balance Due</div>
            <div className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${totalPayablesDue > 0 ? 'text-amber-700' : 'text-[#15803D]'}`}>
              {formatNpr(totalPayablesDue)}
            </div>
            <div className="mt-1 text-xs text-slate-500">{suppliers.length} verified suppliers</div>
          </div>
        </div>
      </section>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setSubTab('shipments')}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap min-h-[36px] ${
              subTab === 'shipments' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Inward Purchases ({scopedShipments.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('suppliers')}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap min-h-[36px] ${
              subTab === 'suppliers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Suppliers ({suppliers.length})
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          {subTab === 'suppliers' ? (
            <button
              type="button"
              onClick={() => setShowSupplierModal(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition-colors whitespace-nowrap min-h-[40px]"
            >
              <Plus className="h-4 w-4" />
              <span>Add Supplier</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowShipmentModal(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition-colors whitespace-nowrap min-h-[40px]"
            >
              <Truck className="h-4 w-4" />
              <span>Log Purchase / Inward</span>
            </button>
          )}
        </div>
      </div>

      {/* Shipments Table */}
      {subTab === 'shipments' ? (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          {scopedShipments.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Truck className="mx-auto h-7 w-7 text-slate-400" />
              <p className="mt-2 text-sm font-semibold text-slate-800">No inward purchases logged for this unit yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Record your purchase bill or truckload with landed cost &amp; optional 13% Input VAT.
              </p>
              <button
                type="button"
                onClick={() => setShowShipmentModal(true)}
                className="mt-4 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
              >
                Log First Purchase
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Batch / Challan</th>
                    <th className="px-4 py-3">Supplier &amp; Item</th>
                    <th className="px-4 py-3 text-right">Volume</th>
                    <th className="px-4 py-3 text-right">Landed + VAT</th>
                    <th className="px-4 py-3 text-right">Payable Due</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scopedShipments.map((shp) => {
                    const totalWithVat = shp.totalLandedCost + (shp.vatEnabled ? shp.vatAmount || 0 : 0);
                    const due = shp.dueAmount ?? 0;
                    const unitLabel = getBusinessUnitLabel(
                      inferBusinessUnitId(shp.businessUnitId, shp.gradeName),
                      businessUnits
                    );
                    return (
                      <tr key={shp.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="px-5 py-3.5">
                          <div className="font-mono text-xs font-semibold text-slate-900">{shp.batchCode}</div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            {shp.truckNo} · {shp.arrivalDate} · {unitLabel}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-medium text-slate-900">{shp.gradeName}</div>
                          <div className="text-xs text-slate-500">
                            {shp.supplierName} · {shp.origin}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-800 tabular-nums">
                          <div className="font-semibold">{shp.boras} Units</div>
                          <div className="text-slate-500">{formatNpr(shp.landedCostPerBora)}/Unit</div>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                          <div className="text-sm font-semibold text-slate-900">{formatNpr(totalWithVat)}</div>
                          <div className="text-[11px] text-slate-500">
                            {shp.vatEnabled && (shp.vatAmount || 0) > 0
                              ? `Incl. 13% Input VAT ${formatNpr(shp.vatAmount || 0)}`
                              : 'PAN / Non-VAT'}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                          <div className={`text-sm font-bold ${due > 0 ? 'text-amber-700' : 'text-[#15803D]'}`}>
                            {due > 0 ? formatNpr(due) : 'Settled'}
                          </div>
                          {due > 0 && shp.dueDate && (
                            <div className="text-[11px] text-slate-500">Due {shp.dueDate}</div>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {due > 0 ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSettlingShipment(shp);
                                setSettleAmount(String(due));
                                setSettleMode('bank');
                                setSettleNote('');
                              }}
                              className="rounded-lg bg-[#0D241C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D] whitespace-nowrap min-h-[34px]"
                            >
                              Pay Due
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Paid
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {suppliers.map((sup) => (
            <div key={sup.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900">{sup.name}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">{sup.origin}</p>
                </div>
                <Users className="h-4 w-4 text-slate-400 shrink-0" />
              </div>
              <div className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
                <div>
                  Phone: <span className="font-mono text-slate-900">{sup.phone}</span>
                </div>
                <div>Border Point: {sup.borderPoint || 'Kakarbhitta / Birgunj'}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal: Log New Truckload (Gaddi) with Live Landed Cost Calculator */}
      {showShipmentModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-slate-200 bg-white sm:rounded-xl shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Log Incoming Truckload (Gaddi) &amp; Landed Cost
                </h2>
                <p className="text-xs text-slate-500">
                  Automatically creates an active FIFO Godown Stock Batch upon save
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowShipmentModal(false)}
                aria-label="Close truckload modal"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitShipment} className="space-y-5 p-6">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="shp-unit" className="block text-xs font-semibold text-slate-700">
                    Karobar Business Unit
                  </label>
                  <select
                    id="shp-unit"
                    value={businessUnitId}
                    onChange={(e) => setBusinessUnitId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#15803D] focus:outline-none"
                  >
                    {businessUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="shp-supplier" className="block text-xs font-semibold text-slate-700">
                    Supplier Name
                  </label>
                  <input
                    id="shp-supplier"
                    list="supplier-options"
                    type="text"
                    required
                    value={supplierName}
                    onChange={(e) => handleSupplierPick(e.target.value)}
                    placeholder="e.g. Janak Paper Distributors or Wholesale Supplier"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#15803D] focus:outline-none"
                  />
                  <datalist id="supplier-options">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label htmlFor="shp-origin" className="block text-xs font-semibold text-slate-700">
                    Origin Market / City
                  </label>
                  <input
                    id="shp-origin"
                    type="text"
                    required
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value)}
                    placeholder="e.g. New Road KTM, Birgunj, or Siliguri"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#15803D] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="shp-truck" className="block text-xs font-semibold text-slate-700">
                    Truck / Vehicle / Challan No.
                  </label>
                  <input
                    id="shp-truck"
                    type="text"
                    required
                    value={truckNo}
                    onChange={(e) => setTruckNo(e.target.value)}
                    placeholder="e.g. WB-73-C-5510 or LOCAL-VAN"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#15803D] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="shp-bilti" className="block text-xs font-semibold text-slate-700">
                    Bilti / Supplier Invoice No.
                  </label>
                  <input
                    id="shp-bilti"
                    type="text"
                    required
                    value={biltiNo}
                    onChange={(e) => setBiltiNo(e.target.value)}
                    placeholder="e.g. BLT-90124 or SUP-INV-412"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#15803D] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="shp-grade" className="block text-xs font-semibold text-slate-700">
                    Product / Catalog Item
                  </label>
                  <select
                    id="shp-grade"
                    value={gradeId}
                    onChange={(e) => handleGradeChange(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#15803D] focus:outline-none"
                  >
                    {mandiRates.map((r) => (
                      <option key={r.gradeId} value={r.gradeId}>
                        {r.gradeName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="shp-date" className="block text-xs font-semibold text-slate-700">
                    Purchase / Arrival Date
                  </label>
                  <input
                    id="shp-date"
                    type="date"
                    value={arrivalDate}
                    onChange={(e) => {
                      setArrivalDate(e.target.value);
                      setDueDate(addDaysIso(e.target.value, 15));
                    }}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#15803D] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="shp-duedate" className="block text-xs font-semibold text-slate-700">
                    Supplier Payment Due Date
                  </label>
                  <input
                    id="shp-duedate"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#15803D] focus:outline-none"
                  />
                </div>
              </div>

              {/* Quantity & Cost Breakdown */}
              <div className="border-t border-slate-200 pt-4">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  <Calculator className="h-4 w-4 text-[#15803D]" />
                  <span>Quantity, Landed Cost &amp; Optional 13% Input VAT (NPR)</span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="shp-boras" className="block text-xs font-medium text-slate-600">
                      Total Units / Packs
                    </label>
                    <input
                      id="shp-boras"
                      type="number"
                      min="1"
                      required
                      value={boras}
                      onChange={(e) => setBoras(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="shp-pieces" className="block text-xs font-medium text-slate-600">
                      Pcs / Unit
                    </label>
                    <input
                      id="shp-pieces"
                      type="number"
                      min="1"
                      required
                      value={piecesPerBora}
                      onChange={(e) => setPiecesPerBora(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label htmlFor="shp-base" className="block text-xs font-medium text-slate-600">
                      Base Purchase (Rs.)
                    </label>
                    <input
                      id="shp-base"
                      type="number"
                      min="0"
                      required
                      value={baseCost}
                      onChange={(e) => setBaseCost(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="shp-bhada" className="block text-xs font-medium text-slate-600">
                      Freight / Bhada (Rs.)
                    </label>
                    <input
                      id="shp-bhada"
                      type="number"
                      min="0"
                      value={freightBhada}
                      onChange={(e) => setFreightBhada(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="shp-bhansar" className="block text-xs font-medium text-slate-600">
                      Customs / Bhansar (Rs.)
                    </label>
                    <input
                      id="shp-bhansar"
                      type="number"
                      min="0"
                      value={customsBhansar}
                      onChange={(e) => setCustomsBhansar(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="shp-hamali" className="block text-xs font-medium text-slate-600">
                      Labor / Hamali (Rs.)
                    </label>
                    <input
                      id="shp-hamali"
                      type="number"
                      min="0"
                      value={laborHamali}
                      onChange={(e) => setLaborHamali(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                    />
                  </div>
                </div>

                {/* Input VAT + Paid vs Credit Split */}
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vatEnabled}
                      onChange={(e) => setVatEnabled(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 accent-[#15803D]"
                    />
                    <span>Supplier VAT Bill ({defaultVatRate}% Input VAT Credit)</span>
                  </label>

                  <div>
                    <label htmlFor="shp-paid" className="block text-xs font-semibold text-slate-700">
                      Paid Now (Rs.) — Balance posts to Supplier Payable
                    </label>
                    <input
                      id="shp-paid"
                      type="number"
                      min="0"
                      max={landedPreview.totalWithVat}
                      value={paidAmount}
                      onChange={(e) => setPaidAmount(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* Live Calculated Landed Cost Output */}
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <div className="text-[11px] font-medium text-slate-600">Landed + Input VAT</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatNpr(landedPreview.totalWithVat)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-slate-600">Landed / Unit</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-[#15803D] tabular-nums">
                      {formatNpr(landedPreview.landedCostPerBora)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-slate-600">Input 13% VAT</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                      {formatNpr(landedPreview.inputVat)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-slate-600">Supplier Payable Due</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-amber-800 tabular-nums">
                      {formatNpr(landedPreview.due)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowShipmentModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#15803D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 min-h-[40px]"
                >
                  {submitting ? 'Saving...' : 'Save Purchase, Add Stock & Auto-Post GL'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Settle Supplier Payable Due */}
      {settlingShipment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Settle Supplier Payable — {settlingShipment.batchCode}
                </h2>
                <p className="text-xs text-slate-500">
                  {settlingShipment.supplierName} · Auto-posts Payment GL Voucher
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettlingShipment(null)}
                aria-label="Close supplier payment modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSettleSupplierDue} className="space-y-4 p-5">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-600">Current Payable Balance</span>
                  <span className="font-mono font-bold text-amber-800 tabular-nums">
                    {formatNpr(settlingShipment.dueAmount || 0)}
                  </span>
                </div>
                {settlingShipment.dueDate && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">Due Date</span>
                    <span className="font-mono text-slate-700">{settlingShipment.dueDate}</span>
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="sup-pay-amt" className="block text-xs font-semibold text-slate-700">
                  Payment Amount (NPR)
                </label>
                <input
                  id="sup-pay-amt"
                  type="number"
                  min="1"
                  max={settlingShipment.dueAmount || 0}
                  required
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="sup-pay-mode" className="block text-xs font-semibold text-slate-700">
                  Payment Account
                </label>
                <select
                  id="sup-pay-mode"
                  value={settleMode}
                  onChange={(e) => setSettleMode(e.target.value as 'cash' | 'bank')}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="bank">Bank Transfer / ConnectIPS (GL 1010)</option>
                  <option value="cash">Counter Cash / Nagad (GL 1001)</option>
                </select>
              </div>

              <div>
                <label htmlFor="sup-pay-note" className="block text-xs font-semibold text-slate-700">
                  Reference / Cheque / Transfer Note
                </label>
                <input
                  id="sup-pay-note"
                  type="text"
                  value={settleNote}
                  onChange={(e) => setSettleNote(e.target.value)}
                  placeholder="e.g. Nabil Bank RTGS / Cheque #4412"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSettlingShipment(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
                >
                  Confirm Payment &amp; Post Voucher
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Supplier */}
      {showSupplierModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="font-display text-base font-bold text-slate-900">Add Supplier</h2>
              <button
                type="button"
                onClick={() => setShowSupplierModal(false)}
                aria-label="Close supplier modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitSupplier} className="space-y-4 p-5">
              {supError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {supError}
                </div>
              )}
              <div>
                <label htmlFor="sup-name" className="block text-xs font-semibold text-slate-700">
                  Supplier Firm Name
                </label>
                <input
                  id="sup-name"
                  type="text"
                  required
                  value={newSupName}
                  onChange={(e) => setNewSupName(e.target.value)}
                  placeholder="e.g. Janak Paper Distributors or Siliguri Syndicate"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="sup-origin" className="block text-xs font-semibold text-slate-700">
                  Origin Market / City
                </label>
                <input
                  id="sup-origin"
                  type="text"
                  required
                  value={newSupOrigin}
                  onChange={(e) => setNewSupOrigin(e.target.value)}
                  placeholder="e.g. New Road, Kathmandu or Siliguri"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="sup-phone" className="block text-xs font-semibold text-slate-700">
                  Supplier Phone / WhatsApp
                </label>
                <input
                  id="sup-phone"
                  type="text"
                  required
                  value={newSupPhone}
                  onChange={(e) => setNewSupPhone(e.target.value)}
                  placeholder="+977 98410 00000"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="sup-border" className="block text-xs font-semibold text-slate-700">
                  Border / Dispatch Point
                </label>
                <input
                  id="sup-border"
                  type="text"
                  value={newSupBorder}
                  onChange={(e) => setNewSupBorder(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSupplierModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
                >
                  Save Supplier
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
