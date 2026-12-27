import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExpenseAutoVoucher,
  buildPayrollAutoVoucher,
  buildPurchaseAutoVoucher,
  buildReturnAutoVoucher,
  buildSalesAutoVoucher,
  calculateMultiItemBill,
  calculatePayrollNetPayable,
  computeBusinessWisePnL,
  computeRojmelReport,
  computeSalesPurchaseVatRegister,
  computeStockValuationReport,
  computeSupplierPayableAging,
  DEFAULT_BUSINESS_UNITS,
} from './karobarLogic';
import { createSeedDataset } from '../data/seedData';
import type { Order, ReturnNote, Shipment } from '../types';

test('calculateMultiItemBill computes line discounts and optional 13% Nepal VAT accurately', () => {
  const vatBill = calculateMultiItemBill(
    [
      { gradeId: 'item-a4-paper', gradeName: 'A4 Paper', qty: 4, piecesPerUnit: 5, unitRate: 2500, discount: 500 },
      { gradeId: 'item-gel-pens', gradeName: 'Gel Pens', qty: 10, piecesPerUnit: 50, unitRate: 650, discount: 0 },
    ],
    true,
    13
  );
  // Gross = 10000 + 6500 = 16500; Discount = 500; Subtotal = 16000; 13% VAT = 2080; Grand Total = 18080
  assert.equal(vatBill.totalQty, 14);
  assert.equal(vatBill.grossAmount, 16500);
  assert.equal(vatBill.discountAmount, 500);
  assert.equal(vatBill.subtotal, 16000);
  assert.equal(vatBill.vatAmount, 2080);
  assert.equal(vatBill.grandTotal, 18080);

  const panBill = calculateMultiItemBill(
    [{ gradeId: 'item-a4-paper', gradeName: 'A4 Paper', qty: 2, piecesPerUnit: 5, unitRate: 2500, discount: 0 }],
    false,
    13
  );
  assert.equal(panBill.vatAmount, 0);
  assert.equal(panBill.grandTotal, 5000);
});

test('calculatePayrollNetPayable computes pro-rata salary, bonus, and advance deduction', () => {
  const res = calculatePayrollNetPayable(26000, 26, 24, 1500, 3000);
  // 24/26 * 26000 = 24000 + 1500 - 3000 = 22500
  assert.equal(res.proRataSalary, 24000);
  assert.equal(res.netPayable, 22500);
});

test('auto-posting GL voucher builders always produce strictly balanced Dr === Cr entries', () => {
  const seed = createSeedDataset();
  // Ensure VAT/Return/Payroll GL accounts exist for test
  const extraGls = [
    ...seed.glAccounts,
    { id: 'gl-1300', code: '1300', name: 'VAT Receivable', group: 'asset' as const, normalBalance: 'debit' as const, openingBalance: 0, openingSide: 'debit' as const, isControlAccount: false, isActive: true },
    { id: 'gl-2300', code: '2300', name: 'VAT Payable', group: 'liability' as const, normalBalance: 'credit' as const, openingBalance: 0, openingSide: 'credit' as const, isControlAccount: false, isActive: true },
    { id: 'gl-4003', code: '4003', name: 'Sales Returns', group: 'income' as const, normalBalance: 'debit' as const, openingBalance: 0, openingSide: 'debit' as const, isControlAccount: false, isActive: true },
    { id: 'gl-5006', code: '5006', name: 'Purchase Returns', group: 'expense' as const, normalBalance: 'credit' as const, openingBalance: 0, openingSide: 'credit' as const, isControlAccount: false, isActive: true },
    { id: 'gl-5060', code: '5060', name: 'Staff Salaries', group: 'expense' as const, normalBalance: 'debit' as const, openingBalance: 0, openingSide: 'debit' as const, isControlAccount: false, isActive: true },
    { id: 'gl-5070', code: '5070', name: 'Daily Expenses', group: 'expense' as const, normalBalance: 'debit' as const, openingBalance: 0, openingSide: 'debit' as const, isControlAccount: false, isActive: true },
  ];

  const order: Order = {
    id: 'ord-test-1',
    invoiceNo: 'VK-2026-901',
    businessUnitId: 'stationery',
    sellerId: 'sel-newroad-6',
    sellerName: 'New Road Book & Stationery Mart',
    gradeId: 'item-a4-paper',
    gradeName: 'A4 Paper',
    boras: 4,
    piecesPerBora: 5,
    ratePerBora: 2500,
    subtotal: 10000,
    discountAmount: 0,
    vatEnabled: true,
    vatRate: 13,
    vatAmount: 1300,
    totalAmount: 11300,
    nagadPaid: 5000,
    udhaarAdded: 6300,
    paymentStatus: 'partial',
    paymentMethod: 'mixed',
    orderStatus: 'confirmed',
    deliveryMode: 'godown_pickup',
    orderDate: '2026-12-26',
  };

  const salesV = buildSalesAutoVoucher({
    order,
    seller: seed.sellers.find((s) => s.id === 'sel-newroad-6'),
    glAccounts: extraGls,
    subledgers: seed.subledgers,
  });
  assert.ok(salesV);
  assert.equal(salesV.totalDebit, 11300);
  assert.equal(salesV.totalCredit, 11300);
  assert.equal(salesV.businessUnitId, 'stationery');
  assert.ok(salesV.lines.some((l) => l.glAccountCode === '4002' && l.credit === 10000));
  assert.ok(salesV.lines.some((l) => l.glAccountCode === '2300' && l.credit === 1300));

  const shipment: Shipment = {
    id: 'shp-test-1',
    batchCode: 'STN-901',
    businessUnitId: 'stationery',
    supplierId: 'pty-sup-janak',
    supplierName: 'Janak Paper Distributors',
    origin: 'Kathmandu',
    truckNo: 'BA-1-CH-2211',
    biltiNo: 'INV-881',
    gradeId: 'item-a4-paper',
    gradeName: 'A4 Paper',
    boras: 20,
    piecesPerBora: 5,
    baseCost: 40000,
    freightBhada: 1000,
    customsBhansar: 0,
    laborHamali: 500,
    otherExpenses: 0,
    vatEnabled: true,
    vatAmount: 5200,
    totalLandedCost: 41500,
    landedCostPerBora: 2075,
    paymentStatus: 'partial',
    paidAmount: 20000,
    dueAmount: 26700,
    dueDate: '2027-01-10',
    arrivalDate: '2026-12-26',
    status: 'received',
  };

  const purV = buildPurchaseAutoVoucher({
    shipment,
    glAccounts: extraGls,
    subledgers: seed.subledgers,
  });
  assert.ok(purV);
  assert.equal(purV.totalDebit, 46700);
  assert.equal(purV.totalCredit, 46700);
  assert.ok(purV.lines.some((l) => l.glAccountCode === '1300' && l.debit === 5200));

  const expV = buildExpenseAutoVoucher({
    expenseId: 'exp-1',
    expenseNo: 'EXP-101',
    expenseDate: '2026-12-26',
    businessUnitId: 'stationery',
    category: 'Electricity',
    glAccountId: 'gl-5070',
    paymentMode: 'cash',
    amount: 2500,
    paidTo: 'NEA',
    glAccounts: extraGls,
    subledgers: seed.subledgers,
  });
  assert.ok(expV);
  assert.equal(expV.totalDebit, 2500);
  assert.equal(expV.totalCredit, 2500);

  const retNote: ReturnNote = {
    id: 'ret-1',
    noteNo: 'CN-101',
    noteType: 'sales_return',
    noteDate: '2026-12-26',
    businessUnitId: 'stationery',
    partyId: 'sel-newroad-6',
    partyName: 'New Road Book & Stationery Mart',
    gradeId: 'item-a4-paper',
    gradeName: 'A4 Paper',
    quantity: 1,
    unitRate: 2500,
    subtotal: 2500,
    vatAmount: 325,
    totalAmount: 2825,
    reason: 'Damaged box',
  };
  const retV = buildReturnAutoVoucher({
    returnNote: retNote,
    glAccounts: extraGls,
    subledgers: seed.subledgers,
  });
  assert.ok(retV);
  assert.equal(retV.totalDebit, 2825);
  assert.equal(retV.totalCredit, 2825);

  const payV = buildPayrollAutoVoucher({
    payrollId: 'pay-1',
    staffName: 'Suman Karki',
    monthKey: '2026-12',
    businessUnitId: 'stationery',
    netPayable: 22500,
    paymentMode: 'bank',
    paidDate: '2026-12-26',
    glAccounts: extraGls,
    subledgers: seed.subledgers,
  });
  assert.ok(payV);
  assert.equal(payV.totalDebit, 22500);
  assert.equal(payV.totalCredit, 22500);
});

test('computeSalesPurchaseVatRegister computes Output VAT minus Input VAT and return reversals', () => {
  const vatReport = computeSalesPurchaseVatRegister(
    [
      {
        id: 'o1',
        invoiceNo: 'VK-1',
        businessUnitId: 'stationery',
        sellerId: 's1',
        sellerName: 'Buyer A',
        gradeId: 'item-a4-paper',
        gradeName: 'A4 Paper',
        boras: 10,
        piecesPerBora: 5,
        ratePerBora: 2000,
        subtotal: 20000,
        vatEnabled: true,
        vatRate: 13,
        vatAmount: 2600,
        totalAmount: 22600,
        nagadPaid: 22600,
        udhaarAdded: 0,
        paymentStatus: 'nagad_paid',
        paymentMethod: 'cash',
        orderStatus: 'delivered',
        deliveryMode: 'godown_pickup',
        orderDate: '2026-12-20',
      },
    ],
    [
      {
        id: 'p1',
        batchCode: 'STN-1',
        businessUnitId: 'stationery',
        supplierName: 'Janak Paper',
        origin: 'KTM',
        truckNo: 'BA-1',
        biltiNo: 'B1',
        gradeId: 'item-a4-paper',
        gradeName: 'A4 Paper',
        boras: 10,
        piecesPerBora: 5,
        baseCost: 15000,
        freightBhada: 0,
        customsBhansar: 0,
        laborHamali: 0,
        otherExpenses: 0,
        vatEnabled: true,
        vatAmount: 1950,
        totalLandedCost: 15000,
        landedCostPerBora: 1500,
        arrivalDate: '2026-12-18',
        status: 'received',
      },
    ],
    [
      {
        id: 'r1',
        noteNo: 'CN-1',
        noteType: 'sales_return',
        noteDate: '2026-12-21',
        businessUnitId: 'stationery',
        partyId: 's1',
        partyName: 'Buyer A',
        gradeId: 'item-a4-paper',
        gradeName: 'A4 Paper',
        quantity: 1,
        unitRate: 2000,
        subtotal: 2000,
        vatAmount: 260,
        totalAmount: 2260,
        reason: 'Torn ream',
      },
    ],
    '2026-12-01',
    '2026-12-31',
    'stationery'
  );

  assert.equal(vatReport.outputVat, 2600);
  assert.equal(vatReport.salesReturnVatReversed, 260);
  assert.equal(vatReport.netOutputVat, 2340);
  assert.equal(vatReport.netInputVat, 1950);
  assert.equal(vatReport.netVatPayable, 390);
});

test('computeStockValuationReport, computeBusinessWisePnL, computeRojmelReport, and computeSupplierPayableAging return consistent totals', () => {
  const seed = createSeedDataset();
  const valuation = computeStockValuationReport(seed.mandiRates, seed.stockBatches, seed.orders, 'all');
  assert.equal(valuation.rows.length, seed.mandiRates.length);
  assert.ok(valuation.totalCostValue > 0);
  assert.ok(valuation.totalRetailValue > valuation.totalCostValue);

  const bizPnl = computeBusinessWisePnL(seed.glAccounts, seed.vouchers, DEFAULT_BUSINESS_UNITS);
  assert.equal(
    bizPnl.combined.netProfit,
    Math.round((bizPnl.combined.revenue - bizPnl.combined.totalExpenses) * 100) / 100
  );

  const rojmel = computeRojmelReport(seed.glAccounts, seed.vouchers);
  assert.equal(
    rojmel.totalLiquidClosing,
    Math.round((rojmel.closingCash + rojmel.closingBank) * 100) / 100
  );

  const supAging = computeSupplierPayableAging(
    [
      {
        ...seed.shipments[0],
        paidAmount: 200000,
        dueAmount: 440000,
        dueDate: '2026-12-10',
      },
    ],
    '2026-12-26',
    'all'
  );
  assert.equal(supAging.totalPayable, 440000);
  assert.equal(supAging.overduePayable, 440000);
  assert.equal(supAging.rows[0].statusBucket, 'overdue');
  assert.equal(supAging.rows[0].daysOverdue, 16);
});

test('createSeedDataset produces 100% balanced double-entry vouchers, Trial Balance, and Balance Sheet', async () => {
  const { computeTrialBalance, computeBalanceSheet } = await import('./accountingLogic');
  const seed = createSeedDataset();

  for (const v of seed.vouchers) {
    const sumDr = Math.round(v.lines.reduce((s, l) => s + l.debit, 0) * 100) / 100;
    const sumCr = Math.round(v.lines.reduce((s, l) => s + l.credit, 0) * 100) / 100;
    assert.equal(sumDr, sumCr, `Voucher ${v.voucherNo} must balance Dr === Cr`);
    assert.equal(v.totalDebit, sumDr, `Voucher ${v.voucherNo} totalDebit mismatch`);
    assert.equal(v.totalCredit, sumCr, `Voucher ${v.voucherNo} totalCredit mismatch`);
  }

  const tb = computeTrialBalance(seed.glAccounts, seed.vouchers, false);
  assert.equal(tb.isBalanced, true, `Seed Trial Balance out of balance by ${tb.difference}`);

  const bs = computeBalanceSheet(seed.glAccounts, seed.vouchers);
  assert.equal(bs.isBalanced, true, `Seed Balance Sheet out of balance by ${bs.difference}`);
});

