import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateStockFIFO,
  calculateBatchAgeDays,
  calculateBillingSplit,
  calculateLandedCost,
  computeKhataAging,
  formatNpr,
  getBatchFreshness,
} from './mandiLogic';
import {
  buildWhatsAppBillText,
  buildWhatsAppReminderText,
  buildWhatsAppUrl,
  normalizeNepalPhone,
} from './whatsapp';
import type { BusinessSettings, Order, Seller, StockBatch } from '../types';

test('calculateLandedCost computes Nepal cross-border Bhansar + Bhada + Hamali landed cost', () => {
  const res = calculateLandedCost({
    boras: 200,
    piecesPerBora: 50,
    baseCost: 440000,
    freightBhada: 45000,
    customsBhansar: 35000,
    laborHamali: 10000,
    otherExpenses: 0,
  });

  assert.equal(res.totalLandedCost, 530000);
  assert.equal(res.landedCostPerBora, 2650);
  assert.equal(res.landedCostPerGoti, 53);
  assert.equal(res.totalPieces, 10000);
  assert.equal(res.overheadCost, 90000);
});

test('allocateStockFIFO deducts oldest arrivalDate batches first and computes exact cost', () => {
  const batches: StockBatch[] = [
    {
      id: 'b-new',
      batchCode: 'GAD-204',
      gradeId: 'grade-pani',
      gradeName: 'Pani Nariyal',
      origin: 'Siliguri',
      initialBoras: 100,
      remainingBoras: 100,
      spoiledBoras: 0,
      piecesPerBora: 50,
      landedCostPerBora: 2700,
      arrivalDate: '2026-12-22',
      status: 'active',
    },
    {
      id: 'b-old',
      batchCode: 'GAD-198',
      gradeId: 'grade-pani',
      gradeName: 'Pani Nariyal',
      origin: 'Siliguri',
      initialBoras: 100,
      remainingBoras: 20,
      spoiledBoras: 0,
      piecesPerBora: 50,
      landedCostPerBora: 2500,
      arrivalDate: '2026-12-14',
      status: 'active',
    },
  ];

  const allocation = allocateStockFIFO(batches, 'grade-pani', 35);
  assert.equal(allocation.allocatedBoras, 35);
  assert.equal(allocation.shortfallBoras, 0);
  assert.equal(allocation.deductions.length, 2);
  assert.equal(allocation.deductions[0].batchId, 'b-old');
  assert.equal(allocation.deductions[0].deductedBoras, 20);
  assert.equal(allocation.deductions[0].newStatus, 'depleted');
  assert.equal(allocation.deductions[1].batchId, 'b-new');
  assert.equal(allocation.deductions[1].deductedBoras, 15);
  assert.equal(allocation.deductions[1].newRemaining, 85);
  assert.equal(allocation.estimatedCost, 20 * 2500 + 15 * 2700);
});

test('calculateBillingSplit handles full Nagad, partial cash+udhaar, and full Udhaar', () => {
  assert.deepEqual(calculateBillingSplit(100000, 100000), {
    nagadPaid: 100000,
    udhaarAdded: 0,
    paymentStatus: 'nagad_paid',
    paymentMethod: 'cash',
  });

  assert.deepEqual(calculateBillingSplit(100000, 40000), {
    nagadPaid: 40000,
    udhaarAdded: 60000,
    paymentStatus: 'partial',
    paymentMethod: 'mixed',
  });

  assert.deepEqual(calculateBillingSplit(100000, 0), {
    nagadPaid: 0,
    udhaarAdded: 100000,
    paymentStatus: 'udhaar',
    paymentMethod: 'credit',
  });
});

test('batch aging and Khata aging buckets classify fresh/aging/overdue correctly', () => {
  assert.equal(calculateBatchAgeDays('2026-12-15', '2026-12-23'), 8);
  assert.equal(getBatchFreshness('2026-12-15', '2026-12-23').level, 'critical');
  assert.equal(getBatchFreshness('2026-12-18', '2026-12-23').level, 'aging');
  assert.equal(getBatchFreshness('2026-12-21', '2026-12-23').level, 'fresh');

  const sellers: Seller[] = [
    {
      id: 's1',
      shopName: 'Fresh Shop',
      ownerName: 'Ram',
      whatsappPhone: '9851000001',
      marketArea: 'Kalimati',
      creditLimit: 100000,
      currentUdhaar: 50000,
      totalPurchases: 100000,
      oldestDueDate: '2026-12-20',
      status: 'active',
    },
    {
      id: 's2',
      shopName: 'Overdue Shop',
      ownerName: 'Hari',
      whatsappPhone: '9851000002',
      marketArea: 'Balkhu',
      creditLimit: 100000,
      currentUdhaar: 120000,
      totalPurchases: 300000,
      oldestDueDate: '2026-12-01',
      status: 'active',
    },
  ];

  const aging = computeKhataAging(sellers, '2026-12-23');
  assert.equal(aging.totalUdhaar, 170000);
  assert.equal(aging.bucket0To7, 50000);
  assert.equal(aging.bucket15Plus, 120000);
  assert.equal(aging.overdueSellerCount, 1);
  assert.equal(aging.overLimitSellerCount, 1);
});

test('WhatsApp Nepal phone normalization and bill/reminder formatting work cleanly', () => {
  assert.equal(normalizeNepalPhone('9851044218'), '9779851044218');
  assert.equal(normalizeNepalPhone('+977 985-104-4218'), '9779851044218');
  assert.equal(formatNpr(126000), 'Rs. 1,26,000');

  const settings: BusinessSettings = {
    id: 'primary',
    firmName: 'Himalaya Nariyal Wholesale Depot',
    panVatNo: '609842115',
    godownAddress: 'Kalimati, Kathmandu',
    adminWhatsapp: '+977 9851123456',
  };
  const order: Order = {
    id: 'ord-1',
    invoiceNo: 'NM-2026-502',
    sellerId: 's1',
    sellerName: 'Kalimati Bhandar',
    gradeId: 'grade-pani',
    gradeName: 'Green Tender (Pani Nariyal)',
    boras: 20,
    piecesPerBora: 50,
    ratePerBora: 3150,
    totalAmount: 63000,
    nagadPaid: 30000,
    udhaarAdded: 33000,
    paymentStatus: 'partial',
    paymentMethod: 'mixed',
    orderStatus: 'confirmed',
    deliveryMode: 'godown_pickup',
    orderDate: '2026-12-23',
  };

  const billText = buildWhatsAppBillText(order, undefined, settings);
  assert.match(billText, /NM-2026-502/);
  assert.match(billText, /Rs\. 63,000/);
  assert.match(billText, /1,000 Pcs/);

  const url = buildWhatsAppUrl('9851044218', billText);
  assert.ok(url.startsWith('https://wa.me/9779851044218?text='));

  const reminder = buildWhatsAppReminderText(
    {
      id: 's1',
      shopName: 'Balkhu Center',
      ownerName: 'Dipendra',
      whatsappPhone: '9841299801',
      marketArea: 'Balkhu',
      creditLimit: 180000,
      currentUdhaar: 164500,
      totalPurchases: 500000,
      status: 'active',
    },
    17,
    settings
  );
  assert.match(reminder, /Rs\. 1,64,500/);
  assert.match(reminder, /17 days old/);
});
