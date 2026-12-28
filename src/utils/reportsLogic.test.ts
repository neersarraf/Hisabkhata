import test from 'node:test';
import assert from 'node:assert/strict';
import type { DailyExpense, GLAccount, Order, PayrollEntry, ReturnNote, Seller, StockBatch, Voucher } from '../types';
import {
  computeDetailedTrialBalance,
  computeExpenseAndPayrollReport,
  computeFilteredCustomerAging,
  computeGlAccountLedger,
  computePartyAndItemSalesReport,
  computePeriodProfitAndLoss,
  computeScopedBalanceSheet,
} from './reportsLogic';

const sampleGl: GLAccount[] = [
  { id: 'gl_cash', code: '1001', name: 'Cash in Hand', group: 'asset', normalBalance: 'debit', openingBalance: 100000, openingSide: 'debit', isControlAccount: false, isActive: true },
  { id: 'gl_cap', code: '3001', name: 'Owner Capital', group: 'equity', normalBalance: 'credit', openingBalance: 100000, openingSide: 'credit', isControlAccount: false, isActive: true },
  { id: 'gl_sales_w', code: '4001', name: 'Wholesale Sales', group: 'income', normalBalance: 'credit', openingBalance: 50000, openingSide: 'credit', isControlAccount: false, isActive: true },
  { id: 'gl_sales_s', code: '4002', name: 'Stationery Sales', group: 'income', normalBalance: 'credit', openingBalance: 0, openingSide: 'credit', isControlAccount: false, isActive: true },
  { id: 'gl_pur_w', code: '5001', name: 'Wholesale Purchases', group: 'expense', normalBalance: 'debit', openingBalance: 50000, openingSide: 'debit', isControlAccount: false, isActive: true },
  { id: 'gl_rent', code: '5070', name: 'Shop Rent', group: 'expense', normalBalance: 'debit', openingBalance: 0, openingSide: 'debit', isControlAccount: false, isActive: true },
];

const sampleVouchers: Voucher[] = [
  {
    id: 'v1',
    voucherNo: 'SL-001',
    voucherType: 'sales',
    voucherDate: '2026-11-10',
    businessUnitId: 'wholesale',
    narration: 'Nov wholesale sale',
    totalDebit: 20000,
    totalCredit: 20000,
    status: 'posted',
    lines: [
      { glAccountId: 'gl_cash', glAccountCode: '1001', glAccountName: 'Cash in Hand', debit: 20000, credit: 0 },
      { glAccountId: 'gl_sales_w', glAccountCode: '4001', glAccountName: 'Wholesale Sales', debit: 0, credit: 20000 },
    ],
  },
  {
    id: 'v2',
    voucherNo: 'SL-002',
    voucherType: 'sales',
    voucherDate: '2026-12-10',
    businessUnitId: 'stationery',
    narration: 'Dec stationery sale',
    totalDebit: 15000,
    totalCredit: 15000,
    status: 'posted',
    lines: [
      { glAccountId: 'gl_cash', glAccountCode: '1001', glAccountName: 'Cash in Hand', debit: 15000, credit: 0 },
      { glAccountId: 'gl_sales_s', glAccountCode: '4002', glAccountName: 'Stationery Sales', debit: 0, credit: 15000 },
    ],
  },
  {
    id: 'v3',
    voucherNo: 'PV-001',
    voucherType: 'payment',
    voucherDate: '2026-12-12',
    businessUnitId: 'stationery',
    narration: 'Dec stationery rent',
    totalDebit: 5000,
    totalCredit: 5000,
    status: 'posted',
    lines: [
      { glAccountId: 'gl_rent', glAccountCode: '5070', glAccountName: 'Shop Rent', debit: 5000, credit: 0 },
      { glAccountId: 'gl_cash', glAccountCode: '1001', glAccountName: 'Cash in Hand', debit: 0, credit: 5000 },
    ],
  },
];

test('computeDetailedTrialBalance splits Opening, Period, and Closing accurately and honors Business Unit filter', () => {
  const tbAll = computeDetailedTrialBalance(sampleGl, sampleVouchers, '2026-12-01', '2026-12-31', 'all');
  assert.equal(tbAll.isBalanced, true);
  assert.equal(tbAll.totalOpeningDebit, tbAll.totalOpeningCredit);
  assert.equal(tbAll.totalPeriodDebit, 20000);
  assert.equal(tbAll.totalPeriodCredit, 20000);

  const cashRow = tbAll.rows.find((r) => r.account.code === '1001')!;
  assert.equal(cashRow.openingDebit, 120000); // 100k opening + 20k Nov sale
  assert.equal(cashRow.periodDebit, 15000);
  assert.equal(cashRow.periodCredit, 5000);
  assert.equal(cashRow.closingDebit, 130000);

  // Scoped strictly to Stationery Shop
  const tbStn = computeDetailedTrialBalance(sampleGl, sampleVouchers, '2026-12-01', '2026-12-31', 'stationery');
  assert.equal(tbStn.isBalanced, true);
  assert.equal(tbStn.isUnitScoped, true);
  assert.equal(tbStn.rows.some((r) => r.account.code === '4001'), false);
  const stnSales = tbStn.rows.find((r) => r.account.code === '4002')!;
  assert.equal(stnSales.closingCredit, 15000);
});

test('computePeriodProfitAndLoss ignores GL opening balances and strictly respects date range and Business Unit', () => {
  const pnlDecAll = computePeriodProfitAndLoss(sampleGl, sampleVouchers, '2026-12-01', '2026-12-31', 'all');
  // Must NOT include the 50,000 opening balance on gl_sales_w or Nov sale!
  assert.equal(pnlDecAll.totalIncome, 15000);
  assert.equal(pnlDecAll.totalExpense, 5000);
  assert.equal(pnlDecAll.netProfit, 10000);

  const pnlWholesaleDec = computePeriodProfitAndLoss(sampleGl, sampleVouchers, '2026-12-01', '2026-12-31', 'wholesale');
  assert.equal(pnlWholesaleDec.totalIncome, 0);
  assert.equal(pnlWholesaleDec.netProfit, 0);
});

test('computeScopedBalanceSheet and computeGlAccountLedger tally accurately with drill-down running balance', () => {
  const bs = computeScopedBalanceSheet(sampleGl, sampleVouchers, '2026-12-31', 'all');
  assert.equal(bs.isBalanced, true);
  assert.equal(bs.totalAssets, 130000);
  assert.equal(bs.totalLiabilitiesAndEquity, 130000);

  const ledger = computeGlAccountLedger(sampleGl[0], sampleVouchers, '2026-12-01', '2026-12-31', 'all');
  assert.equal(ledger.openingBalance, 120000);
  assert.equal(ledger.lines.length, 2);
  assert.equal(ledger.lines[0].runningBalance, 135000);
  assert.equal(ledger.closingBalance, 130000);
});

test('computePartyAndItemSalesReport, computeExpenseAndPayrollReport, and computeFilteredCustomerAging compute accurate totals', () => {
  const orders: Order[] = [
    {
      id: 'o1',
      invoiceNo: 'INV-101',
      businessUnitId: 'stationery',
      sellerId: 's1',
      sellerName: 'Saraswati Books',
      gradeId: 'g_a4',
      gradeName: 'A4 Paper Carton',
      boras: 10,
      piecesPerBora: 5,
      ratePerBora: 2500,
      subtotal: 25000,
      vatEnabled: true,
      vatAmount: 3250,
      totalAmount: 28250,
      nagadPaid: 10000,
      udhaarAdded: 18250,
      paymentStatus: 'partial',
      paymentMethod: 'cash',
      orderStatus: 'delivered',
      deliveryMode: 'godown_pickup',
      orderDate: '2026-12-10',
    },
  ];
  const returns: ReturnNote[] = [
    {
      id: 'r1',
      noteNo: 'CN-01',
      noteType: 'sales_return',
      noteDate: '2026-12-12',
      businessUnitId: 'stationery',
      partyId: 's1',
      partyName: 'Saraswati Books',
      gradeId: 'g_a4',
      gradeName: 'A4 Paper Carton',
      quantity: 1,
      unitRate: 2500,
      subtotal: 2500,
      vatAmount: 325,
      totalAmount: 2825,
      reason: 'Damaged',
    },
  ];
  const batches: StockBatch[] = [
    {
      id: 'b1',
      batchCode: 'STN-01',
      businessUnitId: 'stationery',
      gradeId: 'g_a4',
      gradeName: 'A4 Paper Carton',
      origin: 'Kathmandu',
      initialBoras: 20,
      remainingBoras: 10,
      spoiledBoras: 0,
      piecesPerBora: 5,
      landedCostPerBora: 2000,
      arrivalDate: '2026-12-01',
      status: 'active',
    },
  ];

  const sales = computePartyAndItemSalesReport(orders, returns, batches, '2026-12-01', '2026-12-31', 'stationery');
  assert.equal(sales.totalBills, 1);
  assert.equal(sales.totalGrossSales, 28250);
  assert.equal(sales.totalReturns, 2825);
  assert.equal(sales.totalNetSales, 25425);
  assert.equal(sales.itemRows[0].grossProfit, 5000);

  const expenses: DailyExpense[] = [
    {
      id: 'e1',
      expenseNo: 'EXP-1',
      expenseDate: '2026-12-14',
      businessUnitId: 'stationery',
      category: 'Shop Rent',
      glAccountId: 'gl_rent',
      glAccountName: 'Shop Rent',
      paymentMode: 'bank',
      amount: 15000,
      paidTo: 'Landlord',
    },
  ];
  const payroll: PayrollEntry[] = [
    {
      id: 'p1',
      staffId: 'st1',
      staffName: 'Bikash',
      businessUnitId: 'stationery',
      monthKey: '2026-12',
      workingDays: 26,
      presentDays: 26,
      monthlySalary: 25000,
      advanceDeducted: 0,
      bonusAdded: 0,
      netPayable: 25000,
      paymentMode: 'cash',
      paidDate: '2026-12-25',
      status: 'paid',
    },
  ];
  const expRep = computeExpenseAndPayrollReport(expenses, payroll, '2026-12-01', '2026-12-31', 'stationery');
  assert.equal(expRep.totalOutflow, 40000);
  assert.equal(expRep.totalBank, 15000);
  assert.equal(expRep.totalCash, 25000);
  assert.equal(expRep.categories.length, 2);

  const sellers: Seller[] = [
    {
      id: 's1',
      shopName: 'Saraswati Books',
      ownerName: 'Ramesh',
      whatsappPhone: '9800000001',
      marketArea: 'Bagbazar',
      creditLimit: 50000,
      currentUdhaar: 18250,
      totalPurchases: 28250,
      oldestDueDate: '2026-12-01',
      status: 'active',
    },
  ];
  const aging = computeFilteredCustomerAging(sellers, orders, '2026-12-27', '2026-12-01', '2026-12-31', 'stationery');
  assert.equal(aging.rows.length, 1);
  assert.equal(aging.overdueAmount, 18250);
});
