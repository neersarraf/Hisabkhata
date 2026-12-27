import React, { useState } from 'react';
import { AlertTriangle, ArrowRight, Database, Package, Receipt, Trash2, Truck, Users } from 'lucide-react';
import type { AdminTab } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import { computeKhataAging, formatNpr, getBatchFreshness, getSellerDueDays, getTodayIso } from '../utils/mandiLogic';
import {
  computeRojmelReport,
  computeSalesPurchaseVatRegister,
  computeSupplierPayableAging,
  getBusinessUnitLabel,
  inferBusinessUnitId,
} from '../utils/karobarLogic';

interface AdminOverviewProps {
  onNavigate: (tab: AdminTab) => void;
  onOpenNewBill: () => void;
  onOpenNewShipment: () => void;
}

export const AdminOverview: React.FC<AdminOverviewProps> = ({
  onNavigate,
  onOpenNewBill,
  onOpenNewShipment,
}) => {
  const {
    mode,
    orders,
    sellers,
    stockBatches,
    shipments,
    spoilageLogs,
    glAccounts,
    vouchers,
    returnNotes,
    expenses,
    staffMembers,
    activeBusinessUnit,
    businessUnits,
    seedCloudWithSampleData,
    clearAllWorkspaceData,
    mandiRates,
  } = useMandiStore();
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const scopedOrders = orders.filter((o) => {
    if (activeBusinessUnit === 'all') return true;
    return inferBusinessUnitId(o.businessUnitId, o.gradeName) === activeBusinessUnit;
  });

  const scopedBatches = stockBatches.filter((b) => {
    if (activeBusinessUnit === 'all') return true;
    return inferBusinessUnitId(b.businessUnitId, b.gradeName) === activeBusinessUnit;
  });

  const scopedExpenses = expenses.filter(
    (e) => activeBusinessUnit === 'all' || e.businessUnitId === activeBusinessUnit
  );

  const fulfilledOrders = scopedOrders.filter(
    (o) => o.orderStatus !== 'pending_approval' && o.orderStatus !== 'cancelled'
  );
  const pendingOrders = scopedOrders.filter((o) => o.orderStatus === 'pending_approval');

  const totalSales = fulfilledOrders.reduce((sum, o) => sum + o.totalAmount, 0);
  const totalNagad = fulfilledOrders.reduce((sum, o) => sum + o.nagadPaid, 0);
  const totalEstimatedCost = fulfilledOrders.reduce((sum, o) => sum + (o.estimatedCost || 0), 0);
  const spoilageLoss = spoilageLogs.reduce((sum, s) => sum + s.estimatedLossNpr, 0);
  const expenseTotal = scopedExpenses.reduce((sum, e) => sum + e.amount, 0);
  const netMargin = totalSales - totalEstimatedCost - spoilageLoss;
  const marginPct = totalSales > 0 ? ((netMargin / totalSales) * 100).toFixed(1) : '0.0';

  const activeBatches = scopedBatches.filter((b) => b.status === 'active' && b.remainingBoras > 0);
  const totalBoras = activeBatches.reduce((sum, b) => sum + b.remainingBoras, 0);
  const totalGoti = activeBatches.reduce((sum, b) => sum + b.remainingBoras * b.piecesPerBora, 0);
  const agingBatches = activeBatches.filter((b) => getBatchFreshness(b.arrivalDate).level !== 'fresh');

  const aging = computeKhataAging(sellers);
  const rojmel = computeRojmelReport(glAccounts, vouchers, undefined, undefined, activeBusinessUnit);
  const vatReport = computeSalesPurchaseVatRegister(
    orders,
    shipments,
    returnNotes,
    undefined,
    undefined,
    activeBusinessUnit
  );
  const supplierPayables = computeSupplierPayableAging(shipments, getTodayIso(), activeBusinessUnit);
  const activeStaff = staffMembers.filter(
    (s) => s.status === 'active' && (activeBusinessUnit === 'all' || s.businessUnitId === activeBusinessUnit || s.businessUnitId === 'shared')
  );
  const monthlySalaryCommitment = activeStaff.reduce((sum, s) => sum + s.monthlySalary, 0);
  const scopeLabel = getBusinessUnitLabel(activeBusinessUnit, businessUnits);

  const isWorkspaceEmpty =
    sellers.length === 0 &&
    shipments.length === 0 &&
    stockBatches.length === 0 &&
    orders.length === 0 &&
    vouchers.length === 0 &&
    expenses.length === 0 &&
    mandiRates.length === 0;

  const handleConfirmClear = async () => {
    setClearing(true);
    try {
      await clearAllWorkspaceData();
      setConfirmClearOpen(false);
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Clean empty-workspace onboarding */}
      {isWorkspaceEmpty && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Fresh Workspace Ready — Zero Demo Entries
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Your ERP starts completely clean at Rs. 0 with standard Chart of Accounts ready. Start entering your
                real products, parties, purchases, and daily bills below.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 shrink-0">
              {mode === 'cloud' && glAccounts.length === 0 && (
                <button
                  type="button"
                  onClick={() => void seedCloudWithSampleData()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0D241C] px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap min-h-[42px]"
                >
                  <Database className="h-4 w-4" />
                  <span>Initialize Clean GL (Rs. 0)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('godown')}
                className="inline-flex items-center gap-2 rounded-lg bg-[#15803D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] transition-colors whitespace-nowrap min-h-[42px]"
              >
                <Package className="h-4 w-4" />
                <span>Add First Product</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('sellers')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap min-h-[42px]"
              >
                <Users className="h-4 w-4" />
                <span>Add Party / Customer</span>
              </button>
              <button
                type="button"
                onClick={onOpenNewShipment}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap min-h-[42px]"
              >
                <Truck className="h-4 w-4" />
                <span>Log First Purchase</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Primary KPI Strip — single-elevation flat surface with clean hairline dividers */}
      <section aria-label="Key business metrics" className="rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Sales Volume ({scopeLabel})</div>
            <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatNpr(totalSales)}
            </div>
            <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
              Nagad {formatNpr(totalNagad)} · {fulfilledOrders.length} bills
            </div>
          </div>

          <div className="p-5 sm:border-l sm:border-slate-200 lg:border-l-0">
            <div className="text-xs font-medium text-slate-500">Market Udhaar Khata</div>
            <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatNpr(aging.totalUdhaar)}
            </div>
            <div className="mt-1.5 text-xs tabular-nums">
              <span className={aging.overdueSellerCount > 0 ? 'font-semibold text-red-700' : 'text-slate-500'}>
                {aging.overdueSellerCount > 0
                  ? `${aging.overdueSellerCount} buyers overdue 15d+`
                  : 'All accounts within 15 days'}
              </span>
            </div>
          </div>

          <div className="p-5 sm:border-t sm:border-slate-200 lg:border-t-0">
            <div className="text-xs font-medium text-slate-500">Live Inventory Stock</div>
            <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {totalBoras.toLocaleString('en-IN')} Units
            </div>
            <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
              {totalGoti.toLocaleString('en-IN')} Pcs · {activeBatches.length} active batches
            </div>
          </div>

          <div className="p-5 sm:border-l sm:border-t sm:border-slate-200 lg:border-l-0 lg:border-t-0">
            <div className="text-xs font-medium text-slate-500">Est. Gross Trading Margin</div>
            <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#15803D] tabular-nums">
              {formatNpr(netMargin)}
            </div>
            <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
              {marginPct}% margin · Expenses {formatNpr(expenseTotal)}
            </div>
          </div>
        </div>
      </section>

      {/* Secondary Karobar Health Row: Rojmel Cash, 13% VAT, Supplier Payables, Staff Payroll */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('expenses')}
          className="rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-emerald-300 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Rojmel Cash &amp; Bank</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#15803D]" />
          </div>
          <div className="mt-1.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {formatNpr(rojmel.totalLiquidClosing)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            Cash {formatNpr(rojmel.closingCash)} · Bank {formatNpr(rojmel.closingBank)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-emerald-300 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Nepal 13% VAT Position</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#15803D]" />
          </div>
          <div
            className={`mt-1.5 font-mono text-lg font-bold tabular-nums ${
              vatReport.netVatPayable > 0 ? 'text-amber-700' : 'text-[#15803D]'
            }`}
          >
            {formatNpr(Math.abs(vatReport.netVatPayable))}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {vatReport.netVatPayable >= 0 ? 'Net VAT Payable' : 'VAT Credit Receivable'} · Out{' '}
            {formatNpr(vatReport.netOutputVat)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-emerald-300 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Supplier Payables Due</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#15803D]" />
          </div>
          <div className="mt-1.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {formatNpr(supplierPayables.totalPayable)}
          </div>
          <div className="mt-1 text-[11px] tabular-nums">
            <span className={supplierPayables.overduePayable > 0 ? 'font-semibold text-red-700' : 'text-slate-500'}>
              {supplierPayables.overduePayable > 0
                ? `${formatNpr(supplierPayables.overduePayable)} overdue`
                : 'No overdue supplier bills'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('payroll')}
          className="rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-emerald-300 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Staff &amp; Monthly Payroll</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#15803D]" />
          </div>
          <div className="mt-1.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {formatNpr(monthlySalaryCommitment)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {activeStaff.length} active staff across {scopeLabel}
          </div>
        </button>
      </section>

      {/* Action Split: Pending Seller Portal Requests + Godown Freshness Alerts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Pending Portal Orders */}
        <section className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                Pending Seller Portal Orders
              </h2>
              <p className="text-xs text-slate-500">
                Bulk requests placed by market sellers awaiting godown confirmation
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] hover:underline whitespace-nowrap"
            >
              <span>Open Billing</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {pendingOrders.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <p className="text-sm font-medium text-slate-700">No pending portal order requests</p>
              <p className="mt-1 text-xs text-slate-500">
                New bulk orders submitted from the Bulk Seller Portal appear here in real time.
              </p>
              <button
                type="button"
                onClick={onOpenNewBill}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Receipt className="h-3.5 w-3.5" />
                <span>Create Walk-in Bulk Bill</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-50/60 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <span className="truncate">{ord.sellerName}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {ord.invoiceNo} · {ord.gradeName} ·{' '}
                      <span className="font-mono font-medium text-slate-800 tabular-nums">
                        {ord.boras} Bora
                      </span>{' '}
                      · {ord.deliveryMode === 'godown_pickup' ? 'Godown Pickup' : 'Local Delivery'}
                    </div>
                    {ord.note && <div className="mt-1 text-xs text-slate-600">Note: {ord.note}</div>}
                  </div>
                  <div className="flex items-center justify-between gap-4 sm:justify-end shrink-0">
                    <div className="text-right">
                      <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {formatNpr(ord.totalAmount)}
                      </div>
                      <div className="text-[11px] font-medium text-amber-700">Pending Approval</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('billing')}
                      className="rounded-lg bg-[#15803D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition-colors whitespace-nowrap min-h-[40px]"
                    >
                      Approve &amp; Bill
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Perishable Batch Watch */}
        <section className="rounded-xl border border-slate-200 bg-white lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                FIFO Freshness Watch
              </h2>
              <p className="text-xs text-slate-500">Clear oldest batches first to cut spoilage loss</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('godown')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] hover:underline whitespace-nowrap"
            >
              <span>Godown Stock</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {agingBatches.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <Package className="mx-auto h-6 w-6 text-emerald-600" />
              <p className="mt-2 text-sm font-medium text-slate-700">All godown batches are fresh</p>
              <p className="mt-1 text-xs text-slate-500">
                No active batches have crossed the 5-day freshness threshold.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {agingBatches.map((batch) => {
                const freshness = getBatchFreshness(batch.arrivalDate);
                return (
                  <div
                    key={batch.id}
                    className="flex items-center justify-between gap-3 px-5 py-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <AlertTriangle
                          className={`h-4 w-4 shrink-0 ${
                            freshness.level === 'critical' ? 'text-red-600' : 'text-amber-600'
                          }`}
                        />
                        <span className="font-mono text-xs">{batch.batchCode}</span>
                        <span className="truncate">{batch.gradeName}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {batch.origin} · Arrived {batch.arrivalDate}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {batch.remainingBoras} Bora
                      </div>
                      <div
                        className={`text-[11px] font-semibold ${
                          freshness.level === 'critical' ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {freshness.label}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Top Wholesale Buyers & Khata Summary Table */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900">
              Wholesale Buyers &amp; Khata Standing
            </h2>
            <p className="text-xs text-slate-500">
              Live credit limit utilization across Kathmandu, Lalitpur &amp; Pokhara mandi buyers
            </p>
          </div>
          <div className="flex items-center gap-3">
            {!isWorkspaceEmpty && (
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear All Entries</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('khata')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] hover:underline whitespace-nowrap"
            >
              <span>Full Khata Ledger</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-5 py-3">Buyer Shop &amp; Market</th>
                <th className="px-4 py-3 text-right">Total Purchases</th>
                <th className="px-4 py-3 text-right">Credit Limit</th>
                <th className="px-4 py-3 text-right">Current Udhaar</th>
                <th className="px-5 py-3 text-right">Aging Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sellers.filter((s) => (s.partyType || 'customer') === 'customer').length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-500">
                    No customer parties added yet. Go to <strong>Parties &amp; Customers</strong> to add your first buyer.
                  </td>
                </tr>
              ) : (
                sellers
                  .filter((s) => (s.partyType || 'customer') === 'customer')
                  .map((s) => {
                    const dueDays = getSellerDueDays(s);
                    const statusText =
                      s.currentUdhaar === 0
                        ? 'Settled'
                        : dueDays >= 15
                          ? `Overdue ${dueDays}d`
                          : dueDays >= 8
                            ? `Due ${dueDays}d`
                            : `Active ${dueDays}d`;
                    const statusColor =
                      s.currentUdhaar === 0
                        ? 'text-emerald-700'
                        : dueDays >= 15
                          ? 'text-red-700 font-semibold'
                          : dueDays >= 8
                            ? 'text-amber-700 font-medium'
                            : 'text-slate-600';

                    return (
                      <tr key={s.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="px-5 py-3.5">
                          <div className="font-medium text-slate-900">{s.shopName}</div>
                          <div className="text-xs text-slate-500">
                            {s.ownerName} · {s.marketArea}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                          {formatNpr(s.totalPurchases)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-500 tabular-nums">
                          {formatNpr(s.creditLimit)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {formatNpr(s.currentUdhaar)}
                        </td>
                        <td className={`px-5 py-3.5 text-right text-xs ${statusColor}`}>{statusText}</td>
                      </tr>
                    );
                  })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Inline Confirmation Modal to Wipe Old / Demo Entries */}
      {confirmClearOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h3 className="font-display text-base font-bold text-slate-900">
              Clear All Demo &amp; Existing Entries?
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              This will delete all bills, purchases, stock batches, parties, vouchers, expenses, returns, and staff
              entries from your {mode === 'cloud' ? 'Firebase Cloud Database' : 'local workspace'}, and reset your
              standard Chart of Accounts to Rs. 0 so you can start completely fresh.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={clearing}
                onClick={() => setConfirmClearOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={() => void handleConfirmClear()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{clearing ? 'Clearing...' : 'Yes, Delete All Entries'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
