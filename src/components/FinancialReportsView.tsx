import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Landmark,
  Package,
  Printer,
  Receipt,
  Scale,
  Search,
  ShoppingBag,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { GLAccount } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import {
  computeBusinessWisePnL,
  computeRojmelReport,
  computeSalesPurchaseVatRegister,
  computeStockValuationReport,
  computeSupplierPayableAging,
  getBusinessUnitLabel,
} from '../utils/karobarLogic';
import {
  computeDetailedTrialBalance,
  computeExpenseAndPayrollReport,
  computeFilteredCustomerAging,
  computeGlAccountLedger,
  computePartyAndItemSalesReport,
  computePeriodProfitAndLoss,
  computeScopedBalanceSheet,
  filterOrdersForStockReport,
} from '../utils/reportsLogic';
import { getCompanyInitials } from '../utils/tenantLogic';
import { formatNpr, getTodayIso } from '../utils/mandiLogic';

type ReportTab =
  | 'trial_balance'
  | 'profit_loss'
  | 'business_pnl'
  | 'balance_sheet'
  | 'rojmel'
  | 'vat_register'
  | 'party_item_sales'
  | 'expenses_payroll'
  | 'stock_valuation'
  | 'customer_aging'
  | 'supplier_payables';

interface ReportMeta {
  id: ReportTab;
  label: string;
  shortLabel: string;
  category: 'Financial Statements' | 'Cash, Tax & Sales' | 'Stock & Payables';
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}

const REPORT_CATALOG: ReportMeta[] = [
  {
    id: 'trial_balance',
    label: 'Trial Balance',
    shortLabel: 'Trial Balance',
    category: 'Financial Statements',
    subtitle: 'Opening, Period movement, and Closing Debit/Credit verification',
    icon: Scale,
  },
  {
    id: 'profit_loss',
    label: 'Profit & Loss',
    shortLabel: 'Profit & Loss',
    category: 'Financial Statements',
    subtitle: 'Period-only income, direct costs, gross profit, and net profit',
    icon: BarChart3,
  },
  {
    id: 'business_pnl',
    label: 'Business-wise P&L',
    shortLabel: 'Unit P&L',
    category: 'Financial Statements',
    subtitle: 'Side-by-side revenue, cost, and net margin by Karobar unit',
    icon: Building2,
  },
  {
    id: 'balance_sheet',
    label: 'Balance Sheet',
    shortLabel: 'Balance Sheet',
    category: 'Financial Statements',
    subtitle: 'Assets vs Liabilities, Capital & Retained Net Profit',
    icon: Landmark,
  },
  {
    id: 'rojmel',
    label: 'Cash & Bank Book (Rojmel)',
    shortLabel: 'Cash & Bank',
    category: 'Cash, Tax & Sales',
    subtitle: 'Opening liquid cash & bank, daily inflows/outflows, and running balance',
    icon: Wallet,
  },
  {
    id: 'vat_register',
    label: 'Sales, Purchase & VAT',
    shortLabel: 'VAT Register',
    category: 'Cash, Tax & Sales',
    subtitle: 'Nepal 13% Output VAT vs Input VAT, returns, and net IRD payable',
    icon: Receipt,
  },
  {
    id: 'party_item_sales',
    label: 'Party & Item Sales',
    shortLabel: 'Party & Item Sales',
    category: 'Cash, Tax & Sales',
    subtitle: 'Customer-wise net sales & Udhaar plus Item-wise qty, revenue & margin',
    icon: ShoppingBag,
  },
  {
    id: 'expenses_payroll',
    label: 'Expense & Payroll Summary',
    shortLabel: 'Expenses & Payroll',
    category: 'Cash, Tax & Sales',
    subtitle: 'Category share breakdown, Cash vs Bank split, and itemized register',
    icon: FileSpreadsheet,
  },
  {
    id: 'stock_valuation',
    label: 'Stock Valuation & Margin',
    shortLabel: 'Stock Valuation',
    category: 'Stock & Payables',
    subtitle: 'FIFO landed cost valuation, retail value, low-stock alerts & period units sold',
    icon: Package,
  },
  {
    id: 'customer_aging',
    label: 'Customer Aging & Udhaar',
    shortLabel: 'Customer Aging',
    category: 'Stock & Payables',
    subtitle: 'Receivables by due bucket with credit utilization & WhatsApp follow-up',
    icon: Users,
  },
  {
    id: 'supplier_payables',
    label: 'Supplier Payables',
    shortLabel: 'Payables',
    category: 'Stock & Payables',
    subtitle: 'Due schedule for credit purchases with direct settlement recording',
    icon: Truck,
  },
];

function csvCell(val: string | number | undefined | null): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, headers: string[], rows: (string | number)[][]) {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function shiftDateDays(baseIso: string, deltaDays: number): string {
  const d = new Date(`${baseIso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return baseIso;
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export const FinancialReportsView: React.FC = () => {
  const {
    settings,
    glAccounts,
    vouchers,
    orders,
    shipments,
    returnNotes,
    expenses,
    payrollEntries,
    mandiRates,
    stockBatches,
    sellers,
    businessUnits,
    activeBusinessUnit,
    recordSupplierPayment,
    isReadOnlyMode,
  } = useMandiStore();

  const todayIso = getTodayIso();
  const [activeReport, setActiveReport] = useState<ReportTab>('trial_balance');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [includeZeroAccounts, setIncludeZeroAccounts] = useState(false);
  const [rojmelModeFilter, setRojmelModeFilter] = useState<'all' | 'cash' | 'bank'>('all');
  const [salesSubTab, setSalesSubTab] = useState<'party' | 'item'>('party');

  // Drill-down drawer state
  const [drillAccount, setDrillAccount] = useState<GLAccount | null>(null);

  // Supplier payment modal state
  const [payingShipmentId, setPayingShipmentId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState<'cash' | 'bank'>('bank');
  const [payRef, setPayRef] = useState('');
  const [payError, setPayError] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState(false);

  const unitLabel =
    activeBusinessUnit === 'all'
      ? 'All Karobar (Combined)'
      : getBusinessUnitLabel(activeBusinessUnit, businessUnits);

  const periodLabel =
    fromDate || toDate
      ? `${fromDate || 'Beginning'} to ${toDate || todayIso}`
      : `All Time (Up to ${todayIso})`;

  const activeMeta = REPORT_CATALOG.find((r) => r.id === activeReport) || REPORT_CATALOG[0];

  // --- COMPUTE ALL 11 REPORTS (PURE, UNIT + DATE SCOPED) ---
  const trialBalance = useMemo(
    () =>
      computeDetailedTrialBalance(
        glAccounts,
        vouchers,
        fromDate || undefined,
        toDate || undefined,
        activeBusinessUnit,
        includeZeroAccounts
      ),
    [activeBusinessUnit, fromDate, glAccounts, includeZeroAccounts, toDate, vouchers]
  );

  const pnlReport = useMemo(
    () =>
      computePeriodProfitAndLoss(
        glAccounts,
        vouchers,
        fromDate || undefined,
        toDate || undefined,
        activeBusinessUnit
      ),
    [activeBusinessUnit, fromDate, glAccounts, toDate, vouchers]
  );

  const businessWisePnL = useMemo(
    () =>
      computeBusinessWisePnL(
        glAccounts,
        vouchers,
        businessUnits,
        fromDate || undefined,
        toDate || undefined
      ),
    [businessUnits, fromDate, glAccounts, toDate, vouchers]
  );

  const balanceSheet = useMemo(
    () =>
      computeScopedBalanceSheet(
        glAccounts,
        vouchers,
        toDate || undefined,
        activeBusinessUnit
      ),
    [activeBusinessUnit, glAccounts, toDate, vouchers]
  );

  const rojmelReport = useMemo(
    () =>
      computeRojmelReport(
        glAccounts,
        vouchers,
        fromDate || undefined,
        toDate || undefined,
        activeBusinessUnit
      ),
    [activeBusinessUnit, fromDate, glAccounts, toDate, vouchers]
  );

  const vatReport = useMemo(
    () =>
      computeSalesPurchaseVatRegister(
        orders,
        shipments,
        returnNotes,
        fromDate || undefined,
        toDate || undefined,
        activeBusinessUnit
      ),
    [activeBusinessUnit, fromDate, orders, returnNotes, shipments, toDate]
  );

  const partyItemReport = useMemo(
    () =>
      computePartyAndItemSalesReport(
        orders,
        returnNotes,
        stockBatches,
        fromDate || undefined,
        toDate || undefined,
        activeBusinessUnit
      ),
    [activeBusinessUnit, fromDate, orders, returnNotes, stockBatches, toDate]
  );

  const expensePayrollReport = useMemo(
    () =>
      computeExpenseAndPayrollReport(
        expenses,
        payrollEntries,
        fromDate || undefined,
        toDate || undefined,
        activeBusinessUnit
      ),
    [activeBusinessUnit, expenses, fromDate, payrollEntries, toDate]
  );

  const stockOrdersInRange = useMemo(
    () => filterOrdersForStockReport(orders, fromDate || undefined, toDate || undefined),
    [fromDate, orders, toDate]
  );

  const stockValuation = useMemo(
    () =>
      computeStockValuationReport(
        mandiRates,
        stockBatches,
        stockOrdersInRange,
        activeBusinessUnit
      ),
    [activeBusinessUnit, mandiRates, stockBatches, stockOrdersInRange]
  );

  const customerAging = useMemo(
    () =>
      computeFilteredCustomerAging(
        sellers,
        orders,
        todayIso,
        fromDate || undefined,
        toDate || undefined,
        activeBusinessUnit
      ),
    [activeBusinessUnit, fromDate, orders, sellers, toDate, todayIso]
  );

  const supplierPayables = useMemo(
    () => computeSupplierPayableAging(shipments, todayIso, activeBusinessUnit),
    [activeBusinessUnit, shipments, todayIso]
  );

  const drillLedger = useMemo(() => {
    if (!drillAccount) return null;
    return computeGlAccountLedger(
      drillAccount,
      vouchers,
      fromDate || undefined,
      toDate || undefined,
      activeBusinessUnit
    );
  }, [activeBusinessUnit, drillAccount, fromDate, toDate, vouchers]);

  // Search filter helper
  const q = searchQuery.trim().toLowerCase();

  const filteredTbRows = useMemo(
    () =>
      trialBalance.rows.filter(
        (r) =>
          !q ||
          r.account.code.toLowerCase().includes(q) ||
          r.account.name.toLowerCase().includes(q) ||
          r.account.group.toLowerCase().includes(q)
      ),
    [q, trialBalance.rows]
  );

  const filteredRojmelRows = useMemo(
    () =>
      rojmelReport.rows.filter((r) => {
        if (rojmelModeFilter === 'cash' && r.accountCode !== '1001') return false;
        if (rojmelModeFilter === 'bank' && r.accountCode !== '1010') return false;
        if (!q) return true;
        return (
          r.voucherNo.toLowerCase().includes(q) ||
          r.narration.toLowerCase().includes(q) ||
          r.accountName.toLowerCase().includes(q) ||
          (r.referenceNo || '').toLowerCase().includes(q)
        );
      }),
    [q, rojmelModeFilter, rojmelReport.rows]
  );

  const filteredPartySales = useMemo(
    () => partyItemReport.partyRows.filter((r) => !q || r.customerName.toLowerCase().includes(q)),
    [partyItemReport.partyRows, q]
  );

  const filteredItemSales = useMemo(
    () => partyItemReport.itemRows.filter((r) => !q || r.gradeName.toLowerCase().includes(q)),
    [partyItemReport.itemRows, q]
  );

  const filteredExpenseItems = useMemo(
    () =>
      expensePayrollReport.items.filter(
        (item) =>
          !q ||
          item.category.toLowerCase().includes(q) ||
          item.paidTo.toLowerCase().includes(q) ||
          item.refNo.toLowerCase().includes(q) ||
          (item.note || '').toLowerCase().includes(q)
      ),
    [expensePayrollReport.items, q]
  );

  const filteredStockRows = useMemo(
    () =>
      stockValuation.rows.filter(
        (r) =>
          !q ||
          r.gradeName.toLowerCase().includes(q) ||
          r.nepalLabel.toLowerCase().includes(q)
      ),
    [q, stockValuation.rows]
  );

  const filteredAgingRows = useMemo(
    () =>
      customerAging.rows.filter(
        (r) =>
          !q ||
          r.seller.shopName.toLowerCase().includes(q) ||
          r.seller.ownerName.toLowerCase().includes(q) ||
          r.seller.marketArea.toLowerCase().includes(q)
      ),
    [customerAging.rows, q]
  );

  const filteredPayables = useMemo(
    () =>
      supplierPayables.rows.filter(
        (r) =>
          !q ||
          r.supplierName.toLowerCase().includes(q) ||
          r.batchCode.toLowerCase().includes(q) ||
          r.itemName.toLowerCase().includes(q)
      ),
    [q, supplierPayables.rows]
  );

  // Date preset helpers
  const applyPreset = (preset: 'all' | 'this_month' | 'last_30' | 'last_7') => {
    if (preset === 'all') {
      setFromDate('');
      setToDate('');
      return;
    }
    if (preset === 'this_month') {
      setFromDate(`${todayIso.slice(0, 7)}-01`);
      setToDate(todayIso);
      return;
    }
    if (preset === 'last_30') {
      setFromDate(shiftDateDays(todayIso, -29));
      setToDate(todayIso);
      return;
    }
    setFromDate(shiftDateDays(todayIso, -6));
    setToDate(todayIso);
  };

  // Export CSV for any of the 11 reports
  const handleExportCurrentCsv = () => {
    const slug = `${activeReport}-${activeBusinessUnit}-${todayIso}.csv`;
    switch (activeReport) {
      case 'trial_balance':
        downloadCsvFile(
          slug,
          ['GL Code', 'Account Name', 'Group', 'Opening Dr', 'Opening Cr', 'Period Dr', 'Period Cr', 'Closing Dr', 'Closing Cr'],
          filteredTbRows.map((r) => [
            r.account.code,
            r.account.name,
            r.account.group,
            r.openingDebit,
            r.openingCredit,
            r.periodDebit,
            r.periodCredit,
            r.closingDebit,
            r.closingCredit,
          ])
        );
        break;
      case 'profit_loss':
        downloadCsvFile(
          slug,
          ['Section', 'GL Code', 'Account Name', 'Amount (NPR)'],
          [
            ...pnlReport.incomeRows.map((r) => ['Income', r.account.code, r.account.name, r.amount]),
            ['Subtotal', '', 'Total Revenue', pnlReport.totalIncome],
            ...pnlReport.directCostRows.map((r) => ['Direct Cost', r.account.code, r.account.name, r.amount]),
            ['Subtotal', '', 'Gross Profit', pnlReport.grossProfit],
            ...pnlReport.operatingExpenseRows.map((r) => ['Operating Expense', r.account.code, r.account.name, r.amount]),
            ['Total', '', 'Net Profit / (Loss)', pnlReport.netProfit],
          ]
        );
        break;
      case 'business_pnl':
        downloadCsvFile(
          slug,
          ['Business Unit', 'Revenue', 'Direct Purchases', 'Operating Expenses', 'Net Profit', 'Margin %', 'Vouchers'],
          businessWisePnL.columns.map((c) => [
            c.unitName,
            c.revenue,
            c.directPurchases,
            c.operatingExpenses,
            c.netProfit,
            c.marginPct,
            c.voucherCount,
          ])
        );
        break;
      case 'balance_sheet':
        downloadCsvFile(
          slug,
          ['Section', 'GL Code', 'Account Name', 'Amount (NPR)'],
          [
            ...balanceSheet.assetRows.map((r) => ['Asset', r.account.code, r.account.name, r.amount]),
            ...balanceSheet.liabilityRows.map((r) => ['Liability', r.account.code, r.account.name, r.amount]),
            ...balanceSheet.equityRows.map((r) => ['Equity', r.account.code, r.account.name, r.amount]),
            ['Equity', '', 'Current Period Net Profit/(Loss)', balanceSheet.netProfit],
          ]
        );
        break;
      case 'rojmel':
        downloadCsvFile(
          slug,
          ['Date', 'Voucher No', 'Account', 'Narration', 'Reference', 'Inflow (Dr)', 'Outflow (Cr)', 'Running Balance'],
          filteredRojmelRows.map((r) => [
            r.date,
            r.voucherNo,
            r.accountName,
            r.narration,
            r.referenceNo || '',
            r.cashIn,
            r.cashOut,
            r.runningCash,
          ])
        );
        break;
      case 'vat_register':
        downloadCsvFile(
          slug,
          ['Type', 'Date', 'Ref / Invoice', 'Party', 'Taxable Base', 'VAT (13%)', 'Total Amount'],
          [
            ...vatReport.salesRows.map((r) => ['Sales', r.date, r.invoiceNo, r.customerName, r.taxableAmount, r.vatAmount, r.totalAmount]),
            ...vatReport.purchaseRows.map((r) => ['Purchase', r.date, r.batchCode, r.supplierName, r.taxableAmount, r.vatAmount, r.totalWithVat]),
          ]
        );
        break;
      case 'party_item_sales':
        if (salesSubTab === 'party') {
          downloadCsvFile(
            slug,
            ['Customer', 'Bills', 'Gross Sales', 'Returns', 'Net Sales', 'Nagad Collected', 'Udhaar Added'],
            filteredPartySales.map((r) => [
              r.customerName,
              r.billsCount,
              r.grossSales,
              r.returnsAmount,
              r.netSales,
              r.nagadCollected,
              r.udhaarAdded,
            ])
          );
        } else {
          downloadCsvFile(
            slug,
            ['Item', 'Qty Sold', 'Gross Revenue', 'Discount', 'Net Revenue', 'Est. COGS', 'Gross Profit', 'Margin %'],
            filteredItemSales.map((r) => [
              r.gradeName,
              r.qtySold,
              r.grossRevenue,
              r.discountGiven,
              r.netRevenue,
              r.estimatedCogs,
              r.grossProfit,
              r.marginPct,
            ])
          );
        }
        break;
      case 'expenses_payroll':
        downloadCsvFile(
          slug,
          ['Date', 'Ref No', 'Type', 'Category', 'Paid To', 'Mode', 'Amount (NPR)', 'Note'],
          filteredExpenseItems.map((i) => [
            i.date,
            i.refNo,
            i.source,
            i.category,
            i.paidTo,
            i.paymentMode,
            i.amount,
            i.note || '',
          ])
        );
        break;
      case 'stock_valuation':
        downloadCsvFile(
          slug,
          ['Item', 'Unit Qty', 'Avg Landed Cost', 'Selling Rate', 'Cost Value', 'Retail Value', 'Potential Profit', 'Margin %', 'Period Units Sold'],
          filteredStockRows.map((r) => [
            r.gradeName,
            r.availableQty,
            r.avgCostPerUnit,
            r.sellingRatePerUnit,
            r.stockCostValue,
            r.stockRetailValue,
            r.potentialProfit,
            r.marginPct,
            r.unitsSold,
          ])
        );
        break;
      case 'customer_aging':
        downloadCsvFile(
          slug,
          ['Customer Shop', 'Owner', 'Area', 'Period Billed', 'Current Udhaar', 'Credit Limit', 'Utilization %', 'Due Status'],
          filteredAgingRows.map((r) => [
            r.seller.shopName,
            r.seller.ownerName,
            r.seller.marketArea,
            r.periodBilled,
            r.seller.currentUdhaar,
            r.seller.creditLimit,
            r.utilization,
            r.label,
          ])
        );
        break;
      case 'supplier_payables':
        downloadCsvFile(
          slug,
          ['Batch Code', 'Supplier', 'Item', 'Purchase Date', 'Due Date', 'Total Bill', 'Paid', 'Due Amount', 'Status'],
          filteredPayables.map((r) => [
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
        break;
    }
  };

  const handlePaySupplierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingShipmentId) return;
    setPayError(null);
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPayError('Enter a valid positive payment amount.');
      return;
    }
    setPayBusy(true);
    try {
      await recordSupplierPayment(
        payingShipmentId,
        amt,
        payMode,
        payRef.trim() || undefined
      );
      setPayingShipmentId(null);
      setPayAmount('');
      setPayRef('');
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Payment recording failed.');
    } finally {
      setPayBusy(false);
    }
  };

  const payingRow = supplierPayables.rows.find((r) => r.shipmentId === payingShipmentId) || null;

  return (
    <div className="space-y-5">
      {/* Report Navigation + Global Controls (Hidden when printing) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-4 print:hidden">
        {/* Top Row: Mobile Dropdown + Desktop All-11 Wrapped Tabs + Actions */}
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
          {/* Mobile Report Selector */}
          <div className="lg:hidden">
            <label htmlFor="mobile-report-select" className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
              Select Financial Report (11 Available)
            </label>
            <select
              id="mobile-report-select"
              value={activeReport}
              onChange={(e) => setActiveReport(e.target.value as ReportTab)}
              className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
            >
              {(['Financial Statements', 'Cash, Tax & Sales', 'Stock & Payables'] as const).map((cat) => (
                <optgroup key={cat} label={cat}>
                  {REPORT_CATALOG.filter((r) => r.category === cat).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Desktop 11-Report Wrapped Grid (All 11 Reports Immediately Visible) */}
          <div className="hidden lg:flex flex-wrap items-center gap-1.5 flex-1">
            {REPORT_CATALOG.map((item) => {
              const Icon = item.icon;
              const isActive = activeReport === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveReport(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-[#0D241C] text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Export & Print Buttons */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCurrentCsv}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#15803D] hover:bg-[#166534] text-xs font-semibold text-white whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / PDF</span>
            </button>
          </div>
        </div>

        {/* Date Range Presets + Custom Dates + Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0 hidden sm:block" />
            <div className="flex items-center gap-1">
              {(
                [
                  ['all', 'All Time'],
                  ['this_month', 'This Month'],
                  ['last_30', '30 Days'],
                  ['last_7', '7 Days'],
                ] as const
              ).map(([preset, lbl]) => {
                const isSelected =
                  (preset === 'all' && !fromDate && !toDate) ||
                  (preset === 'this_month' && fromDate === `${todayIso.slice(0, 7)}-01` && toDate === todayIso) ||
                  (preset === 'last_30' && fromDate === shiftDateDays(todayIso, -29) && toDate === todayIso) ||
                  (preset === 'last_7' && fromDate === shiftDateDays(todayIso, -6) && toDate === todayIso);
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`h-8 px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                        : 'text-slate-600 hover:bg-slate-100 border border-transparent'
                    }`}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-8 rounded-md border border-slate-300 px-2 text-xs font-mono text-slate-700"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                aria-label="To date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-8 rounded-md border border-slate-300 px-2 text-xs font-mono text-slate-700"
              />
            </div>
          </div>

          <div className="relative w-full md:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter rows by name, code, ref..."
              className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-[#15803D] focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* PRINTABLE OFFICIAL STATEMENT CONTAINER */}
      <div
        id="printable-statement"
        className="rounded-xl border border-slate-200 bg-white overflow-hidden"
      >
        {/* Official Company Letterhead Header (Visible on Screen & A4 Print) */}
        <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-4 sm:px-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              {settings.logoDataUrl ? (
                <img
                  src={settings.logoDataUrl}
                  alt={settings.firmName}
                  className="h-12 w-12 rounded-lg object-contain border border-slate-200 bg-white p-1 shrink-0"
                />
              ) : (
                <div className="h-12 w-12 rounded-lg bg-[#0D241C] text-emerald-300 font-bold text-sm flex items-center justify-center shrink-0">
                  {getCompanyInitials(settings.firmName)}
                </div>
              )}
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-slate-900 leading-tight">
                  {settings.firmName}
                </h2>
                {settings.tagline && (
                  <p className="text-xs text-slate-600">{settings.tagline}</p>
                )}
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {settings.godownAddress}
                  {settings.adminWhatsapp ? ` · Tel: ${settings.adminWhatsapp}` : ''}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-medium text-slate-600">
                  {settings.panVatNo && <span className="font-mono">PAN/VAT: {settings.panVatNo}</span>}
                  {settings.registrationNo && <span className="font-mono">Reg: {settings.registrationNo}</span>}
                  <span>FY: {settings.fiscalYearLabel || '2082/83 BS'}</span>
                </div>
              </div>
            </div>

            <div className="sm:text-right shrink-0">
              <div className="text-sm font-bold text-[#0D241C]">{activeMeta.label}</div>
              <div className="text-[11px] text-slate-500">{activeMeta.subtitle}</div>
              <div className="mt-1.5 text-[11px] text-slate-600">
                <span className="font-semibold text-slate-800">Scope:</span> {unitLabel}
              </div>
              <div className="text-[11px] font-mono text-slate-600">
                <span className="font-sans font-semibold text-slate-800">Period:</span> {periodLabel}
              </div>
            </div>
          </div>
        </div>

        {/* REPORT BODY */}
        <div className="p-4 sm:p-6 space-y-5">
          {/* 1. TRIAL BALANCE */}
          {activeReport === 'trial_balance' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
                <div className="flex items-center gap-2 text-xs">
                  {trialBalance.isBalanced ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#15803D]">
                      <CheckCircle2 className="h-4 w-4" />
                      Trial Balance Tallied (Dr = Cr)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700">
                      <AlertTriangle className="h-4 w-4" />
                      Difference Detected: {formatNpr(trialBalance.difference)}
                    </span>
                  )}
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-500">Click any account row to inspect full ledger</span>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeZeroAccounts}
                    onChange={(e) => setIncludeZeroAccounts(e.target.checked)}
                    className="rounded border-slate-300 text-[#15803D]"
                  />
                  Show zero-balance accounts
                </label>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-2.5 px-3">Code</th>
                      <th className="py-2.5 px-3">GL Account</th>
                      <th className="py-2.5 px-3 text-right">Open Dr</th>
                      <th className="py-2.5 px-3 text-right">Open Cr</th>
                      <th className="py-2.5 px-3 text-right">Period Dr</th>
                      <th className="py-2.5 px-3 text-right">Period Cr</th>
                      <th className="py-2.5 px-3 text-right">Close Dr</th>
                      <th className="py-2.5 px-3 text-right">Close Cr</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTbRows.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-slate-500">
                          No ledger activity for the selected filters.
                        </td>
                      </tr>
                    ) : (
                      filteredTbRows.map((r) => (
                        <tr
                          key={r.account.id}
                          onClick={() => setDrillAccount(r.account)}
                          className="hover:bg-emerald-50/40 cursor-pointer transition-colors"
                        >
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-700 whitespace-nowrap">
                            {r.account.code}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-slate-900">
                            <span className="inline-flex items-center gap-1">
                              {r.account.name}
                              <ArrowUpRight className="h-3 w-3 text-slate-400 print:hidden" />
                            </span>
                            <span className="block text-[10px] uppercase tracking-wide text-slate-400">
                              {r.account.group}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {r.openingDebit > 0 ? formatNpr(r.openingDebit) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {r.openingCredit > 0 ? formatNpr(r.openingCredit) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {r.periodDebit > 0 ? formatNpr(r.periodDebit) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {r.periodCredit > 0 ? formatNpr(r.periodCredit) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {r.closingDebit > 0 ? formatNpr(r.closingDebit) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {r.closingCredit > 0 ? formatNpr(r.closingCredit) : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold text-slate-900">
                      <td colSpan={2} className="py-3 px-3">
                        Grand Total ({filteredTbRows.length} accounts)
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatNpr(trialBalance.totalOpeningDebit)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatNpr(trialBalance.totalOpeningCredit)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatNpr(trialBalance.totalPeriodDebit)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatNpr(trialBalance.totalPeriodCredit)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatNpr(trialBalance.totalClosingDebit)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatNpr(trialBalance.totalClosingCredit)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}

          {/* 2. PROFIT & LOSS (PERIOD-ONLY, NO OPENING POLLUTION) */}
          {activeReport === 'profit_loss' && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Total Revenue</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(pnlReport.totalIncome)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Gross Profit</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(pnlReport.grossProfit)}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    Margin: {pnlReport.grossMarginPct}%
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Operating Expenses</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-700">
                    {formatNpr(pnlReport.totalOperatingExpense)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Net Profit / (Loss)</p>
                  <p
                    className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                      pnlReport.netProfit >= 0 ? 'text-[#15803D]' : 'text-rose-700'
                    }`}
                  >
                    {formatNpr(pnlReport.netProfit)}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    Net Margin: {pnlReport.netMarginPct}%
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Revenue */}
                <div className="rounded-lg border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex justify-between text-xs font-bold text-slate-800">
                    <span>Income &amp; Revenue (Period Only)</span>
                    <span className="font-mono tabular-nums">{formatNpr(pnlReport.totalIncome)}</span>
                  </div>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100">
                      {pnlReport.incomeRows.length === 0 ? (
                        <tr>
                          <td className="py-5 px-4 text-slate-500">No revenue entries in this period.</td>
                        </tr>
                      ) : (
                        pnlReport.incomeRows.map((r) => (
                          <tr
                            key={r.account.id}
                            onClick={() => setDrillAccount(r.account)}
                            className="hover:bg-emerald-50/40 cursor-pointer"
                          >
                            <td className="py-2.5 px-4">
                              <span className="font-mono text-slate-500 mr-2">{r.account.code}</span>
                              <span className="font-medium text-slate-900">{r.account.name}</span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                              {formatNpr(r.amount)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Direct Costs & Operating Expenses */}
                <div className="rounded-lg border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex justify-between text-xs font-bold text-slate-800">
                    <span>Direct Costs &amp; Operating Expenses</span>
                    <span className="font-mono tabular-nums">{formatNpr(pnlReport.totalExpense)}</span>
                  </div>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100">
                      {pnlReport.directCostRows.map((r) => (
                        <tr
                          key={r.account.id}
                          onClick={() => setDrillAccount(r.account)}
                          className="hover:bg-emerald-50/40 cursor-pointer"
                        >
                          <td className="py-2.5 px-4">
                            <span className="font-mono text-slate-500 mr-2">{r.account.code}</span>
                            <span className="font-medium text-slate-900">{r.account.name}</span>
                            <span className="ml-2 text-[10px] uppercase text-slate-400">Direct</span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {formatNpr(r.amount)}
                          </td>
                        </tr>
                      ))}
                      {pnlReport.operatingExpenseRows.map((r) => (
                        <tr
                          key={r.account.id}
                          onClick={() => setDrillAccount(r.account)}
                          className="hover:bg-emerald-50/40 cursor-pointer"
                        >
                          <td className="py-2.5 px-4">
                            <span className="font-mono text-slate-500 mr-2">{r.account.code}</span>
                            <span className="font-medium text-slate-900">{r.account.name}</span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {formatNpr(r.amount)}
                          </td>
                        </tr>
                      ))}
                      {pnlReport.directCostRows.length === 0 && pnlReport.operatingExpenseRows.length === 0 && (
                        <tr>
                          <td className="py-5 px-4 text-slate-500">No expense entries in this period.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* 3. BUSINESS-WISE P&L */}
          {activeReport === 'business_pnl' && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-2.5 px-3">Karobar Business Unit</th>
                    <th className="py-2.5 px-3 text-right">Revenue</th>
                    <th className="py-2.5 px-3 text-right">Direct Purchases</th>
                    <th className="py-2.5 px-3 text-right">Operating Expenses</th>
                    <th className="py-2.5 px-3 text-right">Net Profit / (Loss)</th>
                    <th className="py-2.5 px-3 text-right">Margin %</th>
                    <th className="py-2.5 px-3 text-right">Vouchers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {businessWisePnL.columns.map((c) => (
                    <tr key={c.unitId} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3 font-semibold text-slate-900">{c.unitName}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">{formatNpr(c.revenue)}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">{formatNpr(c.directPurchases)}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">{formatNpr(c.operatingExpenses)}</td>
                      <td
                        className={`py-3 px-3 text-right font-mono font-bold tabular-nums ${
                          c.netProfit >= 0 ? 'text-[#15803D]' : 'text-rose-700'
                        }`}
                      >
                        {formatNpr(c.netProfit)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">{c.marginPct}%</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-500">
                        {c.voucherCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold text-slate-900">
                    <td className="py-3 px-3">Combined Total</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatNpr(businessWisePnL.combined.revenue)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatNpr(businessWisePnL.combined.directPurchases)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatNpr(businessWisePnL.combined.operatingExpenses)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#15803D]">
                      {formatNpr(businessWisePnL.combined.netProfit)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {businessWisePnL.combined.marginPct}%
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {businessWisePnL.combined.voucherCount}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* 4. BALANCE SHEET */}
          {activeReport === 'balance_sheet' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                {balanceSheet.isBalanced ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#15803D]">
                    <CheckCircle2 className="h-4 w-4" />
                    Balance Sheet Balanced (Assets = Liabilities + Capital + Profit)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700">
                    <AlertTriangle className="h-4 w-4" />
                    Out of Balance by {formatNpr(balanceSheet.difference)}
                  </span>
                )}
                {balanceSheet.isUnitScoped && (
                  <span className="text-[11px] text-amber-700">
                    Unit-scoped view shows voucher movements for {unitLabel} only (company-wide opening capital applies to All Karobar).
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-lg border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex justify-between text-xs font-bold text-slate-900">
                    <span>Assets</span>
                    <span className="font-mono tabular-nums">{formatNpr(balanceSheet.totalAssets)}</span>
                  </div>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100">
                      {balanceSheet.assetRows.map((r) => (
                        <tr
                          key={r.account.id}
                          onClick={() => setDrillAccount(r.account)}
                          className="hover:bg-emerald-50/40 cursor-pointer"
                        >
                          <td className="py-2.5 px-4">
                            <span className="font-mono text-slate-500 mr-2">{r.account.code}</span>
                            <span className="font-medium text-slate-900">{r.account.name}</span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                            {formatNpr(r.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="rounded-lg border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex justify-between text-xs font-bold text-slate-900">
                    <span>Liabilities &amp; Owner&apos;s Equity</span>
                    <span className="font-mono tabular-nums">
                      {formatNpr(balanceSheet.totalLiabilitiesAndEquity)}
                    </span>
                  </div>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100">
                      {balanceSheet.liabilityRows.map((r) => (
                        <tr
                          key={r.account.id}
                          onClick={() => setDrillAccount(r.account)}
                          className="hover:bg-emerald-50/40 cursor-pointer"
                        >
                          <td className="py-2.5 px-4">
                            <span className="font-mono text-slate-500 mr-2">{r.account.code}</span>
                            <span className="font-medium text-slate-900">{r.account.name}</span>
                            <span className="ml-2 text-[10px] uppercase text-slate-400">Liability</span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                            {formatNpr(r.amount)}
                          </td>
                        </tr>
                      ))}
                      {balanceSheet.equityRows.map((r) => (
                        <tr
                          key={r.account.id}
                          onClick={() => setDrillAccount(r.account)}
                          className="hover:bg-emerald-50/40 cursor-pointer"
                        >
                          <td className="py-2.5 px-4">
                            <span className="font-mono text-slate-500 mr-2">{r.account.code}</span>
                            <span className="font-medium text-slate-900">{r.account.name}</span>
                            <span className="ml-2 text-[10px] uppercase text-slate-400">Capital</span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                            {formatNpr(r.amount)}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-emerald-50/40 font-semibold">
                        <td className="py-2.5 px-4 text-slate-900">Current Period Net Profit / (Loss)</td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums ${
                            balanceSheet.netProfit >= 0 ? 'text-[#15803D]' : 'text-rose-700'
                          }`}
                        >
                          {formatNpr(balanceSheet.netProfit)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* 5. CASH & BANK BOOK (ROJMEL) — NEW REPORT */}
          {activeReport === 'rojmel' && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Opening Cash + Bank</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(rojmelReport.openingCash + rojmelReport.openingBank)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Cash {formatNpr(rojmelReport.openingCash)} · Bank {formatNpr(rojmelReport.openingBank)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Period Inflows (Dr)</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#15803D]">
                    {formatNpr(rojmelReport.periodCashIn + rojmelReport.periodBankIn)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Cash {formatNpr(rojmelReport.periodCashIn)} · Bank {formatNpr(rojmelReport.periodBankIn)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Period Outflows (Cr)</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-rose-700">
                    {formatNpr(rojmelReport.periodCashOut + rojmelReport.periodBankOut)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Cash {formatNpr(rojmelReport.periodCashOut)} · Bank {formatNpr(rojmelReport.periodBankOut)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Closing Liquid Balance</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(rojmelReport.totalLiquidClosing)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Cash {formatNpr(rojmelReport.closingCash)} · Bank {formatNpr(rojmelReport.closingBank)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 print:hidden">
                {(
                  [
                    ['all', 'Cash + Bank (Combined)'],
                    ['cash', 'Cash in Hand Only (1001)'],
                    ['bank', 'Bank Only (1010)'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setRojmelModeFilter(k)}
                    className={`h-8 px-3 rounded-md text-xs font-semibold whitespace-nowrap ${
                      rojmelModeFilter === k
                        ? 'bg-[#0D241C] text-white'
                        : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Voucher</th>
                      <th className="py-2.5 px-3">Book</th>
                      <th className="py-2.5 px-3">Particulars / Narration</th>
                      <th className="py-2.5 px-3 text-right">Inflow (Dr)</th>
                      <th className="py-2.5 px-3 text-right">Outflow (Cr)</th>
                      <th className="py-2.5 px-3 text-right">Running Bal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRojmelRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-500">
                          No cash or bank transactions in this period.
                        </td>
                      </tr>
                    ) : (
                      filteredRojmelRows.map((r, idx) => (
                        <tr key={`${r.voucherNo}-${idx}`} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">{r.date}</td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {r.voucherNo}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">{r.accountName}</td>
                          <td className="py-2.5 px-3 text-slate-900">{r.narration}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#15803D]">
                            {r.cashIn > 0 ? formatNpr(r.cashIn) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700">
                            {r.cashOut > 0 ? formatNpr(r.cashOut) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {formatNpr(r.runningCash)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* 6. SALES, PURCHASE & VAT REGISTER */}
          {activeReport === 'vat_register' && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Taxable Sales</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(vatReport.totalTaxableSales)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Non-VAT: {formatNpr(vatReport.totalNonVatSales)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Net Output VAT</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(vatReport.netOutputVat)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Reversed: {formatNpr(vatReport.salesReturnVatReversed)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Net Input VAT</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(vatReport.netInputVat)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Purchases: {formatNpr(vatReport.totalTaxablePurchases)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">
                    {vatReport.netVatPayable >= 0 ? 'Net VAT Payable (IRD)' : 'VAT Credit Receivable'}
                  </p>
                  <p
                    className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                      vatReport.netVatPayable >= 0 ? 'text-amber-700' : 'text-[#15803D]'
                    }`}
                  >
                    {formatNpr(Math.abs(vatReport.netVatPayable))}
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 mb-2">
                    Sales Register ({vatReport.salesRows.length} invoices)
                  </h3>
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                          <th className="py-2 px-3">Date</th>
                          <th className="py-2 px-3">Invoice</th>
                          <th className="py-2 px-3">Customer</th>
                          <th className="py-2 px-3 text-right">Taxable</th>
                          <th className="py-2 px-3 text-right">VAT</th>
                          <th className="py-2 px-3 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {vatReport.salesRows.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-6 text-center text-slate-500">
                              No sales bills in selected period.
                            </td>
                          </tr>
                        ) : (
                          vatReport.salesRows.map((r) => (
                            <tr key={r.id}>
                              <td className="py-2 px-3 font-mono whitespace-nowrap">{r.date}</td>
                              <td className="py-2 px-3 font-mono font-semibold">{r.invoiceNo}</td>
                              <td className="py-2 px-3">{r.customerName}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{formatNpr(r.taxableAmount)}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{formatNpr(r.vatAmount)}</td>
                              <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums">{formatNpr(r.totalAmount)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 mb-2">
                    Purchase Register ({vatReport.purchaseRows.length} consignments)
                  </h3>
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                          <th className="py-2 px-3">Date</th>
                          <th className="py-2 px-3">Batch</th>
                          <th className="py-2 px-3">Supplier</th>
                          <th className="py-2 px-3 text-right">Taxable</th>
                          <th className="py-2 px-3 text-right">Input VAT</th>
                          <th className="py-2 px-3 text-right">Total Landed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {vatReport.purchaseRows.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-6 text-center text-slate-500">
                              No purchases in selected period.
                            </td>
                          </tr>
                        ) : (
                          vatReport.purchaseRows.map((r) => (
                            <tr key={r.id}>
                              <td className="py-2 px-3 font-mono whitespace-nowrap">{r.date}</td>
                              <td className="py-2 px-3 font-mono font-semibold">{r.batchCode}</td>
                              <td className="py-2 px-3">{r.supplierName}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{formatNpr(r.taxableAmount)}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{formatNpr(r.vatAmount)}</td>
                              <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums">{formatNpr(r.totalWithVat)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* 7. PARTY & ITEM SALES SUMMARY — NEW REPORT */}
          {activeReport === 'party_item_sales' && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Net Sales ({partyItemReport.totalBills} bills)</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(partyItemReport.totalNetSales)}
                  </p>
                  <p className="text-[11px] text-slate-500">Returns: {formatNpr(partyItemReport.totalReturns)}</p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Nagad Collected</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#15803D]">
                    {formatNpr(partyItemReport.totalCashCollected)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Udhaar Added</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-700">
                    {formatNpr(partyItemReport.totalUdhaarAdded)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Est. Realized Margin</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(partyItemReport.totalEstimatedProfit)}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">Avg: {partyItemReport.avgMarginPct}%</p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 print:hidden">
                <button
                  type="button"
                  onClick={() => setSalesSubTab('party')}
                  className={`h-8 px-3 rounded-md text-xs font-semibold ${
                    salesSubTab === 'party'
                      ? 'bg-[#0D241C] text-white'
                      : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Party-wise Sales ({filteredPartySales.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSalesSubTab('item')}
                  className={`h-8 px-3 rounded-md text-xs font-semibold ${
                    salesSubTab === 'item'
                      ? 'bg-[#0D241C] text-white'
                      : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Item-wise Sales &amp; Margin ({filteredItemSales.length})
                </button>
              </div>

              {salesSubTab === 'party' ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                        <th className="py-2.5 px-3">Customer / Party</th>
                        <th className="py-2.5 px-3 text-right">Bills</th>
                        <th className="py-2.5 px-3 text-right">Gross Sales</th>
                        <th className="py-2.5 px-3 text-right">Returns</th>
                        <th className="py-2.5 px-3 text-right">Net Sales</th>
                        <th className="py-2.5 px-3 text-right">Nagad</th>
                        <th className="py-2.5 px-3 text-right">Udhaar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredPartySales.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-500">
                            No party sales in selected period.
                          </td>
                        </tr>
                      ) : (
                        filteredPartySales.map((r) => (
                          <tr key={r.sellerId} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 font-semibold text-slate-900">{r.customerName}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">{r.billsCount}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatNpr(r.grossSales)}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-600">
                              {r.returnsAmount > 0 ? formatNpr(r.returnsAmount) : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-900">
                              {formatNpr(r.netSales)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#15803D]">
                              {formatNpr(r.nagadCollected)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                              {formatNpr(r.udhaarAdded)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                        <th className="py-2.5 px-3">Product / Item</th>
                        <th className="py-2.5 px-3 text-right">Qty Sold</th>
                        <th className="py-2.5 px-3 text-right">Net Revenue</th>
                        <th className="py-2.5 px-3 text-right">Est. COGS</th>
                        <th className="py-2.5 px-3 text-right">Gross Profit</th>
                        <th className="py-2.5 px-3 text-right">Margin %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredItemSales.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-500">
                            No item sales in selected period.
                          </td>
                        </tr>
                      ) : (
                        filteredItemSales.map((r) => (
                          <tr key={r.gradeId} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 font-semibold text-slate-900">{r.gradeName}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">{r.qtySold}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatNpr(r.netRevenue)}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                              {formatNpr(r.estimatedCogs)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-[#15803D]">
                              {formatNpr(r.grossProfit)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">{r.marginPct}%</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {/* 8. EXPENSE & PAYROLL SUMMARY — NEW REPORT */}
          {activeReport === 'expenses_payroll' && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Total Outflow</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(expensePayrollReport.totalOutflow)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Operating Expenses</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(expensePayrollReport.totalDailyExpenses)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Staff Payroll Paid</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(expensePayrollReport.totalPayrollPaid)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Cash vs Bank</p>
                  <p className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900">
                    Cash {formatNpr(expensePayrollReport.totalCash)}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500">
                    Bank {formatNpr(expensePayrollReport.totalBank)}
                  </p>
                </div>
              </div>

              {expensePayrollReport.categories.length > 0 && (
                <div className="rounded-lg border border-slate-200 p-4 space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    Category Share Breakdown
                  </h3>
                  {expensePayrollReport.categories.map((cat) => (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-slate-800">
                          {cat.category} <span className="text-slate-400 font-normal">({cat.count} entries)</span>
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900">
                          {formatNpr(cat.totalAmount)} ({cat.sharePct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#15803D]"
                          style={{ width: `${Math.min(100, cat.sharePct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Ref</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Paid To</th>
                      <th className="py-2.5 px-3">Mode</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredExpenseItems.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-500">
                          No expenses or payroll payouts in selected period.
                        </td>
                      </tr>
                    ) : (
                      filteredExpenseItems.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">{item.date}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">{item.refNo}</td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900">{item.category}</td>
                          <td className="py-2.5 px-3 text-slate-700">{item.paidTo}</td>
                          <td className="py-2.5 px-3 uppercase text-[11px] font-semibold text-slate-600">
                            {item.paymentMode}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {formatNpr(item.amount)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* 9. STOCK VALUATION & MARGIN (DATE-AWARE UNITS SOLD) */}
          {activeReport === 'stock_valuation' && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Stock Cost Value</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(stockValuation.totalCostValue)}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">{stockValuation.totalUnitsInStock} units in stock</p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Retail Stock Value</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(stockValuation.totalRetailValue)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Potential Margin</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#15803D]">
                    {formatNpr(stockValuation.totalPotentialProfit)}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">Avg {stockValuation.avgMarginPct}%</p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Low Stock Alerts</p>
                  <p
                    className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                      stockValuation.lowStockCount > 0 ? 'text-rose-700' : 'text-slate-900'
                    }`}
                  >
                    {stockValuation.lowStockCount}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                      <th className="py-2.5 px-3">Item / SKU</th>
                      <th className="py-2.5 px-3 text-right">In Stock</th>
                      <th className="py-2.5 px-3 text-right">Sold (Period)</th>
                      <th className="py-2.5 px-3 text-right">Avg Cost</th>
                      <th className="py-2.5 px-3 text-right">Sell Rate</th>
                      <th className="py-2.5 px-3 text-right">Cost Value</th>
                      <th className="py-2.5 px-3 text-right">Margin %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStockRows.map((r) => (
                      <tr key={r.gradeId} className={r.isLowStock ? 'bg-rose-50/40' : 'hover:bg-slate-50/70'}>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">{r.gradeName}</div>
                          <div className="text-[11px] text-slate-500">
                            {r.nepalLabel}
                            {r.isLowStock && <span className="ml-2 font-semibold text-rose-700">Low Stock</span>}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">{r.availableQty}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">{r.unitsSold}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatNpr(r.avgCostPerUnit)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatNpr(r.sellingRatePerUnit)}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">{formatNpr(r.stockCostValue)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#15803D]">{r.marginPct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* 10. CUSTOMER AGING & UDHAAR (BUSINESS-UNIT FILTERED) */}
          {activeReport === 'customer_aging' && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Total Receivable</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(customerAging.totalReceivable)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Overdue (15d+)</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-rose-700">
                    {formatNpr(customerAging.overdueAmount)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Aging (8–14d)</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-700">
                    {formatNpr(customerAging.agingAmount)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Current (0–7d)</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#15803D]">
                    {formatNpr(customerAging.currentAmount)}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                      <th className="py-2.5 px-3">Customer Shop</th>
                      <th className="py-2.5 px-3 text-right">Period Billed</th>
                      <th className="py-2.5 px-3 text-right">Current Udhaar</th>
                      <th className="py-2.5 px-3 text-right">Limit Util %</th>
                      <th className="py-2.5 px-3">Aging Bucket</th>
                      <th className="py-2.5 px-3 text-right print:hidden">Follow-Up</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAgingRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-500">
                          No matching customers for this scope.
                        </td>
                      </tr>
                    ) : (
                      filteredAgingRows.map((r) => {
                        const phoneDigits = (r.seller.whatsappPhone || '').replace(/\D/g, '');
                        const waText = encodeURIComponent(
                          `Namaste ${r.seller.ownerName} ji, gentle reminder from ${settings.firmName}: your current Udhaar balance is ${formatNpr(r.seller.currentUdhaar)}. Thank you!`
                        );
                        return (
                          <tr key={r.seller.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-slate-900">{r.seller.shopName}</div>
                              <div className="text-[11px] text-slate-500">
                                {r.seller.ownerName} · {r.seller.marketArea}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                              {formatNpr(r.periodBilled)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-900">
                              {formatNpr(r.seller.currentUdhaar)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {r.utilization}%
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span
                                className={`text-xs font-semibold ${
                                  r.bucket === 'overdue'
                                    ? 'text-rose-700'
                                    : r.bucket === 'aging'
                                      ? 'text-amber-700'
                                      : r.bucket === 'fresh'
                                        ? 'text-slate-700'
                                        : 'text-[#15803D]'
                                }`}
                              >
                                {r.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right print:hidden">
                              {r.seller.currentUdhaar > 0 && phoneDigits.length >= 8 ? (
                                <a
                                  href={`https://wa.me/${phoneDigits.startsWith('977') ? phoneDigits : `977${phoneDigits}`}?text=${waText}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] hover:underline whitespace-nowrap"
                                >
                                  <span>WhatsApp</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* 11. SUPPLIER PAYABLES SCHEDULE */}
          {activeReport === 'supplier_payables' && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Total Payable</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {formatNpr(supplierPayables.totalPayable)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Overdue</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-rose-700">
                    {formatNpr(supplierPayables.overduePayable)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Due Within 7d</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-700">
                    {formatNpr(supplierPayables.dueSoonPayable)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 p-3.5">
                  <p className="text-[11px] font-semibold uppercase text-slate-500">Settled Bills</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#15803D]">
                    {supplierPayables.settledCount}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                      <th className="py-2.5 px-3">Batch / Supplier</th>
                      <th className="py-2.5 px-3">Due Date</th>
                      <th className="py-2.5 px-3 text-right">Total Bill</th>
                      <th className="py-2.5 px-3 text-right">Paid</th>
                      <th className="py-2.5 px-3 text-right">Due Amount</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right print:hidden">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPayables.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-500">
                          No supplier purchase records in this scope.
                        </td>
                      </tr>
                    ) : (
                      filteredPayables.map((r) => (
                        <tr key={r.shipmentId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900">{r.supplierName}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {r.batchCode} · {r.itemName}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">{r.dueDate}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatNpr(r.totalBill)}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#15803D]">
                            {formatNpr(r.paidAmount)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-900">
                            {formatNpr(r.dueAmount)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                r.statusBucket === 'overdue'
                                  ? 'text-rose-700'
                                  : r.statusBucket === 'due_soon'
                                    ? 'text-amber-700'
                                    : r.statusBucket === 'settled'
                                      ? 'text-[#15803D]'
                                      : 'text-slate-700'
                              }`}
                            >
                              {r.statusLabel}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right print:hidden">
                            {r.dueAmount > 0 ? (
                              <button
                                type="button"
                                disabled={isReadOnlyMode}
                                onClick={() => {
                                  setPayingShipmentId(r.shipmentId);
                                  setPayAmount(String(r.dueAmount));
                                  setPayError(null);
                                }}
                                className="rounded-md bg-[#15803D] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#166534] disabled:opacity-50"
                              >
                                Record Payment
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">Paid</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* Printable Footer */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>{settings.invoiceFooter || 'Computer-generated financial statement.'}</span>
            <span className="font-mono">Generated on {todayIso} · {settings.firmName}</span>
          </div>
        </div>
      </div>

      {/* GL ACCOUNT LEDGER DRILL-DOWN SLIDE-OVER DRAWER */}
      {drillAccount && drillLedger && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 print:hidden">
          <div className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-[#15803D] shrink-0" />
                  <span className="font-mono text-xs font-bold text-slate-500">{drillAccount.code}</span>
                  <h3 className="font-display text-base font-bold text-slate-900 truncate">
                    {drillAccount.name}
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Scope: {unitLabel} · Period: {periodLabel}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    downloadCsvFile(
                      `ledger-${drillAccount.code}-${todayIso}.csv`,
                      ['Date', 'Voucher', 'Narration', 'Debit', 'Credit', 'Running Balance', 'Side'],
                      drillLedger.lines.map((l) => [
                        l.date,
                        l.voucherNo,
                        l.narration,
                        l.debit,
                        l.credit,
                        l.runningBalance,
                        l.runningSide,
                      ])
                    )
                  }
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => setDrillAccount(null)}
                  aria-label="Close ledger drawer"
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 p-4 bg-slate-50 border-b border-slate-200 text-xs">
              <div>
                <p className="text-slate-500">Opening Balance</p>
                <p className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                  {formatNpr(drillLedger.openingBalance)} {drillLedger.openingSide === 'debit' ? 'Dr' : 'Cr'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Period Dr / Cr</p>
                <p className="font-mono font-semibold text-slate-800 tabular-nums mt-0.5">
                  {formatNpr(drillLedger.periodDebit)} / {formatNpr(drillLedger.periodCredit)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Closing Balance</p>
                <p className="font-mono font-bold text-[#15803D] tabular-nums mt-0.5">
                  {formatNpr(drillLedger.closingBalance)} {drillLedger.closingSide === 'debit' ? 'Dr' : 'Cr'}
                </p>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {drillLedger.lines.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  No voucher postings found for this account in the selected date &amp; unit scope.
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase text-slate-500">
                      <th className="py-2 px-2">Date</th>
                      <th className="py-2 px-2">Voucher</th>
                      <th className="py-2 px-2">Narration</th>
                      <th className="py-2 px-2 text-right">Debit</th>
                      <th className="py-2 px-2 text-right">Credit</th>
                      <th className="py-2 px-2 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {drillLedger.lines.map((l, idx) => (
                      <tr key={`${l.voucherId}-${idx}`} className="hover:bg-slate-50">
                        <td className="py-2 px-2 font-mono whitespace-nowrap">{l.date}</td>
                        <td className="py-2 px-2 font-mono font-semibold whitespace-nowrap">{l.voucherNo}</td>
                        <td className="py-2 px-2 text-slate-800">{l.narration}</td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {l.debit > 0 ? formatNpr(l.debit) : '—'}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {l.credit > 0 ? formatNpr(l.credit) : '—'}
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                          {formatNpr(l.runningBalance)} {l.runningSide === 'debit' ? 'Dr' : 'Cr'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* RECORD SUPPLIER PAYMENT MODAL */}
      {payingShipmentId && payingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 print:hidden">
          <div className="w-full max-w-md rounded-xl bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Pay Supplier — {payingRow.supplierName}
                </h3>
                <p className="text-xs text-slate-500">
                  Batch {payingRow.batchCode} · Due {formatNpr(payingRow.dueAmount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingShipmentId(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handlePaySupplierSubmit} className="p-5 space-y-3.5">
              {payError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {payError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Payment Amount (NPR)
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={payingRow.dueAmount}
                  step="any"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Mode</label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as 'cash' | 'bank')}
                  className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="bank">Bank Transfer / Cheque</option>
                  <option value="cash">Cash Counter</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Reference / Cheque No. (Optional)
                </label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="e.g. IPS-99812"
                  className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayingShipmentId(null)}
                  className="h-9 px-3.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={payBusy}
                  className="h-9 px-4 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold disabled:opacity-60"
                >
                  {payBusy ? 'Saving...' : 'Confirm Settlement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
