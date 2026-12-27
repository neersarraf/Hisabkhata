import test from 'node:test';
import assert from 'node:assert/strict';
import type { GLAccount, Subledger, Voucher } from '../types';
import {
  buildCsv,
  computeBalanceSheet,
  computeControlReconciliation,
  computeGlBalances,
  computeProfitAndLoss,
  computeSubledgerBalances,
  computeSubledgerStatement,
  computeTrialBalance,
  validateVoucherLines,
} from './accountingLogic';

const sampleGLs: GLAccount[] = [
  {
    id: 'gl-cash',
    code: '1001',
    name: 'Cash in Hand',
    group: 'asset',
    normalBalance: 'debit',
    openingBalance: 500000,
    openingSide: 'debit',
    isControlAccount: false,
    isActive: true,
  },
  {
    id: 'gl-debtors',
    code: '1100',
    name: 'Sundry Debtors (Market Udhaar)',
    group: 'asset',
    normalBalance: 'debit',
    openingBalance: 100000,
    openingSide: 'debit',
    isControlAccount: true,
    isActive: true,
  },
  {
    id: 'gl-capital',
    code: '3001',
    name: 'Proprietor Capital',
    group: 'equity',
    normalBalance: 'credit',
    openingBalance: 600000,
    openingSide: 'credit',
    isControlAccount: false,
    isActive: true,
  },
  {
    id: 'gl-sales',
    code: '4001',
    name: 'Wholesale Coconut Sales',
    group: 'income',
    normalBalance: 'credit',
    openingBalance: 0,
    openingSide: 'credit',
    isControlAccount: false,
    isActive: true,
  },
  {
    id: 'gl-bhada',
    code: '5020',
    name: 'Truck Bhada Expense',
    group: 'expense',
    normalBalance: 'debit',
    openingBalance: 0,
    openingSide: 'debit',
    isControlAccount: false,
    isActive: true,
  },
];

const sampleSubs: Subledger[] = [
  {
    id: 'sub-kalimati',
    code: 'CUST-001',
    name: 'Kalimati Falful Bhandar',
    glAccountId: 'gl-debtors',
    glAccountCode: '1100',
    glAccountName: 'Sundry Debtors (Market Udhaar)',
    subledgerType: 'customer',
    openingBalance: 100000,
    openingSide: 'debit',
    isActive: true,
  },
];

const sampleVouchers: Voucher[] = [
  {
    id: 'v1',
    voucherNo: 'SL-001',
    voucherType: 'sales',
    voucherDate: '2026-03-01',
    narration: 'Bulk sale to Kalimati (partial Nagad + Udhaar)',
    totalDebit: 150000,
    totalCredit: 150000,
    status: 'posted',
    lines: [
      {
        glAccountId: 'gl-cash',
        glAccountCode: '1001',
        glAccountName: 'Cash in Hand',
        debit: 50000,
        credit: 0,
      },
      {
        glAccountId: 'gl-debtors',
        glAccountCode: '1100',
        glAccountName: 'Sundry Debtors (Market Udhaar)',
        subledgerId: 'sub-kalimati',
        subledgerName: 'Kalimati Falful Bhandar',
        debit: 100000,
        credit: 0,
      },
      {
        glAccountId: 'gl-sales',
        glAccountCode: '4001',
        glAccountName: 'Wholesale Coconut Sales',
        debit: 0,
        credit: 150000,
      },
    ],
  },
  {
    id: 'v2',
    voucherNo: 'PV-001',
    voucherType: 'payment',
    voucherDate: '2026-03-02',
    narration: 'Truck Bhada paid in cash',
    totalDebit: 20000,
    totalCredit: 20000,
    status: 'posted',
    lines: [
      {
        glAccountId: 'gl-bhada',
        glAccountCode: '5020',
        glAccountName: 'Truck Bhada Expense',
        debit: 20000,
        credit: 0,
      },
      {
        glAccountId: 'gl-cash',
        glAccountCode: '1001',
        glAccountName: 'Cash in Hand',
        debit: 0,
        credit: 20000,
      },
    ],
  },
  {
    id: 'v3',
    voucherNo: 'RV-001',
    voucherType: 'receipt',
    voucherDate: '2026-03-03',
    narration: 'Cash Vasuli from Kalimati',
    totalDebit: 40000,
    totalCredit: 40000,
    status: 'posted',
    lines: [
      {
        glAccountId: 'gl-cash',
        glAccountCode: '1001',
        glAccountName: 'Cash in Hand',
        debit: 40000,
        credit: 0,
      },
      {
        glAccountId: 'gl-debtors',
        glAccountCode: '1100',
        glAccountName: 'Sundry Debtors (Market Udhaar)',
        subledgerId: 'sub-kalimati',
        subledgerName: 'Kalimati Falful Bhandar',
        debit: 0,
        credit: 40000,
      },
    ],
  },
  {
    id: 'v-void',
    voucherNo: 'JV-999',
    voucherType: 'journal',
    voucherDate: '2026-03-04',
    narration: 'Voided test voucher must be excluded',
    totalDebit: 99999,
    totalCredit: 99999,
    status: 'void',
    lines: [
      {
        glAccountId: 'gl-bhada',
        glAccountCode: '5020',
        glAccountName: 'Truck Bhada Expense',
        debit: 99999,
        credit: 0,
      },
      {
        glAccountId: 'gl-cash',
        glAccountCode: '1001',
        glAccountName: 'Cash in Hand',
        debit: 0,
        credit: 99999,
      },
    ],
  },
];

test('validateVoucherLines rejects unbalanced and malformed double-entry vouchers', () => {
  const unbalanced = validateVoucherLines([
    { glAccountId: 'gl-cash', glAccountCode: '1001', glAccountName: 'Cash', debit: 5000, credit: 0 },
    { glAccountId: 'gl-sales', glAccountCode: '4001', glAccountName: 'Sales', debit: 0, credit: 4500 },
  ]);
  assert.equal(unbalanced.valid, false);
  assert.equal(unbalanced.difference, 500);

  const bothSides = validateVoucherLines([
    { glAccountId: 'gl-cash', glAccountCode: '1001', glAccountName: 'Cash', debit: 500, credit: 500 },
    { glAccountId: 'gl-sales', glAccountCode: '4001', glAccountName: 'Sales', debit: 0, credit: 500 },
  ]);
  assert.equal(bothSides.valid, false);

  const valid = validateVoucherLines([
    { glAccountId: 'gl-cash', glAccountCode: '1001', glAccountName: 'Cash', debit: 12000, credit: 0 },
    { glAccountId: 'gl-sales', glAccountCode: '4001', glAccountName: 'Sales', debit: 0, credit: 12000 },
  ]);
  assert.equal(valid.valid, true);
  assert.equal(valid.totalDebit, 12000);
  assert.equal(valid.totalCredit, 12000);
});

test('computeTrialBalance balances accurately and ignores void vouchers', () => {
  const tb = computeTrialBalance(sampleGLs, sampleVouchers);
  assert.equal(tb.isBalanced, true);
  assert.equal(tb.totalDebit, tb.totalCredit);
  assert.equal(tb.totalDebit, 750000); // Cash 570k + Debtors 160k + Bhada 20k = 750k

  const gls = computeGlBalances(sampleGLs, sampleVouchers);
  const cash = gls.find((g) => g.account.id === 'gl-cash');
  assert.equal(cash?.closingBalance, 570000);
  assert.equal(cash?.closingSide, 'debit');
});

test('computeProfitAndLoss and computeBalanceSheet reconcile to Rs. 0 difference', () => {
  const pnl = computeProfitAndLoss(sampleGLs, sampleVouchers);
  assert.equal(pnl.totalIncome, 150000);
  assert.equal(pnl.totalExpense, 20000);
  assert.equal(pnl.netProfit, 130000);

  const bs = computeBalanceSheet(sampleGLs, sampleVouchers);
  assert.equal(bs.totalAssets, 730000); // Cash 570k + Debtors 160k
  assert.equal(bs.totalEquityWithProfit, 730000); // Capital 600k + Net Profit 130k
  assert.equal(bs.isBalanced, true);
  assert.equal(bs.difference, 0);
});

test('subledger statement and control account reconciliation match parent GL', () => {
  const subBalances = computeSubledgerBalances(sampleSubs, sampleVouchers);
  assert.equal(subBalances[0].closingBalance, 160000);
  assert.equal(subBalances[0].closingSide, 'debit');

  const recon = computeControlReconciliation(sampleGLs, sampleSubs, sampleVouchers);
  assert.equal(recon.length, 1);
  assert.equal(recon[0].isReconciled, true);
  assert.equal(recon[0].difference, 0);

  const stmt = computeSubledgerStatement(sampleSubs[0], sampleVouchers);
  assert.equal(stmt.length, 3); // Opening 100k -> +100k = 200k -> -40k = 160k
  assert.equal(stmt[2].runningBalance, 160000);
  assert.equal(stmt[2].runningSide, 'debit');
});

test('buildCsv escapes commas and quotes per RFC-4180', () => {
  const csv = buildCsv(['Code', 'Account'], [['1001', 'Cash, "Main" Counter']]);
  assert.equal(csv, 'Code,Account\r\n1001,"Cash, ""Main"" Counter"');
});
