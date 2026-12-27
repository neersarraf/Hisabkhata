import type {
  BackupSnapshot,
  ChequeRecord,
  FiscalYearRecord,
  FixedAsset,
  OrderLineItem,
} from '../types';
import { roundNpr } from './accountingLogic';

export interface EnterpriseTableMeta {
  collection: string;
  group: 'Core & Security' | 'Inventory & Godowns' | 'Sales, Quotes & Khata' | 'Accounting & Banking' | 'Operations & Governance';
  label: string;
  access: 'Admin-only' | 'Verified / Role-scoped' | 'Append-only Audit';
}

export const ERP_DATABASE_TABLES: EnterpriseTableMeta[] = [
  { collection: 'admins', group: 'Core & Security', label: 'Admin Registry', access: 'Admin-only' },
  { collection: 'users', group: 'Core & Security', label: 'User Profiles & Roles', access: 'Verified / Role-scoped' },
  { collection: 'businessSettings', group: 'Core & Security', label: 'Firm Branding, VAT & Units', access: 'Verified / Role-scoped' },
  { collection: 'mandiRates', group: 'Inventory & Godowns', label: 'Product Catalog & Rates', access: 'Verified / Role-scoped' },
  { collection: 'suppliers', group: 'Inventory & Godowns', label: 'Supplier Directory', access: 'Admin-only' },
  { collection: 'shipments', group: 'Inventory & Godowns', label: 'Purchases & Inward Stock', access: 'Admin-only' },
  { collection: 'stockBatches', group: 'Inventory & Godowns', label: 'FIFO Inventory Batches', access: 'Admin-only' },
  { collection: 'spoilageLogs', group: 'Inventory & Godowns', label: 'Damage & Spoilage Log', access: 'Admin-only' },
  { collection: 'warehouses', group: 'Inventory & Godowns', label: 'Godowns & Branch Stores', access: 'Admin-only' },
  { collection: 'stockTransfers', group: 'Inventory & Godowns', label: 'Inter-Godown Transfers', access: 'Admin-only' },
  { collection: 'sellers', group: 'Sales, Quotes & Khata', label: 'Parties & Customers', access: 'Verified / Role-scoped' },
  { collection: 'quotations', group: 'Sales, Quotes & Khata', label: 'Quotations & Purchase Orders', access: 'Admin-only' },
  { collection: 'orders', group: 'Sales, Quotes & Khata', label: 'Sales & VAT Invoices', access: 'Verified / Role-scoped' },
  { collection: 'ledgerEntries', group: 'Sales, Quotes & Khata', label: 'Customer Khata Entries', access: 'Verified / Role-scoped' },
  { collection: 'returnNotes', group: 'Sales, Quotes & Khata', label: 'Credit & Debit Return Notes', access: 'Admin-only' },
  { collection: 'glAccounts', group: 'Accounting & Banking', label: 'Chart of Accounts (GL)', access: 'Admin-only' },
  { collection: 'subledgers', group: 'Accounting & Banking', label: 'Subledgers', access: 'Admin-only' },
  { collection: 'vouchers', group: 'Accounting & Banking', label: 'Double-Entry Vouchers', access: 'Admin-only' },
  { collection: 'cheques', group: 'Accounting & Banking', label: 'Cheque & PDC Register', access: 'Admin-only' },
  { collection: 'fixedAssets', group: 'Accounting & Banking', label: 'Fixed Assets & Depreciation', access: 'Admin-only' },
  { collection: 'expenses', group: 'Operations & Governance', label: 'Daily Expenses & Rojmel', access: 'Admin-only' },
  { collection: 'staffMembers', group: 'Operations & Governance', label: 'Staff Roster', access: 'Admin-only' },
  { collection: 'payrollEntries', group: 'Operations & Governance', label: 'Monthly Payroll & Attendance', access: 'Admin-only' },
  { collection: 'fiscalYears', group: 'Operations & Governance', label: 'Fiscal Years & Period Lock', access: 'Admin-only' },
  { collection: 'auditLogs', group: 'Operations & Governance', label: 'Immutable Audit Trail', access: 'Append-only Audit' },
  { collection: 'backupSnapshots', group: 'Operations & Governance', label: 'Backup Snapshot Registry', access: 'Admin-only' },
];

/**
 * Checks whether a transaction date (YYYY-MM-DD) falls within any locked Fiscal Year.
 */
export function findLockedFiscalYearForDate(
  isoDate: string,
  fiscalYears: FiscalYearRecord[]
): FiscalYearRecord | null {
  if (!isoDate || !Array.isArray(fiscalYears)) return null;
  const clean = isoDate.slice(0, 10);
  for (const fy of fiscalYears) {
    if (fy.status === 'locked' && clean >= fy.startDate && clean <= fy.endDate) {
      return fy;
    }
  }
  return null;
}

export interface AssetDepreciationSummary {
  monthsElapsed: number;
  annualDepreciation: number;
  accumulatedDepreciation: number;
  netBookValue: number;
}

/**
 * Computes straight-line depreciation up to asOfIsoDate (YYYY-MM-DD), clamped to salvage value.
 */
export function computeAssetDepreciation(
  asset: Pick<FixedAsset, 'purchaseDate' | 'purchaseCost' | 'depreciationRatePct' | 'salvageValue'>,
  asOfIsoDate: string
): AssetDepreciationSummary {
  const cost = Math.max(0, Number(asset.purchaseCost) || 0);
  const salvage = Math.min(cost, Math.max(0, Number(asset.salvageValue) || 0));
  const rate = Math.max(0, Math.min(100, Number(asset.depreciationRatePct) || 0));
  const depreciableBase = Math.max(0, cost - salvage);
  const annualDepreciation = roundNpr((depreciableBase * rate) / 100);

  const startDate = new Date(`${asset.purchaseDate}T00:00:00Z`);
  const endDate = new Date(`${asOfIsoDate}T00:00:00Z`);
  let monthsElapsed = 0;
  if (
    Number.isFinite(startDate.getTime()) &&
    Number.isFinite(endDate.getTime()) &&
    endDate.getTime() > startDate.getTime()
  ) {
    monthsElapsed =
      (endDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12 +
      (endDate.getUTCMonth() - startDate.getUTCMonth()) -
      (endDate.getUTCDate() < startDate.getUTCDate() ? 1 : 0);
    monthsElapsed = Math.max(0, monthsElapsed);
  }

  const rawAccumulated = roundNpr((annualDepreciation * monthsElapsed) / 12);
  const accumulatedDepreciation = Math.min(depreciableBase, Math.max(0, rawAccumulated));
  const netBookValue = roundNpr(cost - accumulatedDepreciation);

  return {
    monthsElapsed,
    annualDepreciation,
    accumulatedDepreciation,
    netBookValue,
  };
}

export interface ChequeSummaryMetrics {
  pendingReceivedTotal: number;
  pendingIssuedTotal: number;
  dueTodayOrOverdueCount: number;
  clearedTotal: number;
  bouncedCount: number;
}

export function computeChequeMetrics(
  cheques: ChequeRecord[],
  todayIso: string
): ChequeSummaryMetrics {
  let pendingReceivedTotal = 0;
  let pendingIssuedTotal = 0;
  let dueTodayOrOverdueCount = 0;
  let clearedTotal = 0;
  let bouncedCount = 0;

  for (const chq of cheques) {
    const amt = Number(chq.amount) || 0;
    if (chq.status === 'pending' || chq.status === 'deposited') {
      if (chq.direction === 'received') pendingReceivedTotal += amt;
      else pendingIssuedTotal += amt;
      if (chq.chequeDate <= todayIso) {
        dueTodayOrOverdueCount += 1;
      }
    } else if (chq.status === 'cleared') {
      clearedTotal += amt;
    } else if (chq.status === 'bounced') {
      bouncedCount += 1;
    }
  }

  return {
    pendingReceivedTotal: roundNpr(pendingReceivedTotal),
    pendingIssuedTotal: roundNpr(pendingIssuedTotal),
    dueTodayOrOverdueCount,
    clearedTotal: roundNpr(clearedTotal),
    bouncedCount,
  };
}

export function computeQuotationTotals(
  lineItems: Pick<OrderLineItem, 'qty' | 'unitRate' | 'discount'>[],
  vatEnabled: boolean,
  vatRate = 13
): { subtotal: number; vatAmount: number; totalAmount: number } {
  const subtotal = roundNpr(
    lineItems.reduce((sum, item) => {
      const gross = Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.unitRate) || 0);
      const disc = Math.min(gross, Math.max(0, Number(item.discount) || 0));
      return sum + (gross - disc);
    }, 0)
  );
  const vatAmount = vatEnabled ? roundNpr((subtotal * vatRate) / 100) : 0;
  const totalAmount = roundNpr(subtotal + vatAmount);
  return { subtotal, vatAmount, totalAmount };
}

/**
 * Deterministic lightweight FNV-1a hex checksum for verifying JSON backup integrity.
 */
export function computeBackupChecksum(payloadJson: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < payloadJson.length; i += 1) {
    hash ^= payloadJson.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').toUpperCase();
}

export interface FullBackupEnvelope {
  schemaVersion: 'vyaparkhata-backup-v2';
  exportedAt: string;
  firmName: string;
  totalTables: number;
  totalRecords: number;
  checksum: string;
  data: Record<string, unknown>;
}

export function createFullBackupEnvelope(
  firmName: string,
  data: Record<string, unknown>,
  exportedAt: string
): { envelope: FullBackupEnvelope; metadata: Omit<BackupSnapshot, 'id' | 'createdAt'> } {
  let totalRecords = 0;
  for (const val of Object.values(data)) {
    if (Array.isArray(val)) totalRecords += val.length;
    else if (val && typeof val === 'object') totalRecords += 1;
  }
  const serializedData = JSON.stringify(data);
  const checksum = computeBackupChecksum(serializedData);
  const totalTables = ERP_DATABASE_TABLES.length;

  const envelope: FullBackupEnvelope = {
    schemaVersion: 'vyaparkhata-backup-v2',
    exportedAt,
    firmName,
    totalTables,
    totalRecords,
    checksum,
    data,
  };

  return {
    envelope,
    metadata: {
      backupCode: `BKP-${exportedAt.slice(0, 10).replace(/-/g, '')}-${checksum.slice(0, 4)}`,
      createdByEmail: '',
      totalTables,
      totalRecords,
      checksum,
      notes: `Full ${totalTables}-table backup (${totalRecords} records)`,
    },
  };
}

export function validateBackupEnvelope(raw: unknown): {
  valid: boolean;
  error?: string;
  envelope?: FullBackupEnvelope;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Backup file is not valid JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 'vyaparkhata-backup-v2') {
    return { valid: false, error: 'Unsupported backup schema version.' };
  }
  if (!obj.data || typeof obj.data !== 'object') {
    return { valid: false, error: 'Backup payload is missing data section.' };
  }
  const expectedChecksum = computeBackupChecksum(JSON.stringify(obj.data));
  if (typeof obj.checksum === 'string' && obj.checksum !== expectedChecksum) {
    return {
      valid: false,
      error: `Checksum mismatch (expected ${expectedChecksum}, got ${obj.checksum}). File may be tampered or corrupted.`,
    };
  }
  return { valid: true, envelope: obj as unknown as FullBackupEnvelope };
}
