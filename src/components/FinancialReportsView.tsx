import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, MessageCircle, Printer, X } from 'lucide-react';
import { useMandiStore } from '../context/MandiStoreContext';
import { formatNpr, getSellerDueDays, getTodayIso } from '../utils/mandiLogic';
import {
  buildCsv,
  computeBalanceSheet,
  computeProfitAndLoss,
  computeTrialBalance,
  downloadCsv,
} from '../utils/accountingLogic';
import {
  addDaysIso,
  computeBusinessWisePnL,
  computeSalesPurchaseVatRegister,
  computeStockValuationReport,
  computeSupplierPayableAging,
  getBusinessUnitLabel,
  isDateInRange,
  type SupplierPayableRow,
} from '../utils/karobarLogic';
import { buildWhatsAppReminderText, buildWhatsAppUrl } from '../utils/whatsapp';

type ReportTab =
  | 'trial_balance'
  | 'pnl'
  | 'business_pnl'
  | 'balance_sheet'
  | 'vat_register'
  | 'stock_valuation'
  | 'customer_aging'
  | 'supplier_aging';

const REPORT_TABS: Array<{ id: ReportTab; label: string }> = [
  { id: 'trial_balance', label: 'Trial Balance' },
  { id: 'pnl', label: 'Profit & Loss' },
  { id: 'business_pnl', label: 'Business-wise P&L' },
  { id: 'balance_sheet', label: 'Balance Sheet' },
  { id: 'vat_register', label: 'Sales/Purchase & VAT' },
  { id: 'stock_valuation', label: 'Stock Valuation & Margin' },
  { id: 'customer_aging', label: 'Customer Aging' },
  { id: 'supplier_aging', label: 'Supplier Payables' },
];

export const FinancialReportsView: React.FC = () => {
  const {
    glAccounts,
    vouchers,
    sellers,
    orders,
    shipments,
    returnNotes,
    mandiRates,
    stockBatches,
    settings,
    activeBusinessUnit,
    businessUnits,
    recordSupplierPayment,
  } = useMandiStore();

  const [activeReport, setActiveReport] = useState<ReportTab>('trial_balance');
  const [includeZero, setIncludeZero] = useState(false);
  const [datePreset, setDatePreset] = useState<'all' | 'month' | '30d' | '7d' | 'custom'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Inline Supplier Payable Settlement Modal
  const [payingRow, setPayingRow] = useState<SupplierPayableRow | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<'cash' | 'bank'>('bank');
  const [payNote, setPayNote] = useState('');

  const effectiveRange = useMemo(() => {
    const today = getTodayIso();
    if (datePreset === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
    if (datePreset === '30d') return { from: addDaysIso(today, -29), to: today };
    if (datePreset === '7d') return { from: addDaysIso(today, -6), to: today };
    if (datePreset === 'custom') return { from: fromDate || undefined, to: toDate || undefined };
    return { from: undefined, to: undefined };
  }, [datePreset, fromDate, toDate]);

  // As-of vouchers for cumulative statements (Trial Balance & Balance Sheet)
  const asOfVouchers = useMemo(() => {
    return vouchers.filter((v) => !effectiveRange.to || v.voucherDate <= effectiveRange.to);
  }, [vouchers, effectiveRange.to]);

  // Period vouchers for P&L
  const periodVouchers = useMemo(() => {
    return vouchers.filter((v) => isDateInRange(v.voucherDate, effectiveRange.from, effectiveRange.to));
  }, [vouchers, effectiveRange]);

  const trialBalance = useMemo(
    () => computeTrialBalance(glAccounts, asOfVouchers, includeZero),
    [glAccounts, includeZero, asOfVouchers]
  );

  const pnl = useMemo(
    () => computeProfitAndLoss(glAccounts, periodVouchers),
    [glAccounts, periodVouchers]
  );

  const businessPnL = useMemo(
    () =>
      computeBusinessWisePnL(
        glAccounts,
        vouchers,
        businessUnits,
        effectiveRange.from,
        effectiveRange.to
      ),
    [glAccounts, vouchers, businessUnits, effectiveRange]
  );

  const balanceSheet = useMemo(
    () => computeBalanceSheet(glAccounts, asOfVouchers),
    [glAccounts, asOfVouchers]
  );

  const vatRegister = useMemo(
    () =>
      computeSalesPurchaseVatRegister(
        orders,
        shipments,
        returnNotes,
        effectiveRange.from,
        effectiveRange.to,
        activeBusinessUnit
      ),
    [orders, shipments, returnNotes, effectiveRange, activeBusinessUnit]
  );

  const stockValuation = useMemo(
    () => computeStockValuationReport(mandiRates, stockBatches, orders, activeBusinessUnit),
    [mandiRates, stockBatches, orders, activeBusinessUnit]
  );

  const supplierAging = useMemo(
    () => computeSupplierPayableAging(shipments, getTodayIso(), activeBusinessUnit),
    [shipments, activeBusinessUnit]
  );

  const customerAgingRows = useMemo(() => {
    const today = getTodayIso();
    return sellers
      .filter((s) => (s.partyType || 'customer') === 'customer')
      .map((s) => {
        const days = getSellerDueDays(s, today);
        const bucket =
          s.currentUdhaar <= 0
            ? ('settled' as const)
            : days >= 15
              ? ('overdue' as const)
              : days >= 8
                ? ('aging' as const)
                : ('fresh' as const);
        const label =
          bucket === 'settled'
            ? 'Settled'
            : bucket === 'overdue'
              ? `Overdue (${days}d)`
              : bucket === 'aging'
                ? `Aging (${days}d)`
                : `Current (${days}d)`;
        const utilization =
          s.creditLimit > 0 ? Math.round((s.currentUdhaar / s.creditLimit) * 100) : 0;
        return { seller: s, aging: { bucket, days, label }, utilization };
      })
      .sort((a, b) => b.seller.currentUdhaar - a.seller.currentUdhaar);
  }, [sellers]);

  const handleSettleSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingRow) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    await recordSupplierPayment(payingRow.shipmentId, amt, payMode, payNote);
    setPayingRow(null);
    setPayAmount('');
    setPayNote('');
  };

  const handleExportActiveCsv = () => {
    const today = getTodayIso();
    if (activeReport === 'trial_balance') {
      const csv = buildCsv(
        ['GL Code', 'Account Name', 'Group', 'Closing Debit (NPR)', 'Closing Credit (NPR)'],
        [
          ...trialBalance.rows.map((r) => [
            r.account.code,
            r.account.name,
            r.account.group,
            r.closingDebit,
            r.closingCredit,
          ]),
          ['TOTAL', '', '', trialBalance.totalDebit, trialBalance.totalCredit],
        ]
      );
      downloadCsv(`trial-balance-${today}.csv`, csv);
      return;
    }

    if (activeReport === 'pnl') {
      const csv = buildCsv(
        ['Section', 'GL Code', 'Account Name', 'Amount (NPR)'],
        [
          ...pnl.incomeRows.map((r) => ['Income', r.account.code, r.account.name, r.closingCredit - r.closingDebit]),
          ['TOTAL INCOME', '', '', pnl.totalIncome],
          ...pnl.expenseRows.map((r) => ['Expense', r.account.code, r.account.name, r.closingDebit - r.closingCredit]),
          ['TOTAL EXPENSE', '', '', pnl.totalExpense],
          ['NET PROFIT / (LOSS)', '', '', pnl.netProfit],
        ]
      );
      downloadCsv(`profit-and-loss-${today}.csv`, csv);
      return;
    }

    if (activeReport === 'business_pnl') {
      const csv = buildCsv(
        ['Business Unit', 'Revenue (NPR)', 'Direct Purchases (NPR)', 'Operating Expenses (NPR)', 'Net Profit (NPR)', 'Margin %'],
        [
          ...businessPnL.columns.map((c) => [
            c.unitName,
            c.revenue,
            c.directPurchases,
            c.operatingExpenses,
            c.netProfit,
            `${c.marginPct}%`,
          ]),
          [
            businessPnL.combined.unitName,
            businessPnL.combined.revenue,
            businessPnL.combined.directPurchases,
            businessPnL.combined.operatingExpenses,
            businessPnL.combined.netProfit,
            `${businessPnL.combined.marginPct}%`,
          ],
        ]
      );
      downloadCsv(`business-wise-pnl-${today}.csv`, csv);
      return;
    }

    if (activeReport === 'balance_sheet') {
      const csv = buildCsv(
        ['Section', 'GL Code', 'Account Name', 'Amount (NPR)'],
        [
          ...balanceSheet.assetRows.map((r) => ['Asset', r.account.code, r.account.name, r.closingDebit - r.closingCredit]),
          ['TOTAL ASSETS', '', '', balanceSheet.totalAssets],
          ...balanceSheet.liabilityRows.map((r) => ['Liability', r.account.code, r.account.name, r.closingCredit - r.closingDebit]),
          ...balanceSheet.equityRows.map((r) => ['Equity', r.account.code, r.account.name, r.closingCredit - r.closingDebit]),
          ['Equity', 'NET', 'Current Period Net Profit / (Loss)', balanceSheet.netProfit],
          ['TOTAL LIABILITIES & EQUITY', '', '', balanceSheet.totalLiabilitiesAndEquity],
        ]
      );
      downloadCsv(`balance-sheet-${today}.csv`, csv);
      return;
    }

    if (activeReport === 'vat_register') {
      const csv = buildCsv(
        ['Register', 'Date', 'Bill / Batch #', 'Party', 'Unit', 'Bill Type', 'Taxable Amount', '13% VAT', 'Grand Total'],
        [
          ...vatRegister.salesRows.map((s) => [
            'SALES',
            s.date,
            s.invoiceNo,
            s.customerName,
            getBusinessUnitLabel(s.businessUnitId, businessUnits),
            s.billType,
            s.taxableAmount,
            s.vatAmount,
            s.totalAmount,
          ]),
          ...vatRegister.purchaseRows.map((p) => [
            'PURCHASE',
            p.date,
            p.batchCode,
            p.supplierName,
            getBusinessUnitLabel(p.businessUnitId, businessUnits),
            p.vatAmount > 0 ? 'VAT (13%)' : 'PAN Bill',
            p.taxableAmount,
            p.vatAmount,
            p.totalWithVat,
          ]),
          ['SUMMARY', '', '', 'Net VAT Payable / (Credit)', '', '', '', vatRegister.netVatPayable, ''],
        ]
      );
      downloadCsv(`sales-purchase-vat-register-${today}.csv`, csv);
      return;
    }

    if (activeReport === 'stock_valuation') {
      const csv = buildCsv(
        ['Item', 'Karobar Unit', 'Qty In Stock', 'Reorder Level', 'Avg Landed Cost', 'Selling Rate', 'Unit Margin', 'Margin %', 'Stock Cost Value', 'Stock Retail Value'],
        stockValuation.rows.map((r) => [
          r.gradeName,
          getBusinessUnitLabel(r.businessUnitId, businessUnits),
          r.availableQty,
          r.reorderLevel,
          r.avgCostPerUnit,
          r.sellingRatePerUnit,
          r.unitMargin,
          `${r.marginPct}%`,
          r.stockCostValue,
          r.stockRetailValue,
        ])
      );
      downloadCsv(`stock-valuation-margin-${today}.csv`, csv);
      return;
    }

    if (activeReport === 'supplier_aging') {
      const csv = buildCsv(
        ['Batch #', 'Supplier', 'Item', 'Purchase Date', 'Due Date', 'Total Bill', 'Paid', 'Payable Due', 'Status'],
        supplierAging.rows.map((r) => [
          r.batchCode,
          r.supplierName,
          r.itemName,
          r.purchaseDate,
          r.dueDate,
          r.totalBill,
          r.paidAmount,
          r.dueAmount,
          r.statusLabel,
        ])
      );
      downloadCsv(`supplier-payable-aging-${today}.csv`, csv);
      return;
    }

    const csv = buildCsv(
      ['Shop Name', 'Owner', 'Phone', 'PAN/VAT', 'Credit Limit', 'Current Udhaar', 'Utilization %', 'Aging Status', 'Days Overdue'],
      customerAgingRows.map((r) => [
        r.seller.shopName,
        r.seller.ownerName,
        r.seller.whatsappPhone,
        r.seller.panVatNo || '',
        r.seller.creditLimit,
        r.seller.currentUdhaar,
        `${r.utilization}%`,
        r.aging.label,
        r.aging.days,
      ])
    );
    downloadCsv(`customer-udhaar-aging-${today}.csv`, csv);
  };

  const scopeLabel = getBusinessUnitLabel(activeBusinessUnit, businessUnits);

  return (
    <div className="space-y-5">
      {/* 8-Report Navigation Strip */}
      <div className="flex flex-wrap items-center gap-1.5 print:hidden">
        {REPORT_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveReport(tab.id)}
            className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeReport === tab.id
                ? 'bg-[#0D241C] text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Shared Date Filter & Export Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 lg:flex-row lg:items-center lg:justify-between print:hidden">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <div className="flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                ['all', 'All Time'],
                ['month', 'This Month'],
                ['30d', 'Last 30d'],
                ['7d', 'Last 7d'],
                ['custom', 'Custom'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setDatePreset(val)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  datePreset === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {datePreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="date"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                aria-label="To date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportActiveCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap min-h-[38px]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[38px]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print Statement</span>
          </button>
        </div>
      </div>

      {/* Statement Masthead & Active Report Body */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="font-display text-base font-bold text-slate-900">{settings.firmName}</div>
            <div className="mt-0.5 text-xs text-slate-500">
              {settings.godownAddress}
              {settings.panVatNo ? ` · PAN/VAT: ${settings.panVatNo}` : ''}
              {` · Scope: ${scopeLabel}`}
            </div>
          </div>
          <div className="text-right text-xs">
            <div className="font-semibold text-slate-800">
              {effectiveRange.from || effectiveRange.to
                ? `Period: ${effectiveRange.from || 'Start'} to ${effectiveRange.to || getTodayIso()}`
                : `As of ${getTodayIso()} (NPR / Rs.)`}
            </div>
            {activeReport === 'trial_balance' && (
              <div
                className={`mt-1 inline-flex items-center gap-1 font-semibold ${
                  trialBalance.isBalanced ? 'text-[#15803D]' : 'text-amber-700'
                }`}
              >
                {trialBalance.isBalanced && <CheckCircle2 className="h-3.5 w-3.5" />}
                <span>
                  {trialBalance.isBalanced
                    ? 'Trial Balance Tallied (Dr = Cr)'
                    : `Difference: ${formatNpr(trialBalance.difference)}`}
                </span>
              </div>
            )}
            {activeReport === 'balance_sheet' && (
              <div
                className={`mt-1 inline-flex items-center gap-1 font-semibold ${
                  balanceSheet.isBalanced ? 'text-[#15803D]' : 'text-amber-700'
                }`}
              >
                {balanceSheet.isBalanced && <CheckCircle2 className="h-3.5 w-3.5" />}
                <span>
                  {balanceSheet.isBalanced
                    ? 'Balance Sheet Tallied'
                    : `Difference: ${formatNpr(balanceSheet.difference)}`}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* 1. TRIAL BALANCE */}
        {activeReport === 'trial_balance' && (
          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">Trial Balance Summary</h3>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer print:hidden">
                <input
                  type="checkbox"
                  checked={includeZero}
                  onChange={(e) => setIncludeZero(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-[#15803D]"
                />
                <span>Include zero-balance accounts</span>
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2.5">GL Code</th>
                    <th className="px-3 py-2.5">Ledger Account</th>
                    <th className="px-3 py-2.5">Group</th>
                    <th className="px-3 py-2.5 text-right">Debit (Rs.)</th>
                    <th className="px-3 py-2.5 text-right">Credit (Rs.)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {trialBalance.rows.map((r) => (
                    <tr key={r.account.id}>
                      <td className="px-3 py-2.5 font-mono font-bold text-slate-900">{r.account.code}</td>
                      <td className="px-3 py-2.5 font-medium text-slate-800">{r.account.name}</td>
                      <td className="px-3 py-2.5 capitalize text-slate-500">{r.account.group}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                        {r.closingDebit > 0 ? formatNpr(r.closingDebit) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[#15803D] tabular-nums">
                        {r.closingCredit > 0 ? formatNpr(r.closingCredit) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-mono text-xs font-bold text-slate-900">
                    <td colSpan={3} className="px-3 py-3">
                      Grand Total (Trial Balance)
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatNpr(trialBalance.totalDebit)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatNpr(trialBalance.totalCredit)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {/* 2. PROFIT & LOSS */}
        {activeReport === 'pnl' && (
          <div className="mt-5 space-y-5">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 border-b border-slate-200 pb-2 font-display text-sm font-bold text-slate-900">
                  Revenue &amp; Trading Income (Cr)
                </h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {pnl.incomeRows.map((r) => {
                    const amt = r.closingCredit - r.closingDebit;
                    return (
                      <div key={r.account.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-slate-500 mr-2">{r.account.code}</span>
                          <span className="font-medium text-slate-800">{r.account.name}</span>
                        </div>
                        <span
                          className={`font-mono font-bold tabular-nums whitespace-nowrap shrink-0 ${
                            amt >= 0 ? 'text-[#15803D]' : 'text-red-700'
                          }`}
                        >
                          {amt < 0 ? `-${formatNpr(Math.abs(amt))}` : formatNpr(amt)}
                        </span>
                      </div>
                    );
                  })}
                  <div className="flex items-center justify-between gap-3 border-t-2 border-slate-200 pt-3 font-bold text-slate-900">
                    <span>Net Revenue</span>
                    <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                      {formatNpr(pnl.totalIncome)}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="mb-2 border-b border-slate-200 pb-2 font-display text-sm font-bold text-slate-900">
                  Purchases, Salaries &amp; Operating Expenses (Dr)
                </h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {pnl.expenseRows.map((r) => {
                    const amt = r.closingDebit - r.closingCredit;
                    return (
                      <div key={r.account.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-slate-500 mr-2">{r.account.code}</span>
                          <span className="font-medium text-slate-800">{r.account.name}</span>
                        </div>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                          {amt < 0 ? `-${formatNpr(Math.abs(amt))}` : formatNpr(amt)}
                        </span>
                      </div>
                    );
                  })}
                  <div className="flex items-center justify-between gap-3 border-t-2 border-slate-200 pt-3 font-bold text-slate-900">
                    <span>Total Expenses</span>
                    <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                      {formatNpr(pnl.totalExpense)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-5 py-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Net Operating Profit / (Loss)
                </div>
                <div className="text-xs text-slate-500">
                  All Karobar Revenue minus Purchases, Bhansar, Bhada, Staff Salaries &amp; Daily Expenses
                </div>
              </div>
              <div
                className={`font-mono text-2xl font-bold tabular-nums whitespace-nowrap ${
                  pnl.netProfit >= 0 ? 'text-[#15803D]' : 'text-red-700'
                }`}
              >
                {pnl.netProfit >= 0 ? '' : '-'}
                {formatNpr(Math.abs(pnl.netProfit))}
              </div>
            </div>
          </div>
        )}

        {/* 3. BUSINESS-WISE PROFIT & LOSS (Stationery vs Wholesale vs Combined) */}
        {activeReport === 'business_pnl' && (
          <div className="mt-5 space-y-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {[...businessPnL.columns, businessPnL.combined].map((col) => {
                const isCombined = col.unitId === 'all';
                return (
                  <div
                    key={col.unitId}
                    className={`rounded-xl border p-4 ${
                      isCombined ? 'border-[#0D241C] bg-[#0D241C] text-white' : 'border-slate-200 bg-slate-50/70'
                    }`}
                  >
                    <div
                      className={`text-xs font-bold uppercase tracking-wider ${
                        isCombined ? 'text-emerald-300' : 'text-slate-500'
                      }`}
                    >
                      {col.unitName}
                    </div>
                    <div
                      className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
                        isCombined
                          ? 'text-white'
                          : col.netProfit >= 0
                            ? 'text-[#15803D]'
                            : 'text-red-700'
                      }`}
                    >
                      {col.netProfit < 0 ? '-' : ''}
                      {formatNpr(Math.abs(col.netProfit))}
                    </div>
                    <div className={`mt-1 text-xs ${isCombined ? 'text-emerald-100/80' : 'text-slate-500'}`}>
                      Net P&amp;L · Margin {col.marginPct}% · {col.voucherCount} vouchers
                    </div>
                    <div
                      className={`mt-3 space-y-1 border-t pt-2.5 text-xs font-mono tabular-nums ${
                        isCombined ? 'border-white/15 text-emerald-50' : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="flex justify-between">
                        <span className="font-sans">Revenue</span>
                        <span>{formatNpr(col.revenue)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans">Direct Purchases</span>
                        <span>{formatNpr(col.directPurchases)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans">Operating &amp; Staff Exp.</span>
                        <span>{formatNpr(col.operatingExpenses)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2.5">Karobar Business Unit</th>
                    <th className="px-3 py-2.5 text-right">Revenue</th>
                    <th className="px-3 py-2.5 text-right">Direct Purchases</th>
                    <th className="px-3 py-2.5 text-right">Operating &amp; Staff</th>
                    <th className="px-3 py-2.5 text-right">Net Profit / (Loss)</th>
                    <th className="px-3 py-2.5 text-right">Margin %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {businessPnL.columns.map((c) => (
                    <tr key={c.unitId}>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">{c.unitName}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-[#15803D] tabular-nums">
                        {formatNpr(c.revenue)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                        {formatNpr(c.directPurchases)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                        {formatNpr(c.operatingExpenses)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono font-bold tabular-nums ${
                          c.netProfit >= 0 ? 'text-[#15803D]' : 'text-red-700'
                        }`}
                      >
                        {c.netProfit < 0 ? '-' : ''}
                        {formatNpr(Math.abs(c.netProfit))}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                        {c.marginPct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-mono font-bold text-slate-900">
                    <td className="px-3 py-3 font-sans">{businessPnL.combined.unitName}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatNpr(businessPnL.combined.revenue)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatNpr(businessPnL.combined.directPurchases)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatNpr(businessPnL.combined.operatingExpenses)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {businessPnL.combined.netProfit < 0 ? '-' : ''}
                      {formatNpr(Math.abs(businessPnL.combined.netProfit))}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{businessPnL.combined.marginPct}%</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {/* 4. BALANCE SHEET */}
        {activeReport === 'balance_sheet' && (
          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 border-b border-slate-200 pb-2 font-display text-sm font-bold text-slate-900">
                Assets
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {balanceSheet.assetRows.map((r) => (
                  <div key={r.account.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-slate-500 mr-2">{r.account.code}</span>
                      <span className="font-medium text-slate-800">{r.account.name}</span>
                    </div>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                      {formatNpr(r.closingDebit - r.closingCredit)}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-3 border-t-2 border-slate-300 pt-3 font-bold text-slate-900">
                  <span>Total Assets</span>
                  <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                    {formatNpr(balanceSheet.totalAssets)}
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <h3 className="mb-2 border-b border-slate-200 pb-2 font-display text-sm font-bold text-slate-900">
                  Liabilities &amp; Payables
                </h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {balanceSheet.liabilityRows.map((r) => (
                    <div key={r.account.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-slate-500 mr-2">{r.account.code}</span>
                        <span className="font-medium text-slate-800">{r.account.name}</span>
                      </div>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                        {formatNpr(r.closingCredit - r.closingDebit)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="mb-2 border-b border-slate-200 pb-2 font-display text-sm font-bold text-slate-900">
                  Capital &amp; Retained Earnings
                </h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {balanceSheet.equityRows.map((r) => (
                    <div key={r.account.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-slate-500 mr-2">{r.account.code}</span>
                        <span className="font-medium text-slate-800">{r.account.name}</span>
                      </div>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                        {formatNpr(r.closingCredit - r.closingDebit)}
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <span className="font-medium text-slate-800 min-w-0">
                      Current Period Net Profit / (Loss)
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                        balanceSheet.netProfit >= 0 ? 'text-[#15803D]' : 'text-red-700'
                      }`}
                    >
                      {balanceSheet.netProfit >= 0 ? '' : '-'}
                      {formatNpr(Math.abs(balanceSheet.netProfit))}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t-2 border-slate-300 pt-3 font-bold text-slate-900">
                    <span>Total Liabilities &amp; Equity</span>
                    <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                      {formatNpr(balanceSheet.totalLiabilitiesAndEquity)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 5. SALES & PURCHASE REGISTER + NEPAL 13% VAT SUMMARY */}
        {activeReport === 'vat_register' && (
          <div className="mt-5 space-y-6">
            {/* VAT Summary Cards */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] font-semibold uppercase text-slate-500">Taxable VAT Sales</div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {formatNpr(vatRegister.totalTaxableSales)}
                </div>
                <div className="text-[11px] text-slate-500">
                  PAN Non-VAT Sales: {formatNpr(vatRegister.totalNonVatSales)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] font-semibold uppercase text-slate-500">Net Output 13% VAT</div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {formatNpr(vatRegister.netOutputVat)}
                </div>
                <div className="text-[11px] text-slate-500">
                  Less Return VAT: {formatNpr(vatRegister.salesReturnVatReversed)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] font-semibold uppercase text-slate-500">Net Input 13% VAT</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#15803D] tabular-nums">
                  {formatNpr(vatRegister.netInputVat)}
                </div>
                <div className="text-[11px] text-slate-500">
                  Purchase VAT Credit claimed
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5">
                <div className="text-[11px] font-semibold uppercase text-slate-600">
                  {vatRegister.netVatPayable >= 0 ? 'Net VAT Payable (IRD)' : 'Net VAT Credit Receivable'}
                </div>
                <div
                  className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                    vatRegister.netVatPayable > 0 ? 'text-amber-800' : 'text-[#15803D]'
                  }`}
                >
                  {formatNpr(Math.abs(vatRegister.netVatPayable))}
                </div>
                <div className="text-[11px] text-slate-600">Output VAT minus Input VAT</div>
              </div>
            </div>

            {/* Sales Register */}
            <div>
              <h3 className="mb-2 font-display text-sm font-bold text-slate-900">
                Sales Register ({vatRegister.salesRows.length} Bills)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="px-3 py-2">Date &amp; Invoice</th>
                      <th className="px-3 py-2">Customer &amp; Unit</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2 text-right">Taxable</th>
                      <th className="px-3 py-2 text-right">13% VAT</th>
                      <th className="px-3 py-2 text-right">Grand Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vatRegister.salesRows.map((s) => (
                      <tr key={s.id}>
                        <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                          <div className="font-bold text-slate-900">{s.invoiceNo}</div>
                          <div className="text-[11px] text-slate-500">{s.date}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-slate-900">{s.customerName}</div>
                          <div className="text-[11px] text-slate-500">
                            {getBusinessUnitLabel(s.businessUnitId, businessUnits)} · {s.itemSummary}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-semibold whitespace-nowrap">
                          <span className={s.vatAmount > 0 ? 'text-[#15803D]' : 'text-slate-600'}>
                            {s.billType}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {formatNpr(s.taxableAmount)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {s.vatAmount > 0 ? formatNpr(s.vatAmount) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {formatNpr(s.totalAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Purchase Register */}
            <div>
              <h3 className="mb-2 font-display text-sm font-bold text-slate-900">
                Purchase Register ({vatRegister.purchaseRows.length} Purchases)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="px-3 py-2">Date &amp; Batch</th>
                      <th className="px-3 py-2">Supplier &amp; Item</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Landed Taxable</th>
                      <th className="px-3 py-2 text-right">13% Input VAT</th>
                      <th className="px-3 py-2 text-right">Total Bill</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vatRegister.purchaseRows.map((p) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                          <div className="font-bold text-slate-900">{p.batchCode}</div>
                          <div className="text-[11px] text-slate-500">{p.date}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-slate-900">{p.supplierName}</div>
                          <div className="text-[11px] text-slate-500">
                            {getBusinessUnitLabel(p.businessUnitId, businessUnits)} · {p.itemName}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">{p.qty}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {formatNpr(p.taxableAmount)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#15803D]">
                          {p.vatAmount > 0 ? formatNpr(p.vatAmount) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {formatNpr(p.totalWithVat)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 6. ITEM-WISE STOCK VALUATION & PROFIT MARGIN REPORT */}
        {activeReport === 'stock_valuation' && (
          <div className="mt-5 space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] font-semibold uppercase text-slate-500">Stock Cost Value (FIFO)</div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {formatNpr(stockValuation.totalCostValue)}
                </div>
                <div className="text-[11px] text-slate-500">
                  {stockValuation.totalUnitsInStock.toLocaleString('en-IN')} units on hand
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] font-semibold uppercase text-slate-500">Estimated Sales Value</div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {formatNpr(stockValuation.totalRetailValue)}
                </div>
                <div className="text-[11px] text-slate-500">At current selling rates</div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5">
                <div className="text-[11px] font-semibold uppercase text-slate-600">Projected Gross Profit</div>
                <div className="mt-1 font-mono text-lg font-bold text-[#15803D] tabular-nums">
                  {formatNpr(stockValuation.totalPotentialProfit)}
                </div>
                <div className="text-[11px] text-slate-600">Avg Margin {stockValuation.avgMarginPct}%</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] font-semibold uppercase text-slate-500">Low-Stock Alerts</div>
                <div
                  className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                    stockValuation.lowStockCount > 0 ? 'text-amber-700' : 'text-[#15803D]'
                  }`}
                >
                  {stockValuation.lowStockCount} items
                </div>
                <div className="text-[11px] text-slate-500">At or below reorder level</div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2.5">Catalog Item &amp; Unit</th>
                    <th className="px-3 py-2.5 text-right">Stock Qty</th>
                    <th className="px-3 py-2.5 text-right">Avg Landed Cost</th>
                    <th className="px-3 py-2.5 text-right">Selling Rate</th>
                    <th className="px-3 py-2.5 text-right">Margin / Unit</th>
                    <th className="px-3 py-2.5 text-right">Stock Cost Value</th>
                    <th className="px-3 py-2.5 text-right">Stock Retail Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stockValuation.rows.map((r) => (
                    <tr key={r.gradeId}>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                          {r.isLowStock && <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />}
                          <span>{r.gradeName}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {getBusinessUnitLabel(r.businessUnitId, businessUnits)} · Sold {r.unitsSold} units
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        <div className={r.isLowStock ? 'font-bold text-amber-700' : 'font-semibold text-slate-900'}>
                          {r.availableQty}
                        </div>
                        <div className="text-[10px] text-slate-400">Min {r.reorderLevel}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {formatNpr(r.avgCostPerUnit)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">
                        {formatNpr(r.sellingRatePerUnit)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[#15803D]">
                        {formatNpr(r.unitMargin)} ({r.marginPct}%)
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatNpr(r.stockCostValue)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-[#15803D] tabular-nums">
                        {formatNpr(r.stockRetailValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 7. CUSTOMER UDHAAR AGING SCHEDULE */}
        {activeReport === 'customer_aging' && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-2.5">Customer / Shop</th>
                  <th className="px-3 py-2.5">PAN / VAT</th>
                  <th className="px-3 py-2.5 text-right">Credit Limit</th>
                  <th className="px-3 py-2.5 text-right">Current Udhaar</th>
                  <th className="px-3 py-2.5 text-right">Utilization</th>
                  <th className="px-3 py-2.5 text-right">Aging Status</th>
                  <th className="px-3 py-2.5 text-right print:hidden">Reminder</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customerAgingRows.map(({ seller, aging, utilization }) => {
                  const waHref = buildWhatsAppUrl(
                    seller.whatsappPhone,
                    buildWhatsAppReminderText(seller, aging.days, settings)
                  );
                  return (
                    <tr key={seller.id}>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">{seller.shopName}</div>
                        <div className="text-[11px] text-slate-500">
                          {seller.ownerName} · {seller.whatsappPhone}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-600">{seller.panVatNo || '—'}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                        {formatNpr(seller.creditLimit)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {formatNpr(seller.currentUdhaar)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                        {utilization}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold">
                        <span
                          className={
                            aging.bucket === 'overdue'
                              ? 'text-red-700'
                              : aging.bucket === 'aging'
                                ? 'text-amber-700'
                                : 'text-[#15803D]'
                          }
                        >
                          {aging.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right print:hidden">
                        {seller.currentUdhaar > 0 ? (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[#15803D] hover:underline"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            <span>WhatsApp</span>
                          </a>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* 8. SUPPLIER PAYABLE AGING & PAYMENT DUE SCHEDULE */}
        {activeReport === 'supplier_aging' && (
          <div className="mt-5 space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] font-semibold uppercase text-slate-500">Total Supplier Payable</div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {formatNpr(supplierAging.totalPayable)}
                </div>
                <div className="text-[11px] text-slate-500">Across {supplierAging.rows.length} purchases</div>
              </div>
              <div className="rounded-lg border border-red-200 bg-red-50/70 p-3.5">
                <div className="text-[11px] font-semibold uppercase text-red-700">Overdue Payables</div>
                <div className="mt-1 font-mono text-lg font-bold text-red-700 tabular-nums">
                  {formatNpr(supplierAging.overduePayable)}
                </div>
                <div className="text-[11px] text-red-700/80">Past supplier credit due date</div>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5">
                <div className="text-[11px] font-semibold uppercase text-amber-800">Due Within 5 Days</div>
                <div className="mt-1 font-mono text-lg font-bold text-amber-800 tabular-nums">
                  {formatNpr(supplierAging.dueSoonPayable)}
                </div>
                <div className="text-[11px] text-amber-800/80">Upcoming payment schedule</div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="px-3 py-2.5">Batch &amp; Supplier</th>
                    <th className="px-3 py-2.5">Purchase / Due Date</th>
                    <th className="px-3 py-2.5 text-right">Total Bill</th>
                    <th className="px-3 py-2.5 text-right">Paid</th>
                    <th className="px-3 py-2.5 text-right">Balance Due</th>
                    <th className="px-3 py-2.5 text-right">Schedule Status</th>
                    <th className="px-3 py-2.5 text-right print:hidden">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {supplierAging.rows.map((row) => (
                    <tr key={row.shipmentId}>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">{row.supplierName}</div>
                        <div className="text-[11px] text-slate-500">
                          <span className="font-mono">{row.batchCode}</span> · {row.itemName}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                        <div className="text-slate-700">{row.purchaseDate}</div>
                        <div className="text-[11px] text-slate-500">Due {row.dueDate}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {formatNpr(row.totalBill)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#15803D]">
                        {formatNpr(row.paidAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {formatNpr(row.dueAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                        <span
                          className={
                            row.statusBucket === 'overdue'
                              ? 'text-red-700'
                              : row.statusBucket === 'due_soon'
                                ? 'text-amber-700'
                                : row.statusBucket === 'settled'
                                  ? 'text-[#15803D]'
                                  : 'text-slate-600'
                          }
                        >
                          {row.statusLabel}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right print:hidden">
                        {row.dueAmount > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPayingRow(row);
                              setPayAmount(String(row.dueAmount));
                              setPayMode('bank');
                              setPayNote('');
                            }}
                            className="rounded-md bg-[#0D241C] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#15803D] whitespace-nowrap"
                          >
                            Pay Supplier
                          </button>
                        ) : (
                          <span className="text-slate-400">Cleared</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Inline Modal: Pay Supplier Due from Aging Report */}
      {payingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs print:hidden">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Pay Supplier — {payingRow.supplierName}
                </h3>
                <p className="text-xs text-slate-500">
                  Batch {payingRow.batchCode} · Auto-posts Payment Voucher (Dr 2001 / Cr Cash or Bank)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingRow(null)}
                aria-label="Close supplier payment modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSettleSupplier} className="space-y-4 p-5">
              <div>
                <label htmlFor="rep-pay-amt" className="block text-xs font-semibold text-slate-700">
                  Payment Amount (Max {formatNpr(payingRow.dueAmount)})
                </label>
                <input
                  id="rep-pay-amt"
                  type="number"
                  min="1"
                  max={payingRow.dueAmount}
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="rep-pay-mode" className="block text-xs font-semibold text-slate-700">
                  Payment Mode
                </label>
                <select
                  id="rep-pay-mode"
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as 'cash' | 'bank')}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="bank">Bank Transfer / ConnectIPS (1010)</option>
                  <option value="cash">Counter Cash / Nagad (1001)</option>
                </select>
              </div>
              <div>
                <label htmlFor="rep-pay-note" className="block text-xs font-semibold text-slate-700">
                  Reference Note
                </label>
                <input
                  id="rep-pay-note"
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="e.g. RTGS Transfer #7810"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayingRow(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
                >
                  Record Payment &amp; Post Voucher
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
