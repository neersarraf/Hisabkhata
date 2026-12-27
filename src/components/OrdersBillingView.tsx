import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  MessageCircle,
  Plus,
  Printer,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type { DeliveryMode, Order } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import { calculateBillingSplit, formatNpr } from '../utils/mandiLogic';
import {
  calculateMultiItemBill,
  getBusinessUnitLabel,
  inferBusinessUnitId,
  type DraftLineItemInput,
} from '../utils/karobarLogic';
import { buildWhatsAppBillText, buildWhatsAppUrl } from '../utils/whatsapp';

interface OrdersBillingViewProps {
  openNewBillSignal?: number;
}

interface DraftRow {
  key: string;
  gradeId: string;
  qty: string;
  unitRate: string;
  discount: string;
}

function makeDraftRow(idx: number, gradeId = '', unitRate = ''): DraftRow {
  return {
    key: `item-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    gradeId,
    qty: '10',
    unitRate,
    discount: '0',
  };
}

export const OrdersBillingView: React.FC<OrdersBillingViewProps> = ({ openNewBillSignal = 0 }) => {
  const {
    orders,
    sellers,
    mandiRates,
    settings,
    activeBusinessUnit,
    businessUnits,
    createBulkBill,
    approvePortalOrder,
    updateOrderStatus,
    showToast,
  } = useMandiStore();

  const [filter, setFilter] = useState<'all' | 'pending' | 'vat' | 'udhaar' | 'nagad'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewBillModal, setShowNewBillModal] = useState(false);
  const [lastSignal, setLastSignal] = useState(openNewBillSignal);

  // Approve Portal Order Modal
  const [approvingOrder, setApprovingOrder] = useState<Order | null>(null);
  const [approveCashInput, setApproveCashInput] = useState('0');

  // Invoice & WhatsApp Preview Modal
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);

  const customerParties = useMemo(
    () => sellers.filter((s) => (s.partyType || 'customer') === 'customer'),
    [sellers]
  );

  // Multi-item Bill Form State
  const [billBusinessUnit, setBillBusinessUnit] = useState<string>(
    activeBusinessUnit !== 'all' ? activeBusinessUnit : 'stationery'
  );
  const [sellerId, setSellerId] = useState(customerParties[0]?.id || sellers[0]?.id || '');
  const [vatEnabled, setVatEnabled] = useState(false);
  const [draftRows, setDraftRows] = useState<DraftRow[]>(() => {
    const first = mandiRates[0];
    return [makeDraftRow(1, first?.gradeId || '', String(first?.ratePerBora || 0))];
  });
  const [nagadPaid, setNagadPaid] = useState('0');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('godown_pickup');
  const [note, setNote] = useState('');
  const [billError, setBillError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const openFreshBillModal = () => {
    const defaultUnit = activeBusinessUnit !== 'all' ? activeBusinessUnit : 'wholesale';
    setBillBusinessUnit(defaultUnit);
    if (!sellerId && customerParties[0]) setSellerId(customerParties[0].id);
    const unitRates = mandiRates.filter(
      (r) => inferBusinessUnitId(r.businessUnitId, `${r.gradeName} ${r.nepalLabel}`) === defaultUnit
    );
    const pick = unitRates[0] || mandiRates[0];
    setDraftRows([makeDraftRow(1, pick?.gradeId || '', String(pick?.ratePerBora || 0))]);
    setVatEnabled(defaultUnit === 'stationery');
    setNagadPaid('0');
    setNote('');
    setBillError('');
    setShowNewBillModal(true);
  };

  if (openNewBillSignal !== lastSignal) {
    setLastSignal(openNewBillSignal);
    openFreshBillModal();
  }

  const selectedSeller = sellers.find((s) => s.id === (sellerId || customerParties[0]?.id));
  const defaultVatRate = settings.defaultVatRate ?? 13;

  const builtDraftInputs: DraftLineItemInput[] = useMemo(() => {
    return draftRows
      .map((row) => {
        const rateObj = mandiRates.find((r) => r.gradeId === row.gradeId);
        return {
          gradeId: row.gradeId,
          gradeName: rateObj?.gradeName || 'Product',
          qty: Number(row.qty) || 0,
          piecesPerUnit: rateObj?.piecesPerBora || 1,
          unitRate: Number(row.unitRate) || 0,
          discount: Number(row.discount) || 0,
        };
      })
      .filter((i) => i.gradeId);
  }, [draftRows, mandiRates]);

  const billPreview = useMemo(() => {
    const calc = calculateMultiItemBill(builtDraftInputs, vatEnabled, defaultVatRate);
    const split = calculateBillingSplit(calc.grandTotal, Number(nagadPaid) || 0);
    const projectedUdhaar = (selectedSeller?.currentUdhaar || 0) + split.udhaarAdded;
    const exceedsLimit =
      !!selectedSeller && selectedSeller.creditLimit > 0 && projectedUdhaar > selectedSeller.creditLimit;
    return {
      ...calc,
      ...split,
      projectedUdhaar,
      exceedsLimit,
    };
  }, [builtDraftInputs, vatEnabled, defaultVatRate, nagadPaid, selectedSeller]);

  const scopedOrders = useMemo(() => {
    return orders.filter((ord) => {
      if (activeBusinessUnit === 'all') return true;
      return inferBusinessUnitId(ord.businessUnitId, ord.gradeName) === activeBusinessUnit;
    });
  }, [orders, activeBusinessUnit]);

  const filteredOrders = scopedOrders.filter((ord) => {
    if (filter === 'pending' && ord.orderStatus !== 'pending_approval') return false;
    if (filter === 'vat' && !(ord.vatEnabled && (ord.vatAmount || 0) > 0)) return false;
    if (filter === 'udhaar' && ord.udhaarAdded <= 0) return false;
    if (filter === 'nagad' && ord.paymentStatus !== 'nagad_paid') return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        ord.sellerName.toLowerCase().includes(q) ||
        ord.invoiceNo.toLowerCase().includes(q) ||
        ord.gradeName.toLowerCase().includes(q) ||
        (ord.lineItems || []).some((li) => li.gradeName.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const handleRowChange = (key: string, patch: Partial<DraftRow>) => {
    setDraftRows((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        if (patch.gradeId && patch.gradeId !== row.gradeId) {
          const matched = mandiRates.find((r) => r.gradeId === patch.gradeId);
          if (matched) {
            next.unitRate = String(matched.ratePerBora);
          }
        }
        return next;
      })
    );
  };

  const handleAddLine = () => {
    if (draftRows.length >= 15) return;
    const usedIds = new Set(draftRows.map((r) => r.gradeId));
    const unitPreferred = mandiRates.filter(
      (r) => inferBusinessUnitId(r.businessUnitId, `${r.gradeName} ${r.nepalLabel}`) === billBusinessUnit
    );
    const nextItem =
      unitPreferred.find((r) => !usedIds.has(r.gradeId)) ||
      mandiRates.find((r) => !usedIds.has(r.gradeId)) ||
      unitPreferred[0] ||
      mandiRates[0];
    setDraftRows((prev) => [
      ...prev,
      makeDraftRow(prev.length + 1, nextItem?.gradeId || '', String(nextItem?.ratePerBora || 0)),
    ]);
  };

  const handleRemoveLine = (key: string) => {
    if (draftRows.length <= 1) return;
    setDraftRows((prev) => prev.filter((r) => r.key !== key));
  };

  const handleCreateBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setBillError('');
    const targetSellerId = sellerId || customerParties[0]?.id || sellers[0]?.id;
    if (!targetSellerId) {
      setBillError('Please select a Customer / Party first.');
      return;
    }
    if (billPreview.lineItems.length === 0 || billPreview.grandTotal <= 0) {
      setBillError('Add at least one product line with quantity and rate greater than zero.');
      return;
    }
    // Check available stock per grade across all lines
    const requestedByGrade = new Map<string, number>();
    for (const li of billPreview.lineItems) {
      requestedByGrade.set(li.gradeId, (requestedByGrade.get(li.gradeId) || 0) + li.qty);
    }
    for (const [gId, reqQty] of requestedByGrade.entries()) {
      const rateObj = mandiRates.find((r) => r.gradeId === gId);
      if (rateObj && reqQty > rateObj.availableBoras) {
        setBillError(
          `Only ${rateObj.availableBoras} units available in stock for ${rateObj.gradeName} (requested ${reqQty}).`
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const created = await createBulkBill({
        businessUnitId: billBusinessUnit,
        sellerId: targetSellerId,
        lineItems: builtDraftInputs,
        vatEnabled,
        vatRate: defaultVatRate,
        nagadPaid: Number(nagadPaid) || 0,
        deliveryMode,
        note,
      });
      setShowNewBillModal(false);
      setNote('');
      setInvoiceOrder(created);
    } catch (err) {
      setBillError(err instanceof Error ? err.message : 'Unable to generate bill.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvingOrder) return;
    const approved = await approvePortalOrder(approvingOrder.id, Number(approveCashInput) || 0);
    setApprovingOrder(null);
    if (approved) {
      setInvoiceOrder(approved);
    }
  };

  const invoiceSeller = invoiceOrder ? sellers.find((s) => s.id === invoiceOrder.sellerId) : undefined;
  const whatsappBillText = invoiceOrder ? buildWhatsAppBillText(invoiceOrder, invoiceSeller, settings) : '';
  const whatsappBillHref = invoiceOrder
    ? buildWhatsAppUrl(invoiceSeller?.whatsappPhone || invoiceOrder.sellerPhone || '', whatsappBillText)
    : '#';

  const handleCopyBillText = async () => {
    try {
      await navigator.clipboard.writeText(whatsappBillText);
      showToast('WhatsApp bill copied to clipboard.');
    } catch {
      showToast('Select text manually to copy.', 'info');
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
            {(
              [
                ['all', `All Bills (${scopedOrders.length})`],
                ['pending', `Pending (${scopedOrders.filter((o) => o.orderStatus === 'pending_approval').length})`],
                ['vat', '13% VAT Bills'],
                ['udhaar', 'Udhaar Due'],
                ['nagad', 'Nagad Paid'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setFilter(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap min-h-[34px] ${
                  filter === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 sm:w-56 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search bill, item or party..."
              aria-label="Search orders and invoices"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-[#15803D] focus:outline-none min-h-[40px]"
            />
          </div>
          <button
            type="button"
            onClick={openFreshBillModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <Plus className="h-4 w-4" />
            <span>New Sales Bill</span>
          </button>
        </div>
      </div>

      {/* Orders & Invoices Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-5 py-3">Invoice &amp; Customer</th>
                <th className="px-4 py-3">Items &amp; Tax Type</th>
                <th className="px-4 py-3 text-right">Total / Nagad / Udhaar</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-xs text-slate-500">
                    No sales bills match your current filter.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((ord) => {
                  const statusColor =
                    ord.orderStatus === 'pending_approval'
                      ? 'text-amber-700 font-semibold'
                      : ord.orderStatus === 'delivered'
                        ? 'text-emerald-700 font-medium'
                        : ord.orderStatus === 'cancelled'
                          ? 'text-red-600'
                          : 'text-slate-700 font-medium';
                  const unitLabel = getBusinessUnitLabel(
                    inferBusinessUnitId(ord.businessUnitId, ord.gradeName),
                    businessUnits
                  );
                  const lineCount = ord.lineItems?.length || 1;
                  const isVat = Boolean(ord.vatEnabled && (ord.vatAmount || 0) > 0);

                  return (
                    <tr key={ord.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900">{ord.sellerName}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          <span className="font-mono text-slate-700">{ord.invoiceNo}</span> · {ord.orderDate} ·{' '}
                          <span className="font-medium text-slate-700">{unitLabel}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="text-sm text-slate-900">
                          {lineCount > 1
                            ? `${ord.lineItems![0].gradeName} (+${lineCount - 1} items)`
                            : ord.gradeName}
                        </div>
                        <div className="font-mono text-xs text-slate-500 tabular-nums">
                          {ord.boras} Units ·{' '}
                          <span className={isVat ? 'font-semibold text-[#15803D]' : 'text-slate-600'}>
                            {isVat ? `13% VAT (${formatNpr(ord.vatAmount || 0)})` : 'PAN Bill'}
                          </span>
                          {(ord.discountAmount || 0) > 0 && (
                            <span> · Disc {formatNpr(ord.discountAmount || 0)}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                        <div className="text-sm font-semibold text-slate-900">{formatNpr(ord.totalAmount)}</div>
                        {ord.orderStatus === 'pending_approval' ? (
                          <div className="text-[11px] text-amber-700">Awaiting billing split</div>
                        ) : (
                          <div className="text-[11px] text-slate-500">
                            Nagad {formatNpr(ord.nagadPaid)} ·{' '}
                            <span className={ord.udhaarAdded > 0 ? 'text-red-700 font-semibold' : 'text-emerald-700'}>
                              Udhaar {formatNpr(ord.udhaarAdded)}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className={`text-xs capitalize ${statusColor}`}>
                          {ord.orderStatus.replace('_', ' ')}
                        </div>
                        <div className="text-[11px] text-slate-500 capitalize">
                          {ord.paymentStatus.replace('_', ' ')}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {ord.orderStatus === 'pending_approval' && (
                            <button
                              type="button"
                              onClick={() => {
                                setApprovingOrder(ord);
                                setApproveCashInput(String(Math.round(ord.totalAmount * 0.5)));
                              }}
                              className="rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap min-h-[34px]"
                            >
                              Approve &amp; Bill
                            </button>
                          )}
                          {ord.orderStatus === 'confirmed' && (
                            <button
                              type="button"
                              onClick={() => void updateOrderStatus(ord.id, 'dispatched')}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[34px]"
                            >
                              <Truck className="h-3.5 w-3.5" />
                              <span>Dispatch</span>
                            </button>
                          )}
                          {ord.orderStatus === 'dispatched' && (
                            <button
                              type="button"
                              onClick={() => void updateOrderStatus(ord.id, 'delivered')}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap min-h-[34px]"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Delivered</span>
                            </button>
                          )}
                          {ord.orderStatus !== 'pending_approval' && ord.orderStatus !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => setInvoiceOrder(ord)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-[#15803D] hover:bg-emerald-50 whitespace-nowrap min-h-[34px]"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              <span>Bill / WhatsApp</span>
                            </button>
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
      </div>

      {/* Modal: Multi-Item Sales Bill with Discount & Optional 13% Nepal VAT */}
      {showNewBillModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-4 backdrop-blur-xs">
          <div className="max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl border border-slate-200 bg-white sm:rounded-xl shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Create Multi-Item Sales Bill (Nagad / Udhaar / Optional 13% VAT)
                </h2>
                <p className="text-xs text-slate-500">
                  Deducts FIFO inventory, updates Customer Khata &amp; auto-posts Double-Entry Sales GL Voucher
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewBillModal(false)}
                aria-label="Close new bill modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateBill} className="space-y-4 p-6">
              {billError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {billError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="bill-unit" className="block text-xs font-semibold text-slate-700">
                    Karobar Business Unit
                  </label>
                  <select
                    id="bill-unit"
                    value={billBusinessUnit}
                    onChange={(e) => setBillBusinessUnit(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {businessUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="bill-seller" className="block text-xs font-semibold text-slate-700">
                    Customer / Party
                  </label>
                  <select
                    id="bill-seller"
                    value={sellerId || customerParties[0]?.id || ''}
                    onChange={(e) => setSellerId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {customerParties.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.shopName} (Udhaar {formatNpr(s.currentUdhaar)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="bill-delivery" className="block text-xs font-semibold text-slate-700">
                    Dispatch Mode
                  </label>
                  <select
                    id="bill-delivery"
                    value={deliveryMode}
                    onChange={(e) => setDeliveryMode(e.target.value as DeliveryMode)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="godown_pickup">Counter / Godown Pickup</option>
                    <option value="local_delivery">Local Delivery</option>
                  </select>
                </div>
              </div>

              {/* Multi-Item Lines Table */}
              <div className="rounded-lg border border-slate-200 overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
                  <span className="text-xs font-bold text-slate-800">
                    Bill Line Items ({draftRows.length} / 15)
                  </span>
                  <button
                    type="button"
                    disabled={draftRows.length >= 15}
                    onClick={handleAddLine}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-[#15803D] hover:bg-emerald-100 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Item Line</span>
                  </button>
                </div>

                <div className="divide-y divide-slate-100">
                  {draftRows.map((row, idx) => {
                    const matched = mandiRates.find((r) => r.gradeId === row.gradeId);
                    const lineNet = Math.max(
                      0,
                      (Number(row.qty) || 0) * (Number(row.unitRate) || 0) - (Number(row.discount) || 0)
                    );
                    return (
                      <div key={row.key} className="grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-12 sm:items-end">
                        <div className="sm:col-span-5">
                          <label
                            htmlFor={`bill-item-${idx}`}
                            className="block text-[11px] font-semibold text-slate-600"
                          >
                            Item #{idx + 1}{' '}
                            {matched && (
                              <span className="font-mono font-normal text-slate-500">
                                (Stock: {matched.availableBoras})
                              </span>
                            )}
                          </label>
                          <select
                            id={`bill-item-${idx}`}
                            value={row.gradeId}
                            onChange={(e) => handleRowChange(row.key, { gradeId: e.target.value })}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                          >
                            {mandiRates.map((r) => (
                              <option key={r.gradeId} value={r.gradeId}>
                                {r.gradeName} ({r.availableBoras} avail.)
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="grid grid-cols-3 gap-2 sm:col-span-5">
                          <div>
                            <label
                              htmlFor={`bill-qty-${idx}`}
                              className="block text-[11px] font-semibold text-slate-600"
                            >
                              Qty
                            </label>
                            <input
                              id={`bill-qty-${idx}`}
                              type="number"
                              min="1"
                              required
                              value={row.qty}
                              onChange={(e) => handleRowChange(row.key, { qty: e.target.value })}
                              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 font-mono text-xs tabular-nums"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`bill-rate-${idx}`}
                              className="block text-[11px] font-semibold text-slate-600"
                            >
                              Rate (Rs.)
                            </label>
                            <input
                              id={`bill-rate-${idx}`}
                              type="number"
                              min="1"
                              required
                              value={row.unitRate}
                              onChange={(e) => handleRowChange(row.key, { unitRate: e.target.value })}
                              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 font-mono text-xs tabular-nums"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`bill-disc-${idx}`}
                              className="block text-[11px] font-semibold text-slate-600"
                            >
                              Disc (Rs.)
                            </label>
                            <input
                              id={`bill-disc-${idx}`}
                              type="number"
                              min="0"
                              value={row.discount}
                              onChange={(e) => handleRowChange(row.key, { discount: e.target.value })}
                              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 font-mono text-xs tabular-nums"
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 sm:col-span-2 sm:justify-end">
                          <div className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                            {formatNpr(lineNet)}
                          </div>
                          <button
                            type="button"
                            disabled={draftRows.length <= 1}
                            onClick={() => handleRemoveLine(row.key)}
                            aria-label={`Remove line ${idx + 1}`}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Optional 13% Nepal VAT Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    id="bill-vat-toggle"
                    type="checkbox"
                    checked={vatEnabled}
                    onChange={(e) => setVatEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-[#15803D]"
                  />
                  <span>Apply {defaultVatRate}% Nepal VAT (Generate Tax Invoice)</span>
                </label>
                <span className="font-mono text-xs font-semibold text-slate-700 tabular-nums">
                  {vatEnabled ? `VAT Tax Invoice · +${formatNpr(billPreview.vatAmount)}` : 'PAN Bill (No VAT)'}
                </span>
              </div>

              {/* Nagad vs Udhaar Payment Split */}
              <div className="border-t border-slate-200 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="bill-nagad" className="text-xs font-semibold text-slate-700">
                    Cash Received Today — Nagad (Rs.)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setNagadPaid(String(billPreview.grandTotal))}
                      className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Full Nagad
                    </button>
                    <button
                      type="button"
                      onClick={() => setNagadPaid(String(Math.round(billPreview.grandTotal / 2)))}
                      className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      50% Cash
                    </button>
                    <button
                      type="button"
                      onClick={() => setNagadPaid('0')}
                      className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Full Udhaar
                    </button>
                  </div>
                </div>
                <input
                  id="bill-nagad"
                  type="number"
                  min="0"
                  max={billPreview.grandTotal}
                  value={nagadPaid}
                  onChange={(e) => setNagadPaid(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
              </div>

              {/* Bill Summary */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Gross Subtotal ({billPreview.totalQty} units)</span>
                  <span className="font-mono tabular-nums">{formatNpr(billPreview.grossAmount)}</span>
                </div>
                {billPreview.discountAmount > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Line Discounts</span>
                    <span className="font-mono tabular-nums">-{formatNpr(billPreview.discountAmount)}</span>
                  </div>
                )}
                {vatEnabled && (
                  <>
                    <div className="flex justify-between text-slate-600">
                      <span>Taxable Amount</span>
                      <span className="font-mono tabular-nums">{formatNpr(billPreview.subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-slate-700 font-medium">
                      <span>Nepal VAT ({defaultVatRate}%)</span>
                      <span className="font-mono tabular-nums">{formatNpr(billPreview.vatAmount)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between border-t border-slate-200 pt-2">
                  <span className="font-bold text-slate-900">Grand Total Sales Bill</span>
                  <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {formatNpr(billPreview.grandTotal)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Nagad Received</span>
                  <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                    {formatNpr(billPreview.nagadPaid)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Added to Khata Udhaar</span>
                  <span className="font-mono font-semibold text-red-700 tabular-nums">
                    {formatNpr(billPreview.udhaarAdded)}
                  </span>
                </div>
                {selectedSeller && (
                  <div className="flex justify-between border-t border-slate-200 pt-2">
                    <span className="text-slate-600">
                      New Total Udhaar (Limit {formatNpr(selectedSeller.creditLimit)})
                    </span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        billPreview.exceedsLimit ? 'text-red-700' : 'text-slate-900'
                      }`}
                    >
                      {formatNpr(billPreview.projectedUdhaar)}
                    </span>
                  </div>
                )}
                {billPreview.exceedsLimit && (
                  <div className="flex items-center gap-2 rounded-md bg-amber-50 border border-amber-200 p-2 text-amber-800">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>Warning: This bill exceeds the customer&apos;s configured Credit Limit.</span>
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="bill-note" className="block text-xs font-semibold text-slate-700">
                  Challan / Dispatch Note (Optional)
                </label>
                <input
                  id="bill-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Stationery counter delivery / Tempo Ba 1 Ha 2231"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowNewBillModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 min-h-[40px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#15803D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 min-h-[40px]"
                >
                  {submitting ? 'Generating...' : 'Generate Bill & Auto-Post GL'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Approve Seller Portal Request */}
      {approvingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="font-display text-base font-bold text-slate-900">
                Approve Portal Order — {approvingOrder.invoiceNo}
              </h3>
              <button
                type="button"
                onClick={() => setApprovingOrder(null)}
                aria-label="Close approval modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmApproval} className="space-y-4 p-5">
              <div className="text-xs text-slate-600 space-y-1">
                <div>
                  Buyer: <strong className="text-slate-900">{approvingOrder.sellerName}</strong>
                </div>
                <div>
                  Order: <strong className="text-slate-900">{approvingOrder.boras} Units</strong> of{' '}
                  {approvingOrder.gradeName}
                </div>
                <div>
                  Bill Total:{' '}
                  <strong className="font-mono text-sm text-slate-900">
                    {formatNpr(approvingOrder.totalAmount)}
                  </strong>
                </div>
              </div>

              <div>
                <label htmlFor="approve-cash" className="block text-xs font-semibold text-slate-700">
                  Cash (Nagad) Collected on Approval (Rs.)
                </label>
                <input
                  id="approve-cash"
                  type="number"
                  min="0"
                  max={approvingOrder.totalAmount}
                  value={approveCashInput}
                  onChange={(e) => setApproveCashInput(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
                <div className="mt-1 text-xs text-slate-500 tabular-nums">
                  Balance added to Khata Udhaar:{' '}
                  <strong className="font-mono text-red-700">
                    {formatNpr(Math.max(0, approvingOrder.totalAmount - (Number(approveCashInput) || 0)))}
                  </strong>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setApprovingOrder(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
                >
                  Confirm &amp; Post to Khata + GL
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Printable Multi-Item Tax/PAN Invoice + One-Tap WhatsApp Billing */}
      {invoiceOrder && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-slate-200 bg-white sm:rounded-xl shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 print:hidden">
              <h3 className="font-display text-base font-bold text-slate-900">
                {invoiceOrder.vatEnabled && (invoiceOrder.vatAmount || 0) > 0
                  ? 'VAT Tax Invoice & WhatsApp Bill'
                  : 'PAN Sales Bill & WhatsApp Challan'}
              </h3>
              <button
                type="button"
                onClick={() => setInvoiceOrder(null)}
                aria-label="Close invoice modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* Printable Invoice Surface */}
              <div
                id="printable-invoice"
                className="rounded-lg border border-slate-200 bg-white p-5 text-xs text-slate-800"
              >
                <div className="flex items-start justify-between border-b border-slate-200 pb-3">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#15803D]">
                      {invoiceOrder.vatEnabled && (invoiceOrder.vatAmount || 0) > 0
                        ? 'TAX INVOICE (13% NEPAL VAT)'
                        : 'PAN BILL / SALES INVOICE'}
                    </div>
                    <div className="mt-0.5 font-display text-base font-bold text-[#0D241C]">
                      {settings.firmName}
                    </div>
                    <div className="mt-0.5 text-slate-500">{settings.godownAddress}</div>
                    {settings.panVatNo && (
                      <div className="font-mono text-[11px] text-slate-500">PAN/VAT: {settings.panVatNo}</div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-sm font-bold text-slate-900">{invoiceOrder.invoiceNo}</div>
                    <div className="text-slate-500">{invoiceOrder.orderDate}</div>
                    <div className="mt-0.5 text-[11px] font-medium text-slate-600">
                      {getBusinessUnitLabel(
                        inferBusinessUnitId(invoiceOrder.businessUnitId, invoiceOrder.gradeName),
                        businessUnits
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex justify-between border-b border-slate-100 pb-3">
                  <div>
                    <div className="text-slate-500">Billed To</div>
                    <div className="font-semibold text-slate-900">{invoiceOrder.sellerName}</div>
                    {invoiceSeller && (
                      <div className="text-slate-500">
                        {invoiceSeller.ownerName} · {invoiceSeller.whatsappPhone}
                        {invoiceSeller.panVatNo ? ` · PAN: ${invoiceSeller.panVatNo}` : ''}
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="text-slate-500">Dispatch</div>
                    <div className="font-medium text-slate-900">
                      {invoiceOrder.deliveryMode === 'godown_pickup' ? 'Counter / Godown Pickup' : 'Local Delivery'}
                    </div>
                    {invoiceOrder.autoVoucherId && (
                      <div className="mt-0.5 text-[10px] font-semibold text-[#15803D]">
                        GL Auto-Posted
                      </div>
                    )}
                  </div>
                </div>

                <table className="mt-3 w-full text-left">
                  <thead className="border-b border-slate-200 text-[11px] text-slate-500">
                    <tr>
                      <th className="py-1.5">Product / Item</th>
                      <th className="py-1.5 text-right">Qty</th>
                      <th className="py-1.5 text-right">Rate</th>
                      <th className="py-1.5 text-right">Disc</th>
                      <th className="py-1.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoiceOrder.lineItems && invoiceOrder.lineItems.length > 0 ? (
                      invoiceOrder.lineItems.map((li, idx) => (
                        <tr key={`${li.gradeId}-${idx}`} className="border-b border-slate-100">
                          <td className="py-2 font-medium text-slate-900">{li.gradeName}</td>
                          <td className="py-2 text-right font-mono tabular-nums">{li.qty}</td>
                          <td className="py-2 text-right font-mono tabular-nums">{formatNpr(li.unitRate)}</td>
                          <td className="py-2 text-right font-mono tabular-nums text-slate-500">
                            {li.discount > 0 ? `-${formatNpr(li.discount)}` : '—'}
                          </td>
                          <td className="py-2 text-right font-mono font-semibold tabular-nums">
                            {formatNpr(li.lineTotal)}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr className="border-b border-slate-100">
                        <td className="py-2.5 font-medium text-slate-900">{invoiceOrder.gradeName}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums">{invoiceOrder.boras}</td>
                        <td className="py-2.5 text-right font-mono tabular-nums">
                          {formatNpr(invoiceOrder.ratePerBora)}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-slate-500">—</td>
                        <td className="py-2.5 text-right font-mono font-semibold tabular-nums">
                          {formatNpr(invoiceOrder.totalAmount)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>

                <div className="mt-3 space-y-1.5 border-t border-slate-200 pt-3">
                  {(invoiceOrder.discountAmount || 0) > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Total Discount</span>
                      <span className="font-mono tabular-nums">-{formatNpr(invoiceOrder.discountAmount || 0)}</span>
                    </div>
                  )}
                  {invoiceOrder.vatEnabled && (invoiceOrder.vatAmount || 0) > 0 && (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span>Taxable Amount</span>
                        <span className="font-mono tabular-nums">
                          {formatNpr(invoiceOrder.subtotal ?? invoiceOrder.totalAmount - (invoiceOrder.vatAmount || 0))}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-700">
                        <span>Nepal VAT ({invoiceOrder.vatRate ?? 13}%)</span>
                        <span className="font-mono tabular-nums">{formatNpr(invoiceOrder.vatAmount || 0)}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between font-bold text-slate-900">
                    <span>Grand Total Bill</span>
                    <span className="font-mono tabular-nums">{formatNpr(invoiceOrder.totalAmount)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Cash (Nagad) Paid</span>
                    <span className="font-mono tabular-nums">{formatNpr(invoiceOrder.nagadPaid)}</span>
                  </div>
                  <div className="flex justify-between text-red-700">
                    <span>Added to Udhaar Khata</span>
                    <span className="font-mono tabular-nums">{formatNpr(invoiceOrder.udhaarAdded)}</span>
                  </div>
                  {invoiceSeller && (
                    <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-slate-900">
                      <span>Updated Customer Khata Due</span>
                      <span className="font-mono tabular-nums">{formatNpr(invoiceSeller.currentUdhaar)}</span>
                    </div>
                  )}
                </div>

                {settings.invoiceFooter && (
                  <p className="mt-4 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
                    {settings.invoiceFooter}
                  </p>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col gap-2.5 sm:flex-row print:hidden">
                <a
                  href={whatsappBillHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#15803D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] transition-colors min-h-[44px]"
                >
                  <MessageCircle className="h-4 w-4 shrink-0" />
                  <span>Send Bill on WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyBillText()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  <Copy className="h-4 w-4" />
                  <span>Copy Text</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  <Printer className="h-4 w-4" />
                  <span>Print / PDF</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
