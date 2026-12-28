import type {
  BalanceSide,
  DailyExpense,
  GLAccount,
  MandiRate,
  Order,
  PayrollEntry,
  ReturnNote,
  Seller,
  StockBatch,
  Voucher,
} from '../types';
import { roundNpr } from './accountingLogic';
import { inferBusinessUnitId, isDateInRange } from './karobarLogic';
import { getSellerDueDays } from './mandiLogic';

/**
 * Resolves a voucher's effective business unit, inferring from GL lines for legacy vouchers.
 */
export function resolveVoucherBusinessUnit(voucher: Voucher): string {
  if (voucher.businessUnitId && voucher.businessUnitId.trim()) {
    return voucher.businessUnitId.trim();
  }
  const hasStationery = (voucher.lines || []).some(
    (l) => l.glAccountCode === '4002' || l.glAccountCode === '5005'
  );
  return hasStationery ? 'stationery' : 'wholesale';
}

export function filterVouchersByUnit(vouchers: Voucher[], businessUnitId = 'all'): Voucher[] {
  if (!businessUnitId || businessUnitId === 'all') return vouchers;
  return vouchers.filter((v) => resolveVoucherBusinessUnit(v) === businessUnitId);
}

// --- 1. DETAILED TRIAL BALANCE (OPENING / PERIOD / CLOSING + UNIT FILTER) ---

export interface DetailedTrialBalanceRow {
  account: GLAccount;
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
  closingBalance: number;
  closingSide: BalanceSide;
  transactionCount: number;
}

export interface DetailedTrialBalanceReport {
  rows: DetailedTrialBalanceRow[];
  totalOpeningDebit: number;
  totalOpeningCredit: number;
  totalPeriodDebit: number;
  totalPeriodCredit: number;
  totalClosingDebit: number;
  totalClosingCredit: number;
  difference: number;
  isBalanced: boolean;
  isUnitScoped: boolean;
}

export function computeDetailedTrialBalance(
  glAccounts: GLAccount[],
  vouchers: Voucher[],
  fromDate?: string,
  toDate?: string,
  businessUnitId = 'all',
  includeZero = false
): DetailedTrialBalanceReport {
  const isUnitScoped = Boolean(businessUnitId && businessUnitId !== 'all');
  const scopedVouchers = filterVouchersByUnit(vouchers, businessUnitId).filter(
    (v) => v.status !== 'void'
  );

  const preMap = new Map<string, { debit: number; credit: number }>();
  const periodMap = new Map<string, { debit: number; credit: number; count: number }>();

  for (const v of scopedVouchers) {
    const isBefore = Boolean(fromDate && v.voucherDate < fromDate);
    const isAfter = Boolean(toDate && v.voucherDate > toDate);
    if (isAfter) continue;

    for (const line of v.lines || []) {
      const dr = roundNpr(Number(line.debit) || 0);
      const cr = roundNpr(Number(line.credit) || 0);
      if (isBefore) {
        const prev = preMap.get(line.glAccountId) || { debit: 0, credit: 0 };
        prev.debit = roundNpr(prev.debit + dr);
        prev.credit = roundNpr(prev.credit + cr);
        preMap.set(line.glAccountId, prev);
      } else {
        const curr = periodMap.get(line.glAccountId) || { debit: 0, credit: 0, count: 0 };
        curr.debit = roundNpr(curr.debit + dr);
        curr.credit = roundNpr(curr.credit + cr);
        curr.count += 1;
        periodMap.set(line.glAccountId, curr);
      }
    }
  }

  const allRows: DetailedTrialBalanceRow[] = [...glAccounts]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((account) => {
      // Base GL opening balances belong to the company as a whole ('all' scope).
      // When filtered to a single Karobar unit, only that unit's vouchers contribute so Dr === Cr stays exact.
      const baseOpening = isUnitScoped ? 0 : roundNpr(Math.max(0, Number(account.openingBalance) || 0));
      const baseOpenDr = account.openingSide === 'debit' ? baseOpening : 0;
      const baseOpenCr = account.openingSide === 'credit' ? baseOpening : 0;

      const pre = preMap.get(account.id) || { debit: 0, credit: 0 };
      const openNetDr = roundNpr(baseOpenDr + pre.debit - (baseOpenCr + pre.credit));
      const openingDebit = openNetDr >= 0 ? openNetDr : 0;
      const openingCredit = openNetDr < 0 ? roundNpr(Math.abs(openNetDr)) : 0;

      const period = periodMap.get(account.id) || { debit: 0, credit: 0, count: 0 };
      const closeNetDr = roundNpr(openingDebit + period.debit - (openingCredit + period.credit));
      const closingDebit = closeNetDr >= 0 ? closeNetDr : 0;
      const closingCredit = closeNetDr < 0 ? roundNpr(Math.abs(closeNetDr)) : 0;

      return {
        account,
        openingDebit,
        openingCredit,
        periodDebit: period.debit,
        periodCredit: period.credit,
        closingDebit,
        closingCredit,
        closingBalance: Math.max(closingDebit, closingCredit),
        closingSide: closeNetDr >= 0 ? 'debit' : 'credit',
        transactionCount: period.count,
      };
    });

  const rows = includeZero
    ? allRows
    : allRows.filter(
        (r) =>
          r.openingDebit > 0 ||
          r.openingCredit > 0 ||
          r.periodDebit > 0 ||
          r.periodCredit > 0 ||
          r.closingDebit > 0 ||
          r.closingCredit > 0
      );

  const totalOpeningDebit = roundNpr(rows.reduce((s, r) => s + r.openingDebit, 0));
  const totalOpeningCredit = roundNpr(rows.reduce((s, r) => s + r.openingCredit, 0));
  const totalPeriodDebit = roundNpr(rows.reduce((s, r) => s + r.periodDebit, 0));
  const totalPeriodCredit = roundNpr(rows.reduce((s, r) => s + r.periodCredit, 0));
  const totalClosingDebit = roundNpr(rows.reduce((s, r) => s + r.closingDebit, 0));
  const totalClosingCredit = roundNpr(rows.reduce((s, r) => s + r.closingCredit, 0));
  const difference = roundNpr(Math.abs(totalClosingDebit - totalClosingCredit));

  return {
    rows,
    totalOpeningDebit,
    totalOpeningCredit,
    totalPeriodDebit,
    totalPeriodCredit,
    totalClosingDebit,
    totalClosingCredit,
    difference,
    isBalanced: difference === 0,
    isUnitScoped,
  };
}

// --- 2. PERIOD PROFIT & LOSS (FIXED: PERIOD MOVEMENT ONLY + BUSINESS UNIT FILTER) ---

export interface PnLAccountRow {
  account: GLAccount;
  amount: number;
  transactionCount: number;
}

export interface PeriodProfitAndLossReport {
  incomeRows: PnLAccountRow[];
  directCostRows: PnLAccountRow[];
  operatingExpenseRows: PnLAccountRow[];
  totalIncome: number;
  totalDirectCost: number;
  grossProfit: number;
  grossMarginPct: number;
  totalOperatingExpense: number;
  totalExpense: number;
  netProfit: number;
  netMarginPct: number;
  isUnitScoped: boolean;
}

const DIRECT_COST_GL_CODES = new Set(['5001', '5005', '5006', '5010', '5020', '5030']);

export function computePeriodProfitAndLoss(
  glAccounts: GLAccount[],
  vouchers: Voucher[],
  fromDate?: string,
  toDate?: string,
  businessUnitId = 'all'
): PeriodProfitAndLossReport {
  const isUnitScoped = Boolean(businessUnitId && businessUnitId !== 'all');
  const scoped = filterVouchersByUnit(vouchers, businessUnitId).filter(
    (v) => v.status !== 'void' && isDateInRange(v.voucherDate, fromDate, toDate)
  );

  const periodMap = new Map<string, { debit: number; credit: number; count: number }>();
  for (const v of scoped) {
    for (const line of v.lines || []) {
      const curr = periodMap.get(line.glAccountId) || { debit: 0, credit: 0, count: 0 };
      curr.debit = roundNpr(curr.debit + (Number(line.debit) || 0));
      curr.credit = roundNpr(curr.credit + (Number(line.credit) || 0));
      curr.count += 1;
      periodMap.set(line.glAccountId, curr);
    }
  }

  const incomeRows: PnLAccountRow[] = [];
  const directCostRows: PnLAccountRow[] = [];
  const operatingExpenseRows: PnLAccountRow[] = [];

  for (const account of [...glAccounts].sort((a, b) => a.code.localeCompare(b.code))) {
    const p = periodMap.get(account.id) || { debit: 0, credit: 0, count: 0 };
    if (account.group === 'income') {
      const amount = roundNpr(p.credit - p.debit);
      if (amount !== 0 || p.count > 0) {
        incomeRows.push({ account, amount, transactionCount: p.count });
      }
    } else if (account.group === 'expense') {
      const amount = roundNpr(p.debit - p.credit);
      if (amount !== 0 || p.count > 0) {
        if (DIRECT_COST_GL_CODES.has(account.code)) {
          directCostRows.push({ account, amount, transactionCount: p.count });
        } else {
          operatingExpenseRows.push({ account, amount, transactionCount: p.count });
        }
      }
    }
  }

  const totalIncome = roundNpr(incomeRows.reduce((s, r) => s + r.amount, 0));
  const totalDirectCost = roundNpr(directCostRows.reduce((s, r) => s + r.amount, 0));
  const grossProfit = roundNpr(totalIncome - totalDirectCost);
  const grossMarginPct = totalIncome > 0 ? roundNpr((grossProfit / totalIncome) * 100) : 0;

  const totalOperatingExpense = roundNpr(operatingExpenseRows.reduce((s, r) => s + r.amount, 0));
  const totalExpense = roundNpr(totalDirectCost + totalOperatingExpense);
  const netProfit = roundNpr(totalIncome - totalExpense);
  const netMarginPct = totalIncome > 0 ? roundNpr((netProfit / totalIncome) * 100) : 0;

  return {
    incomeRows,
    directCostRows,
    operatingExpenseRows,
    totalIncome,
    totalDirectCost,
    grossProfit,
    grossMarginPct,
    totalOperatingExpense,
    totalExpense,
    netProfit,
    netMarginPct,
    isUnitScoped,
  };
}

// --- 3. SCOPED BALANCE SHEET (TO-DATE CUTOFF + UNIT FILTER + EXACT TALLY) ---

export interface ScopedBalanceSheetRow {
  account: GLAccount;
  amount: number;
  transactionCount: number;
}

export interface ScopedBalanceSheetReport {
  assetRows: ScopedBalanceSheetRow[];
  liabilityRows: ScopedBalanceSheetRow[];
  equityRows: ScopedBalanceSheetRow[];
  netProfit: number;
  totalAssets: number;
  totalLiabilities: number;
  totalEquityWithProfit: number;
  totalLiabilitiesAndEquity: number;
  difference: number;
  isBalanced: boolean;
  isUnitScoped: boolean;
}

export function computeScopedBalanceSheet(
  glAccounts: GLAccount[],
  vouchers: Voucher[],
  toDate?: string,
  businessUnitId = 'all'
): ScopedBalanceSheetReport {
  const tb = computeDetailedTrialBalance(glAccounts, vouchers, undefined, toDate, businessUnitId, true);

  const assetRows: ScopedBalanceSheetRow[] = [];
  const liabilityRows: ScopedBalanceSheetRow[] = [];
  const equityRows: ScopedBalanceSheetRow[] = [];

  let incomeNet = 0;
  let expenseNet = 0;

  for (const r of tb.rows) {
    if (r.account.group === 'asset') {
      const amount = roundNpr(r.closingDebit - r.closingCredit);
      if (amount !== 0 || r.transactionCount > 0) {
        assetRows.push({ account: r.account, amount, transactionCount: r.transactionCount });
      }
    } else if (r.account.group === 'liability') {
      const amount = roundNpr(r.closingCredit - r.closingDebit);
      if (amount !== 0 || r.transactionCount > 0) {
        liabilityRows.push({ account: r.account, amount, transactionCount: r.transactionCount });
      }
    } else if (r.account.group === 'equity') {
      const amount = roundNpr(r.closingCredit - r.closingDebit);
      if (amount !== 0 || r.transactionCount > 0) {
        equityRows.push({ account: r.account, amount, transactionCount: r.transactionCount });
      }
    } else if (r.account.group === 'income') {
      incomeNet = roundNpr(incomeNet + (r.closingCredit - r.closingDebit));
    } else if (r.account.group === 'expense') {
      expenseNet = roundNpr(expenseNet + (r.closingDebit - r.closingCredit));
    }
  }

  const netProfit = roundNpr(incomeNet - expenseNet);
  const totalAssets = roundNpr(assetRows.reduce((s, r) => s + r.amount, 0));
  const totalLiabilities = roundNpr(liabilityRows.reduce((s, r) => s + r.amount, 0));
  const baseEquity = roundNpr(equityRows.reduce((s, r) => s + r.amount, 0));
  const totalEquityWithProfit = roundNpr(baseEquity + netProfit);
  const totalLiabilitiesAndEquity = roundNpr(totalLiabilities + totalEquityWithProfit);
  const difference = roundNpr(Math.abs(totalAssets - totalLiabilitiesAndEquity));

  return {
    assetRows,
    liabilityRows,
    equityRows,
    netProfit,
    totalAssets,
    totalLiabilities,
    totalEquityWithProfit,
    totalLiabilitiesAndEquity,
    difference,
    isBalanced: difference === 0,
    isUnitScoped: tb.isUnitScoped,
  };
}

// --- 4. GL ACCOUNT LEDGER DRILL-DOWN ---

export interface GlLedgerLine {
  date: string;
  voucherId: string;
  voucherNo: string;
  voucherType: string;
  businessUnitId: string;
  narration: string;
  referenceNo?: string;
  subledgerName?: string;
  debit: number;
  credit: number;
  runningBalance: number;
  runningSide: BalanceSide;
}

export interface GlAccountLedgerReport {
  account: GLAccount;
  openingBalance: number;
  openingSide: BalanceSide;
  periodDebit: number;
  periodCredit: number;
  closingBalance: number;
  closingSide: BalanceSide;
  lines: GlLedgerLine[];
}

export function computeGlAccountLedger(
  account: GLAccount,
  vouchers: Voucher[],
  fromDate?: string,
  toDate?: string,
  businessUnitId = 'all'
): GlAccountLedgerReport {
  const isUnitScoped = Boolean(businessUnitId && businessUnitId !== 'all');
  const baseOpening = isUnitScoped ? 0 : roundNpr(Math.max(0, Number(account.openingBalance) || 0));
  let netDr = account.openingSide === 'debit' ? baseOpening : -baseOpening;

  const matched = filterVouchersByUnit(vouchers, businessUnitId)
    .filter((v) => v.status !== 'void')
    .flatMap((v) =>
      (v.lines || [])
        .filter((l) => l.glAccountId === account.id || l.glAccountCode === account.code)
        .map((l) => ({ voucher: v, line: l }))
    )
    .sort((a, b) => {
      const d = a.voucher.voucherDate.localeCompare(b.voucher.voucherDate);
      return d !== 0 ? d : a.voucher.voucherNo.localeCompare(b.voucher.voucherNo);
    });

  for (const item of matched) {
    if (fromDate && item.voucher.voucherDate < fromDate) {
      netDr = roundNpr(netDr + (Number(item.line.debit) || 0) - (Number(item.line.credit) || 0));
    }
  }

  const openingBalance = roundNpr(Math.abs(netDr));
  const openingSide: BalanceSide = netDr >= 0 ? 'debit' : 'credit';

  let periodDebit = 0;
  let periodCredit = 0;
  const lines: GlLedgerLine[] = [];

  for (const { voucher, line } of matched) {
    if (!isDateInRange(voucher.voucherDate, fromDate, toDate)) continue;
    const dr = roundNpr(Number(line.debit) || 0);
    const cr = roundNpr(Number(line.credit) || 0);
    periodDebit = roundNpr(periodDebit + dr);
    periodCredit = roundNpr(periodCredit + cr);
    netDr = roundNpr(netDr + dr - cr);
    lines.push({
      date: voucher.voucherDate,
      voucherId: voucher.id,
      voucherNo: voucher.voucherNo,
      voucherType: voucher.voucherType,
      businessUnitId: resolveVoucherBusinessUnit(voucher),
      narration: line.lineMemo || voucher.narration,
      referenceNo: voucher.referenceNo,
      subledgerName: line.subledgerName,
      debit: dr,
      credit: cr,
      runningBalance: roundNpr(Math.abs(netDr)),
      runningSide: netDr >= 0 ? 'debit' : 'credit',
    });
  }

  return {
    account,
    openingBalance,
    openingSide,
    periodDebit,
    periodCredit,
    closingBalance: roundNpr(Math.abs(netDr)),
    closingSide: netDr >= 0 ? 'debit' : 'credit',
    lines,
  };
}

// --- 5. PARTY-WISE & ITEM-WISE SALES ANALYTICS (NEW REPORT) ---

export interface PartySalesSummaryRow {
  sellerId: string;
  customerName: string;
  billsCount: number;
  taxableSales: number;
  vatCollected: number;
  grossSales: number;
  returnsAmount: number;
  netSales: number;
  nagadCollected: number;
  udhaarAdded: number;
}

export interface ItemSalesSummaryRow {
  gradeId: string;
  gradeName: string;
  businessUnitId: string;
  qtySold: number;
  grossRevenue: number;
  discountGiven: number;
  netRevenue: number;
  estimatedCogs: number;
  grossProfit: number;
  marginPct: number;
}

export interface PartyAndItemSalesReport {
  partyRows: PartySalesSummaryRow[];
  itemRows: ItemSalesSummaryRow[];
  totalBills: number;
  totalGrossSales: number;
  totalReturns: number;
  totalNetSales: number;
  totalCashCollected: number;
  totalUdhaarAdded: number;
  totalEstimatedProfit: number;
  avgMarginPct: number;
}

export function computePartyAndItemSalesReport(
  orders: Order[],
  returnNotes: ReturnNote[],
  stockBatches: StockBatch[],
  fromDate?: string,
  toDate?: string,
  businessUnitId = 'all'
): PartyAndItemSalesReport {
  // Average landed cost per grade from stock batches for realized margin estimates
  const costAccum = new Map<string, { cost: number; qty: number }>();
  for (const b of stockBatches) {
    const qty = Math.max(1, b.initialBoras || b.remainingBoras || 0);
    const curr = costAccum.get(b.gradeId) || { cost: 0, qty: 0 };
    curr.cost = roundNpr(curr.cost + qty * (b.landedCostPerBora || 0));
    curr.qty += qty;
    costAccum.set(b.gradeId, curr);
  }

  const partyMap = new Map<string, PartySalesSummaryRow>();
  const itemMap = new Map<string, ItemSalesSummaryRow>();

  let totalBills = 0;
  let totalGrossSales = 0;
  let totalCashCollected = 0;
  let totalUdhaarAdded = 0;

  for (const o of orders) {
    if (o.orderStatus === 'cancelled' || o.orderStatus === 'pending_approval') continue;
    if (!isDateInRange(o.orderDate, fromDate, toDate)) continue;
    const unitId = inferBusinessUnitId(o.businessUnitId, o.gradeName);
    if (businessUnitId !== 'all' && unitId !== businessUnitId) continue;

    totalBills += 1;
    const vatAmt = o.vatEnabled ? roundNpr(o.vatAmount || 0) : 0;
    const taxable = roundNpr(o.subtotal ?? o.totalAmount - vatAmt);
    totalGrossSales = roundNpr(totalGrossSales + o.totalAmount);
    totalCashCollected = roundNpr(totalCashCollected + (o.nagadPaid || 0));
    totalUdhaarAdded = roundNpr(totalUdhaarAdded + (o.udhaarAdded || 0));

    const pKey = o.sellerId || o.sellerName;
    const pRow = partyMap.get(pKey) || {
      sellerId: o.sellerId,
      customerName: o.sellerName,
      billsCount: 0,
      taxableSales: 0,
      vatCollected: 0,
      grossSales: 0,
      returnsAmount: 0,
      netSales: 0,
      nagadCollected: 0,
      udhaarAdded: 0,
    };
    pRow.billsCount += 1;
    pRow.taxableSales = roundNpr(pRow.taxableSales + taxable);
    pRow.vatCollected = roundNpr(pRow.vatCollected + vatAmt);
    pRow.grossSales = roundNpr(pRow.grossSales + o.totalAmount);
    pRow.nagadCollected = roundNpr(pRow.nagadCollected + (o.nagadPaid || 0));
    pRow.udhaarAdded = roundNpr(pRow.udhaarAdded + (o.udhaarAdded || 0));
    partyMap.set(pKey, pRow);

    const lines =
      o.lineItems && o.lineItems.length > 0
        ? o.lineItems
        : [
            {
              gradeId: o.gradeId,
              gradeName: o.gradeName,
              qty: o.boras,
              piecesPerUnit: o.piecesPerBora,
              unitRate: o.ratePerBora,
              discount: o.discountAmount || 0,
              lineTotal: taxable,
            },
          ];

    for (const li of lines) {
      const iRow = itemMap.get(li.gradeId) || {
        gradeId: li.gradeId,
        gradeName: li.gradeName,
        businessUnitId: unitId,
        qtySold: 0,
        grossRevenue: 0,
        discountGiven: 0,
        netRevenue: 0,
        estimatedCogs: 0,
        grossProfit: 0,
        marginPct: 0,
      };
      const grossLine = roundNpr(li.qty * li.unitRate);
      const batchAvg = costAccum.get(li.gradeId);
      const unitCost =
        batchAvg && batchAvg.qty > 0
          ? roundNpr(batchAvg.cost / batchAvg.qty)
          : roundNpr(li.unitRate * 0.78);
      const lineCogs = roundNpr(li.qty * unitCost);

      iRow.qtySold += li.qty;
      iRow.grossRevenue = roundNpr(iRow.grossRevenue + grossLine);
      iRow.discountGiven = roundNpr(iRow.discountGiven + (li.discount || 0));
      iRow.netRevenue = roundNpr(iRow.netRevenue + li.lineTotal);
      iRow.estimatedCogs = roundNpr(iRow.estimatedCogs + lineCogs);
      itemMap.set(li.gradeId, iRow);
    }
  }

  let totalReturns = 0;
  for (const rn of returnNotes) {
    if (rn.noteType !== 'sales_return') continue;
    if (!isDateInRange(rn.noteDate, fromDate, toDate)) continue;
    if (businessUnitId !== 'all' && rn.businessUnitId !== businessUnitId) continue;
    totalReturns = roundNpr(totalReturns + (rn.totalAmount || 0));
    const pRow = partyMap.get(rn.partyId);
    if (pRow) {
      pRow.returnsAmount = roundNpr(pRow.returnsAmount + (rn.totalAmount || 0));
    }
  }

  const partyRows = Array.from(partyMap.values())
    .map((p) => ({ ...p, netSales: roundNpr(p.grossSales - p.returnsAmount) }))
    .sort((a, b) => b.netSales - a.netSales);

  const itemRows = Array.from(itemMap.values())
    .map((i) => {
      const grossProfit = roundNpr(i.netRevenue - i.estimatedCogs);
      const marginPct = i.netRevenue > 0 ? roundNpr((grossProfit / i.netRevenue) * 100) : 0;
      return { ...i, grossProfit, marginPct };
    })
    .sort((a, b) => b.netRevenue - a.netRevenue);

  const totalNetSales = roundNpr(totalGrossSales - totalReturns);
  const totalItemRev = roundNpr(itemRows.reduce((s, r) => s + r.netRevenue, 0));
  const totalEstimatedProfit = roundNpr(itemRows.reduce((s, r) => s + r.grossProfit, 0));
  const avgMarginPct = totalItemRev > 0 ? roundNpr((totalEstimatedProfit / totalItemRev) * 100) : 0;

  return {
    partyRows,
    itemRows,
    totalBills,
    totalGrossSales,
    totalReturns,
    totalNetSales,
    totalCashCollected,
    totalUdhaarAdded,
    totalEstimatedProfit,
    avgMarginPct,
  };
}

// --- 6. EXPENSE & PAYROLL BREAKDOWN REPORT (NEW REPORT) ---

export interface ExpenseCategorySummaryRow {
  category: string;
  glAccountName: string;
  count: number;
  cashAmount: number;
  bankAmount: number;
  totalAmount: number;
  sharePct: number;
}

export interface ExpenseDetailItem {
  id: string;
  date: string;
  refNo: string;
  source: 'expense' | 'payroll';
  businessUnitId: string;
  category: string;
  paidTo: string;
  paymentMode: 'cash' | 'bank';
  amount: number;
  note?: string;
}

export interface ExpenseAndPayrollReport {
  categories: ExpenseCategorySummaryRow[];
  items: ExpenseDetailItem[];
  totalDailyExpenses: number;
  totalPayrollPaid: number;
  totalOutflow: number;
  totalCash: number;
  totalBank: number;
}

export function computeExpenseAndPayrollReport(
  expenses: DailyExpense[],
  payrollEntries: PayrollEntry[],
  fromDate?: string,
  toDate?: string,
  businessUnitId = 'all'
): ExpenseAndPayrollReport {
  const catMap = new Map<
    string,
    { category: string; glAccountName: string; count: number; cashAmount: number; bankAmount: number; totalAmount: number }
  >();
  const items: ExpenseDetailItem[] = [];

  let totalDailyExpenses = 0;
  let totalPayrollPaid = 0;
  let totalCash = 0;
  let totalBank = 0;

  for (const e of expenses) {
    if (!isDateInRange(e.expenseDate, fromDate, toDate)) continue;
    if (businessUnitId !== 'all' && e.businessUnitId !== businessUnitId) continue;

    const amt = roundNpr(e.amount || 0);
    totalDailyExpenses = roundNpr(totalDailyExpenses + amt);
    if (e.paymentMode === 'bank') totalBank = roundNpr(totalBank + amt);
    else totalCash = roundNpr(totalCash + amt);

    const key = e.category || 'General Expense';
    const cat = catMap.get(key) || {
      category: key,
      glAccountName: e.glAccountName || 'Operating Expense',
      count: 0,
      cashAmount: 0,
      bankAmount: 0,
      totalAmount: 0,
    };
    cat.count += 1;
    if (e.paymentMode === 'bank') cat.bankAmount = roundNpr(cat.bankAmount + amt);
    else cat.cashAmount = roundNpr(cat.cashAmount + amt);
    cat.totalAmount = roundNpr(cat.totalAmount + amt);
    catMap.set(key, cat);

    items.push({
      id: e.id,
      date: e.expenseDate,
      refNo: e.expenseNo,
      source: 'expense',
      businessUnitId: e.businessUnitId,
      category: key,
      paidTo: e.paidTo,
      paymentMode: e.paymentMode,
      amount: amt,
      note: e.note,
    });
  }

  for (const p of payrollEntries) {
    if (p.status !== 'paid') continue;
    if (!isDateInRange(p.paidDate, fromDate, toDate)) continue;
    if (businessUnitId !== 'all' && p.businessUnitId !== businessUnitId) continue;

    const amt = roundNpr(p.netPayable || 0);
    totalPayrollPaid = roundNpr(totalPayrollPaid + amt);
    if (p.paymentMode === 'bank') totalBank = roundNpr(totalBank + amt);
    else totalCash = roundNpr(totalCash + amt);

    const key = 'Staff Salaries & Payroll';
    const cat = catMap.get(key) || {
      category: key,
      glAccountName: '5060 · Staff Salaries & Wages',
      count: 0,
      cashAmount: 0,
      bankAmount: 0,
      totalAmount: 0,
    };
    cat.count += 1;
    if (p.paymentMode === 'bank') cat.bankAmount = roundNpr(cat.bankAmount + amt);
    else cat.cashAmount = roundNpr(cat.cashAmount + amt);
    cat.totalAmount = roundNpr(cat.totalAmount + amt);
    catMap.set(key, cat);

    items.push({
      id: p.id,
      date: p.paidDate,
      refNo: `SAL-${p.monthKey}`,
      source: 'payroll',
      businessUnitId: p.businessUnitId,
      category: key,
      paidTo: p.staffName,
      paymentMode: p.paymentMode,
      amount: amt,
      note: p.note || `${p.presentDays}/${p.workingDays} days`,
    });
  }

  const totalOutflow = roundNpr(totalDailyExpenses + totalPayrollPaid);
  const categories: ExpenseCategorySummaryRow[] = Array.from(catMap.values())
    .map((c) => ({
      ...c,
      sharePct: totalOutflow > 0 ? roundNpr((c.totalAmount / totalOutflow) * 100) : 0,
    }))
    .sort((a, b) => b.totalAmount - a.totalAmount);

  items.sort((a, b) => b.date.localeCompare(a.date));

  return {
    categories,
    items,
    totalDailyExpenses,
    totalPayrollPaid,
    totalOutflow,
    totalCash,
    totalBank,
  };
}

// --- 7. FILTERED CUSTOMER AGING (RESPECTS BUSINESS UNIT & BUCKETS) ---

export interface CustomerAgingRow {
  seller: Seller;
  days: number;
  bucket: 'settled' | 'fresh' | 'aging' | 'overdue';
  label: string;
  utilization: number;
  periodBilled: number;
}

export interface CustomerAgingSummary {
  rows: CustomerAgingRow[];
  totalReceivable: number;
  overdueAmount: number;
  agingAmount: number;
  currentAmount: number;
}

export function computeFilteredCustomerAging(
  sellers: Seller[],
  orders: Order[],
  todayIso: string,
  fromDate?: string,
  toDate?: string,
  businessUnitId = 'all'
): CustomerAgingSummary {
  const periodBilledBySeller = new Map<string, number>();
  const sellersWithUnitActivity = new Set<string>();

  for (const o of orders) {
    if (o.orderStatus === 'cancelled' || o.orderStatus === 'pending_approval') continue;
    const unitId = inferBusinessUnitId(o.businessUnitId, o.gradeName);
    if (businessUnitId !== 'all' && unitId !== businessUnitId) continue;
    sellersWithUnitActivity.add(o.sellerId);
    if (isDateInRange(o.orderDate, fromDate, toDate)) {
      periodBilledBySeller.set(
        o.sellerId,
        roundNpr((periodBilledBySeller.get(o.sellerId) || 0) + o.totalAmount)
      );
    }
  }

  let totalReceivable = 0;
  let overdueAmount = 0;
  let agingAmount = 0;
  let currentAmount = 0;

  const rows: CustomerAgingRow[] = sellers
    .filter((s) => (s.partyType || 'customer') === 'customer')
    .filter((s) => businessUnitId === 'all' || sellersWithUnitActivity.has(s.id))
    .map((s) => {
      const days = getSellerDueDays(s, todayIso);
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

      if (s.currentUdhaar > 0) {
        totalReceivable = roundNpr(totalReceivable + s.currentUdhaar);
        if (bucket === 'overdue') overdueAmount = roundNpr(overdueAmount + s.currentUdhaar);
        else if (bucket === 'aging') agingAmount = roundNpr(agingAmount + s.currentUdhaar);
        else currentAmount = roundNpr(currentAmount + s.currentUdhaar);
      }

      return {
        seller: s,
        days,
        bucket,
        label,
        utilization,
        periodBilled: periodBilledBySeller.get(s.id) || 0,
      };
    })
    .sort((a, b) => b.seller.currentUdhaar - a.seller.currentUdhaar);

  return {
    rows,
    totalReceivable,
    overdueAmount,
    agingAmount,
    currentAmount,
  };
}

// --- 8. DATE-AWARE STOCK VALUATION HELPER ---

export function filterOrdersForStockReport(
  orders: Order[],
  fromDate?: string,
  toDate?: string
): Order[] {
  return orders.filter((o) => isDateInRange(o.orderDate, fromDate, toDate));
}

export function getStockValuationItemMatches(
  mandiRates: MandiRate[],
  queryStr: string
): Set<string> {
  const q = (queryStr || '').trim().toLowerCase();
  if (!q) return new Set(mandiRates.map((m) => m.gradeId));
  return new Set(
    mandiRates
      .filter(
        (m) =>
          m.gradeName.toLowerCase().includes(q) ||
          (m.nepalLabel || '').toLowerCase().includes(q)
      )
      .map((m) => m.gradeId)
  );
}
