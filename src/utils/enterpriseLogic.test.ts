import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAssetDepreciation,
  computeChequeMetrics,
  computeQuotationTotals,
  createFullBackupEnvelope,
  ERP_DATABASE_TABLES,
  findLockedFiscalYearForDate,
  validateBackupEnvelope,
} from './enterpriseLogic';
import type { ChequeRecord, FiscalYearRecord } from '../types';

test('ERP_DATABASE_TABLES registers all 26 normalized production tables', () => {
  assert.equal(ERP_DATABASE_TABLES.length, 26);
  const names = new Set(ERP_DATABASE_TABLES.map((t) => t.collection));
  assert.equal(names.size, 26);
  assert.ok(names.has('auditLogs'));
  assert.ok(names.has('fiscalYears'));
  assert.ok(names.has('backupSnapshots'));
  assert.ok(names.has('quotations'));
  assert.ok(names.has('cheques'));
  assert.ok(names.has('warehouses'));
  assert.ok(names.has('stockTransfers'));
  assert.ok(names.has('fixedAssets'));
});

test('findLockedFiscalYearForDate blocks dates inside locked periods and allows open periods', () => {
  const years: FiscalYearRecord[] = [
    {
      id: 'fy-1',
      label: 'FY 2081/82 BS',
      startDate: '2024-07-16',
      endDate: '2025-07-15',
      status: 'locked',
    },
    {
      id: 'fy-2',
      label: 'FY 2082/83 BS',
      startDate: '2025-07-16',
      endDate: '2026-07-15',
      status: 'open',
    },
  ];
  const locked = findLockedFiscalYearForDate('2025-01-10', years);
  assert.equal(locked?.label, 'FY 2081/82 BS');
  assert.equal(findLockedFiscalYearForDate('2025-09-01', years), null);
});

test('computeAssetDepreciation calculates straight-line depreciation and clamps to salvage value', () => {
  const res = computeAssetDepreciation(
    {
      purchaseDate: '2025-01-01',
      purchaseCost: 120000,
      depreciationRatePct: 20,
      salvageValue: 20000,
    },
    '2026-01-01'
  );
  assert.equal(res.annualDepreciation, 20000);
  assert.equal(res.monthsElapsed, 12);
  assert.equal(res.accumulatedDepreciation, 20000);
  assert.equal(res.netBookValue, 100000);

  // Far future clamps to salvage value
  const old = computeAssetDepreciation(
    {
      purchaseDate: '2015-01-01',
      purchaseCost: 120000,
      depreciationRatePct: 20,
      salvageValue: 20000,
    },
    '2026-01-01'
  );
  assert.equal(old.netBookValue, 20000);
});

test('computeChequeMetrics aggregates pending PDCs, overdue due dates, cleared and bounced', () => {
  const cheques: ChequeRecord[] = [
    {
      id: 'c1',
      chequeNo: 'CHQ-101',
      direction: 'received',
      businessUnitId: 'wholesale',
      partyId: 'p1',
      partyName: 'A',
      bankName: 'Nabil',
      chequeDate: '2026-12-20',
      amount: 50000,
      status: 'pending',
    },
    {
      id: 'c2',
      chequeNo: 'CHQ-102',
      direction: 'issued',
      businessUnitId: 'stationery',
      partyId: 'p2',
      partyName: 'B',
      bankName: 'NIC Asia',
      chequeDate: '2027-01-10',
      amount: 30000,
      status: 'deposited',
    },
    {
      id: 'c3',
      chequeNo: 'CHQ-103',
      direction: 'received',
      businessUnitId: 'wholesale',
      partyId: 'p1',
      partyName: 'A',
      bankName: 'Global IME',
      chequeDate: '2026-12-01',
      amount: 25000,
      status: 'cleared',
    },
    {
      id: 'c4',
      chequeNo: 'CHQ-104',
      direction: 'received',
      businessUnitId: 'wholesale',
      partyId: 'p3',
      partyName: 'C',
      bankName: 'NMB',
      chequeDate: '2026-12-10',
      amount: 15000,
      status: 'bounced',
    },
  ];
  const m = computeChequeMetrics(cheques, '2026-12-26');
  assert.equal(m.pendingReceivedTotal, 50000);
  assert.equal(m.pendingIssuedTotal, 30000);
  assert.equal(m.dueTodayOrOverdueCount, 1);
  assert.equal(m.clearedTotal, 25000);
  assert.equal(m.bouncedCount, 1);
});

test('computeQuotationTotals and backup checksum validation verify integrity accurately', () => {
  const qt = computeQuotationTotals(
    [
      { qty: 10, unitRate: 1000, discount: 500 },
      { qty: 2, unitRate: 2500, discount: 0 },
    ],
    true,
    13
  );
  assert.equal(qt.subtotal, 14500);
  assert.equal(qt.vatAmount, 1885);
  assert.equal(qt.totalAmount, 16385);

  const { envelope } = createFullBackupEnvelope(
    'VyaparKhata Enterprises',
    { orders: [{ id: '1' }], glAccounts: [{ id: 'g1' }, { id: 'g2' }] },
    '2026-12-27T06:00:00.000Z'
  );
  assert.equal(envelope.totalRecords, 3);
  assert.equal(validateBackupEnvelope(envelope).valid, true);

  // Tampering with data fails checksum validation
  const tampered = {
    ...envelope,
    data: { ...envelope.data, orders: [{ id: 'TAMPERED' }] },
  };
  assert.equal(validateBackupEnvelope(tampered).valid, false);
});
