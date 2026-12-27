import type { PaymentMethod, PaymentStatus, Seller, StockBatch } from '../types';

export interface LandedCostInput {
  boras: number;
  piecesPerBora: number;
  baseCost: number;
  freightBhada: number;
  customsBhansar: number;
  laborHamali: number;
  otherExpenses?: number;
}

export interface LandedCostResult {
  totalLandedCost: number;
  landedCostPerBora: number;
  landedCostPerGoti: number;
  totalPieces: number;
  overheadCost: number;
  overheadPct: number;
}

export function calculateLandedCost(input: LandedCostInput): LandedCostResult {
  const boras = Math.max(0, Number(input.boras) || 0);
  const piecesPerBora = Math.max(1, Number(input.piecesPerBora) || 1);
  const baseCost = Math.max(0, Number(input.baseCost) || 0);
  const freightBhada = Math.max(0, Number(input.freightBhada) || 0);
  const customsBhansar = Math.max(0, Number(input.customsBhansar) || 0);
  const laborHamali = Math.max(0, Number(input.laborHamali) || 0);
  const otherExpenses = Math.max(0, Number(input.otherExpenses) || 0);

  const overheadCost = freightBhada + customsBhansar + laborHamali + otherExpenses;
  const totalLandedCost = Math.round(baseCost + overheadCost);
  const totalPieces = Math.round(boras * piecesPerBora);
  const landedCostPerBora = boras > 0 ? Math.round(totalLandedCost / boras) : 0;
  const landedCostPerGoti = totalPieces > 0 ? Number((totalLandedCost / totalPieces).toFixed(2)) : 0;
  const overheadPct = baseCost > 0 ? Number(((overheadCost / baseCost) * 100).toFixed(1)) : 0;

  return {
    totalLandedCost,
    landedCostPerBora,
    landedCostPerGoti,
    totalPieces,
    overheadCost,
    overheadPct,
  };
}

export type FreshnessLevel = 'fresh' | 'aging' | 'critical';

export function calculateBatchAgeDays(arrivalDate: string, referenceDate?: string): number {
  const start = new Date(`${arrivalDate}T00:00:00Z`).getTime();
  const refStr = referenceDate ?? getTodayIso();
  const ref = new Date(`${refStr}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(ref)) return 0;
  return Math.max(0, Math.floor((ref - start) / (1000 * 60 * 60 * 24)));
}

export function getBatchFreshness(arrivalDate: string, referenceDate?: string): {
  ageDays: number;
  level: FreshnessLevel;
  label: string;
} {
  const ageDays = calculateBatchAgeDays(arrivalDate, referenceDate);
  if (ageDays >= 8) {
    return { ageDays, level: 'critical', label: `Urgent ${ageDays}d` };
  }
  if (ageDays >= 5) {
    return { ageDays, level: 'aging', label: `Aging ${ageDays}d` };
  }
  return { ageDays, level: 'fresh', label: `Fresh ${ageDays}d` };
}

export interface FIFOAllocationResult {
  allocatedBoras: number;
  shortfallBoras: number;
  estimatedCost: number;
  deductions: { batchId: string; deductedBoras: number; newRemaining: number; newStatus: 'active' | 'depleted' }[];
}

export function allocateStockFIFO(
  batches: StockBatch[],
  gradeId: string,
  requestedBoras: number
): FIFOAllocationResult {
  const target = Math.max(0, Number(requestedBoras) || 0);
  const eligible = batches
    .filter((b) => b.gradeId === gradeId && b.status === 'active' && b.remainingBoras > 0)
    .sort((a, b) => a.arrivalDate.localeCompare(b.arrivalDate));

  let remainingNeed = target;
  let allocatedBoras = 0;
  let estimatedCost = 0;
  const deductions: FIFOAllocationResult['deductions'] = [];

  for (const batch of eligible) {
    if (remainingNeed <= 0) break;
    const take = Math.min(batch.remainingBoras, remainingNeed);
    const newRemaining = batch.remainingBoras - take;
    deductions.push({
      batchId: batch.id,
      deductedBoras: take,
      newRemaining,
      newStatus: newRemaining <= 0 ? 'depleted' : 'active',
    });
    allocatedBoras += take;
    estimatedCost += take * batch.landedCostPerBora;
    remainingNeed -= take;
  }

  return {
    allocatedBoras,
    shortfallBoras: Math.max(0, target - allocatedBoras),
    estimatedCost: Math.round(estimatedCost),
    deductions,
  };
}

export function calculateBillingSplit(
  totalAmount: number,
  nagadPaidInput: number
): {
  nagadPaid: number;
  udhaarAdded: number;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
} {
  const total = Math.max(0, Math.round(Number(totalAmount) || 0));
  const clampedCash = Math.min(total, Math.max(0, Math.round(Number(nagadPaidInput) || 0)));
  const udhaarAdded = Math.max(0, total - clampedCash);

  if (total === 0) {
    return { nagadPaid: 0, udhaarAdded: 0, paymentStatus: 'nagad_paid', paymentMethod: 'cash' };
  }
  if (clampedCash >= total) {
    return { nagadPaid: total, udhaarAdded: 0, paymentStatus: 'nagad_paid', paymentMethod: 'cash' };
  }
  if (clampedCash === 0) {
    return { nagadPaid: 0, udhaarAdded: total, paymentStatus: 'udhaar', paymentMethod: 'credit' };
  }
  return { nagadPaid: clampedCash, udhaarAdded, paymentStatus: 'partial', paymentMethod: 'mixed' };
}

export interface KhataAgingSummary {
  totalUdhaar: number;
  bucket0To7: number;
  bucket8To15: number;
  bucket15Plus: number;
  overdueSellerCount: number;
  overLimitSellerCount: number;
}

export function getSellerDueDays(seller: Seller, referenceDate?: string): number {
  if (seller.currentUdhaar <= 0) return 0;
  const dueDate = seller.oldestDueDate || seller.lastActivityDate;
  if (!dueDate) return 0;
  return calculateBatchAgeDays(dueDate, referenceDate);
}

export function computeKhataAging(sellers: Seller[], referenceDate?: string): KhataAgingSummary {
  let totalUdhaar = 0;
  let bucket0To7 = 0;
  let bucket8To15 = 0;
  let bucket15Plus = 0;
  let overdueSellerCount = 0;
  let overLimitSellerCount = 0;

  for (const s of sellers) {
    const due = Math.max(0, s.currentUdhaar || 0);
    if (due <= 0) continue;
    totalUdhaar += due;
    if (s.creditLimit > 0 && due > s.creditLimit) {
      overLimitSellerCount += 1;
    }
    const days = getSellerDueDays(s, referenceDate);
    if (days >= 15) {
      bucket15Plus += due;
      overdueSellerCount += 1;
    } else if (days >= 8) {
      bucket8To15 += due;
    } else {
      bucket0To7 += due;
    }
  }

  return {
    totalUdhaar,
    bucket0To7,
    bucket8To15,
    bucket15Plus,
    overdueSellerCount,
    overLimitSellerCount,
  };
}

export function formatNpr(amount: number): string {
  const rounded = Math.round(Number(amount) || 0);
  const sign = rounded < 0 ? '-' : '';
  return `${sign}Rs. ${Math.abs(rounded).toLocaleString('en-IN')}`;
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 80);
  return cleaned || `id-${Date.now()}`;
}

export function generateDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return sanitizeId(`${prefix}-${Date.now()}-${rand}`);
}

export function recomputeAvailableBorasByGrade(batches: StockBatch[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const b of batches) {
    if (b.status === 'active' && b.remainingBoras > 0) {
      totals[b.gradeId] = (totals[b.gradeId] || 0) + b.remainingBoras;
    }
  }
  return totals;
}
