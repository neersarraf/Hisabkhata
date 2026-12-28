import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider } from '../firebase';
import { createEmptyWorkspaceDataset, type SeedDataset } from '../data/seedData';
import type {
  ApprovalStatus,
  AuditLogEntry,
  BackupSnapshot,
  BalanceSide,
  BusinessSettings,
  BusinessUnit,
  ChequeRecord,
  DailyExpense,
  DeliveryMode,
  FiscalYearRecord,
  FixedAsset,
  GLAccount,
  GLGroup,
  LedgerEntry,
  MandiRate,
  Order,
  OrderLineItem,
  OrderStatus,
  PartyType,
  PayrollEntry,
  QuotationRecord,
  ReturnNote,
  Seller,
  Shipment,
  SpoilageLog,
  StaffMember,
  StockBatch,
  StockTransfer,
  Subledger,
  SubledgerType,
  Supplier,
  UserProfile,
  UserRole,
  Voucher,
  VoucherLine,
  VoucherType,
  WarehouseLocation,
} from '../types';
import {
  allocateStockFIFO,
  calculateBillingSplit,
  calculateLandedCost,
  generateDocId,
  getTodayIso,
  recomputeAvailableBorasByGrade,
} from '../utils/mandiLogic';
import { getDefaultNormalBalance, roundNpr, validateVoucherLines } from '../utils/accountingLogic';
import {
  addDaysIso,
  buildCashJamaAutoVoucher,
  buildExpenseAutoVoucher,
  buildPayrollAutoVoucher,
  buildPurchaseAutoVoucher,
  buildReturnAutoVoucher,
  buildSalesAutoVoucher,
  buildSupplierPaymentAutoVoucher,
  calculateMultiItemBill,
  calculatePayrollNetPayable,
  DEFAULT_BUSINESS_UNITS,
  inferBusinessUnitId,
  type AutoVoucherDraft,
  type DraftLineItemInput,
} from '../utils/karobarLogic';
import {
  computeQuotationTotals,
  createFullBackupEnvelope,
  findLockedFiscalYearForDate,
  validateBackupEnvelope,
} from '../utils/enterpriseLogic';
import {
  BOOTSTRAPPED_USERNAME_ADMIN_EMAIL,
  extractDisplayUsername,
  isBootstrappedAdminEmail,
  mapFirebaseAuthError,
  normalizeLoginIdentifier,
  validateRegistrationInput,
} from '../utils/authLogic';
import {
  checkCompanyUserSeatLimit,
  isCompanyAdminRole,
  type UserSeatCheckResult,
} from '../utils/tenantLogic';
import { usePlatformTenant } from './PlatformTenantContext';
import { handleFirestoreError, OperationType } from '../utils/firestoreError';
import type { ClientCompany, LicenseAccessState, LicenseRecord } from '../types';

const DEMO_STORAGE_KEY_PREFIX = 'vyaparkhata_clean_workspace_v5';

function getDemoStorageKey(companyId: string): string {
  return companyId && companyId !== 'default'
    ? `${DEMO_STORAGE_KEY_PREFIX}_${companyId}`
    : DEMO_STORAGE_KEY_PREFIX;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function materializeAutoVoucher(draft: AutoVoucherDraft): Voucher {
  const prefixMap: Record<VoucherType, string> = {
    journal: 'JV',
    receipt: 'RV',
    payment: 'PV',
    contra: 'CV',
    sales: 'SL',
    purchase: 'PUR',
  };
  const id = generateDocId('vch');
  const voucherNo = `${prefixMap[draft.voucherType]}-2026-${Math.floor(220 + Math.random() * 770)}`;
  const cleanLines = draft.lines.map((l) => stripUndefined({ ...l }) as unknown as VoucherLine);
  return {
    id,
    voucherNo,
    voucherType: draft.voucherType,
    voucherDate: draft.voucherDate,
    businessUnitId: draft.businessUnitId,
    sourceType: draft.sourceType,
    sourceId: draft.sourceId,
    narration: draft.narration.slice(0, 280),
    referenceNo: draft.referenceNo.slice(0, 48),
    totalDebit: draft.totalDebit,
    totalCredit: draft.totalCredit,
    lines: cleanLines,
    status: 'posted',
  };
}

export interface NewShipmentPayload {
  businessUnitId?: string;
  supplierId?: string;
  supplierName: string;
  origin: string;
  truckNo: string;
  biltiNo: string;
  driverPhone?: string;
  gradeId: string;
  boras: number;
  piecesPerBora: number;
  baseCost: number;
  freightBhada: number;
  customsBhansar: number;
  laborHamali: number;
  otherExpenses: number;
  vatEnabled?: boolean;
  paidAmount?: number;
  dueDate?: string;
  arrivalDate: string;
}

export interface NewBulkBillPayload {
  businessUnitId?: string;
  sellerId: string;
  // Backward-compatible single item fields (used if lineItems omitted)
  gradeId?: string;
  boras?: number;
  ratePerBora?: number;
  // Multi-item lines (1..15)
  lineItems?: DraftLineItemInput[];
  vatEnabled?: boolean;
  vatRate?: number;
  nagadPaid: number;
  deliveryMode: DeliveryMode;
  note?: string;
}

export interface SellerOrderRequestPayload {
  sellerId: string;
  gradeId: string;
  boras: number;
  deliveryMode: DeliveryMode;
  note?: string;
}

export interface NewSellerPayload {
  shopName: string;
  ownerName: string;
  whatsappPhone: string;
  marketArea: string;
  creditLimit: number;
  openingUdhaar?: number;
  partyType?: PartyType;
  panVatNo?: string;
  paymentTermsDays?: number;
  autoCreateSubledger?: boolean;
}

export interface NewGLAccountPayload {
  code: string;
  name: string;
  group: GLGroup;
  normalBalance?: BalanceSide;
  openingBalance?: number;
  openingSide?: BalanceSide;
  isControlAccount?: boolean;
  description?: string;
}

export interface NewSubledgerPayload {
  code: string;
  name: string;
  glAccountId: string;
  subledgerType: SubledgerType;
  partyId?: string;
  openingBalance?: number;
  openingSide?: BalanceSide;
  phone?: string;
  panVatNo?: string;
  notes?: string;
}

export interface NewVoucherPayload {
  voucherType: VoucherType;
  voucherDate: string;
  businessUnitId?: string;
  narration: string;
  referenceNo?: string;
  lines: VoucherLine[];
}

export interface NewCatalogItemPayload {
  businessUnitId?: string;
  gradeName: string;
  category: string;
  unitLabel: string;
  piecesPerBora: number;
  ratePerBora: number;
  openingStock?: number;
  purchaseCostPerUnit?: number;
  reorderLevel?: number;
  origin?: string;
}

export interface NewDailyExpensePayload {
  expenseDate: string;
  businessUnitId: string;
  category: string;
  glAccountId: string;
  paymentMode: 'cash' | 'bank';
  amount: number;
  paidTo: string;
  referenceNo?: string;
  note?: string;
}

export interface NewReturnNotePayload {
  noteType: 'sales_return' | 'purchase_return';
  noteDate: string;
  businessUnitId: string;
  partyId: string;
  referenceInvoiceNo?: string;
  gradeId: string;
  quantity: number;
  unitRate: number;
  vatEnabled?: boolean;
  reason: string;
}

export interface NewStaffMemberPayload {
  name: string;
  role: string;
  phone: string;
  businessUnitId: string;
  monthlySalary: number;
  joinDate: string;
  address?: string;
  notes?: string;
}

export interface NewPayrollPaymentPayload {
  staffId: string;
  monthKey: string;
  workingDays: number;
  presentDays: number;
  advanceDeducted: number;
  bonusAdded: number;
  paymentMode: 'cash' | 'bank';
  paidDate: string;
  note?: string;
}

export interface NewFiscalYearPayload {
  label: string;
  startDate: string;
  endDate: string;
  notes?: string;
}

export interface NewQuotationPayload {
  docType: 'quotation' | 'purchase_order';
  businessUnitId: string;
  partyId: string;
  issueDate: string;
  validUntil: string;
  lineItems: DraftLineItemInput[];
  vatEnabled: boolean;
  notes?: string;
}

export interface NewChequePayload {
  chequeNo: string;
  direction: 'received' | 'issued';
  businessUnitId: string;
  partyId: string;
  bankName: string;
  chequeDate: string;
  amount: number;
  referenceNo?: string;
  notes?: string;
}

export interface NewWarehousePayload {
  code: string;
  name: string;
  businessUnitId: string;
  address: string;
  managerName: string;
  phone: string;
  capacityUnits: number;
}

export interface NewStockTransferPayload {
  transferDate: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  gradeId: string;
  quantity: number;
  driverInfo?: string;
  notes?: string;
}

export interface NewFixedAssetPayload {
  assetCode: string;
  name: string;
  category: string;
  businessUnitId: string;
  purchaseDate: string;
  purchaseCost: number;
  depreciationRatePct: number;
  salvageValue: number;
  location?: string;
  notes?: string;
}

export interface RegisterUserPayload {
  displayName: string;
  identifier: string;
  password: string;
  confirmPassword: string;
  phone?: string;
  requestedNote?: string;
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'success' | 'info' | 'warning';
}

interface MandiStoreContextValue {
  mode: 'gate' | 'cloud' | 'demo';
  authReady: boolean;
  loadingData: boolean;
  firebaseUser: User | null;
  role: UserRole;
  approvalStatus: ApprovalStatus;
  currentUserProfile: UserProfile | null;
  userProfiles: UserProfile[];
  portalView: 'admin' | 'seller';
  setPortalView: (view: 'admin' | 'seller') => void;
  activeSellerId: string;
  setActiveSellerId: (sellerId: string) => void;
  activeBusinessUnit: string; // 'all' | unitId
  setActiveBusinessUnit: (unitId: string) => void;
  businessUnits: BusinessUnit[];
  signInWithGoogle: () => Promise<void>;
  signInWithPassword: (identifier: string, password: string) => Promise<void>;
  registerNewUser: (payload: RegisterUserPayload) => Promise<{ approvalStatus: ApprovalStatus; username: string }>;
  approveUserAccount: (targetUid: string, assignedRole: UserRole, sellerId?: string) => Promise<void>;
  rejectUserAccount: (targetUid: string) => Promise<void>;
  refreshApprovalStatus: () => Promise<void>;
  createDemoPendingUser: (payload: { displayName: string; username: string; phone?: string; requestedNote?: string }) => Promise<void>;
  startDemoMode: (initialPortal?: 'admin' | 'seller') => void;
  logout: () => Promise<void>;
  resetDemoData: () => void;
  clearAllWorkspaceData: () => Promise<void>;
  seedCloudWithSampleData: () => Promise<void>;
  // Multi-Tenant Company, License & Read-Only Mode state
  activeCompanyId: string;
  activeCompany: ClientCompany | null;
  activeLicense: LicenseRecord | null;
  licenseAccess: LicenseAccessState;
  isReadOnlyMode: boolean;
  seatStatus: UserSeatCheckResult;
  createCompanyStaffUser: (payload: {
    displayName: string;
    identifier: string;
    password: string;
    phone?: string;
    role: 'staff' | 'seller';
  }) => Promise<void>;
  toast: ToastMessage | null;
  showToast: (text: string, tone?: ToastMessage['tone']) => void;
  // Collections (26 Total Enterprise Tables)
  settings: BusinessSettings;
  suppliers: Supplier[];
  shipments: Shipment[];
  stockBatches: StockBatch[];
  spoilageLogs: SpoilageLog[];
  mandiRates: MandiRate[];
  sellers: Seller[];
  orders: Order[];
  ledgerEntries: LedgerEntry[];
  glAccounts: GLAccount[];
  subledgers: Subledger[];
  vouchers: Voucher[];
  expenses: DailyExpense[];
  returnNotes: ReturnNote[];
  staffMembers: StaffMember[];
  payrollEntries: PayrollEntry[];
  auditLogs: AuditLogEntry[];
  fiscalYears: FiscalYearRecord[];
  backupSnapshots: BackupSnapshot[];
  quotations: QuotationRecord[];
  cheques: ChequeRecord[];
  warehouses: WarehouseLocation[];
  stockTransfers: StockTransfer[];
  fixedAssets: FixedAsset[];
  // Actions
  logShipment: (payload: NewShipmentPayload) => Promise<Shipment>;
  recordSupplierPayment: (
    shipmentId: string,
    amount: number,
    paymentMode: 'cash' | 'bank',
    note?: string
  ) => Promise<void>;
  addSupplier: (payload: Omit<Supplier, 'id' | 'createdAt'>) => Promise<void>;
  logSpoilage: (batchId: string, borasLost: number, reason: string) => Promise<void>;
  updateMandiRate: (gradeId: string, ratePerBora: number, isActive?: boolean) => Promise<void>;
  createCatalogItem: (payload: NewCatalogItemPayload) => Promise<MandiRate>;
  createBulkBill: (payload: NewBulkBillPayload) => Promise<Order>;
  approvePortalOrder: (orderId: string, nagadPaid: number) => Promise<Order | null>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  placeSellerOrderRequest: (payload: SellerOrderRequestPayload) => Promise<Order>;
  recordCashJama: (sellerId: string, amount: number, note: string) => Promise<LedgerEntry>;
  addSeller: (payload: NewSellerPayload) => Promise<Seller>;
  toggleSellerStatus: (sellerId: string) => Promise<void>;
  saveBusinessSettings: (next: Omit<BusinessSettings, 'id' | 'updatedAt'>) => Promise<void>;
  // Accounting / ERP Actions
  createGLAccount: (payload: NewGLAccountPayload) => Promise<GLAccount>;
  toggleGLAccountStatus: (glId: string) => Promise<void>;
  createSubledger: (payload: NewSubledgerPayload) => Promise<Subledger>;
  toggleSubledgerStatus: (subId: string) => Promise<void>;
  postVoucher: (payload: NewVoucherPayload) => Promise<Voucher>;
  voidVoucher: (voucherId: string) => Promise<void>;
  // 100% Karobar Actions: Expenses, Returns & Payroll
  addDailyExpense: (payload: NewDailyExpensePayload) => Promise<DailyExpense>;
  createReturnNote: (payload: NewReturnNotePayload) => Promise<ReturnNote>;
  addStaffMember: (payload: NewStaffMemberPayload) => Promise<StaffMember>;
  toggleStaffStatus: (staffId: string) => Promise<void>;
  recordPayrollPayment: (payload: NewPayrollPaymentPayload) => Promise<PayrollEntry>;
  // Enterprise Governance, Quotes, PDC, Multi-Godown & Fixed Assets Actions
  createFiscalYear: (payload: NewFiscalYearPayload) => Promise<FiscalYearRecord>;
  toggleFiscalYearLock: (fyId: string) => Promise<void>;
  exportFullDatabaseBackup: (notes?: string) => Promise<BackupSnapshot>;
  restoreDatabaseBackup: (rawJsonText: string) => Promise<{ restoredRecords: number }>;
  createQuotation: (payload: NewQuotationPayload) => Promise<QuotationRecord>;
  updateQuotationStatus: (quoteId: string, status: QuotationRecord['status']) => Promise<void>;
  convertQuotationToSalesBill: (quoteId: string, nagadPaid: number) => Promise<Order>;
  addCheque: (payload: NewChequePayload) => Promise<ChequeRecord>;
  updateChequeStatus: (chequeId: string, status: ChequeRecord['status']) => Promise<void>;
  addWarehouse: (payload: NewWarehousePayload) => Promise<WarehouseLocation>;
  toggleWarehouseStatus: (warehouseId: string) => Promise<void>;
  createStockTransfer: (payload: NewStockTransferPayload) => Promise<StockTransfer>;
  updateStockTransferStatus: (transferId: string, status: StockTransfer['status']) => Promise<void>;
  addFixedAsset: (payload: NewFixedAssetPayload) => Promise<FixedAsset>;
  toggleFixedAssetStatus: (assetId: string) => Promise<void>;
}

const MandiStoreContext = createContext<MandiStoreContextValue | null>(null);

function loadDemoFromStorage(companyId = 'default'): SeedDataset {
  const fresh = createEmptyWorkspaceDataset();
  try {
    const raw = window.localStorage.getItem(getDemoStorageKey(companyId));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SeedDataset>;
      if (parsed && Array.isArray(parsed.sellers) && Array.isArray(parsed.mandiRates)) {
        return {
          ...fresh,
          ...parsed,
          settings: {
            ...fresh.settings,
            ...(parsed.settings || {}),
            businessUnits:
              Array.isArray(parsed.settings?.businessUnits) && parsed.settings.businessUnits.length > 0
                ? parsed.settings.businessUnits
                : fresh.settings.businessUnits,
          },
          glAccounts: Array.isArray(parsed.glAccounts) && parsed.glAccounts.length > 0 ? parsed.glAccounts : fresh.glAccounts,
          subledgers: Array.isArray(parsed.subledgers) ? parsed.subledgers : [],
          vouchers: Array.isArray(parsed.vouchers) ? parsed.vouchers : [],
          expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
          returnNotes: Array.isArray(parsed.returnNotes) ? parsed.returnNotes : [],
          staffMembers: Array.isArray(parsed.staffMembers) ? parsed.staffMembers : [],
          payrollEntries: Array.isArray(parsed.payrollEntries) ? parsed.payrollEntries : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          fiscalYears:
            Array.isArray(parsed.fiscalYears) && parsed.fiscalYears.length > 0
              ? parsed.fiscalYears
              : fresh.fiscalYears,
          backupSnapshots: Array.isArray(parsed.backupSnapshots) ? parsed.backupSnapshots : [],
          quotations: Array.isArray(parsed.quotations) ? parsed.quotations : [],
          cheques: Array.isArray(parsed.cheques) ? parsed.cheques : [],
          warehouses: Array.isArray(parsed.warehouses) ? parsed.warehouses : [],
          stockTransfers: Array.isArray(parsed.stockTransfers) ? parsed.stockTransfers : [],
          fixedAssets: Array.isArray(parsed.fixedAssets) ? parsed.fixedAssets : [],
        };
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return fresh;
}

export const MandiStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activatedDeviceCompany,
    activeTenantCompanyId,
    setActiveTenantCompanyId,
    activeCompany,
    activeLicense,
    licenseAccess,
    provisionCompanyUser,
    verifyLocalProvisionedLogin,
    localAccounts,
  } = usePlatformTenant();

  const companyIdRef = useRef<string>(activeTenantCompanyId || 'default');
  companyIdRef.current = activeTenantCompanyId || 'default';

  const tCol = useCallback((colName: string) => {
    const cid = companyIdRef.current;
    return cid && cid !== 'default'
      ? collection(db, 'companies', cid, colName)
      : collection(db, colName);
  }, []);

  const tDoc = useCallback((colName: string, docId: string) => {
    const cid = companyIdRef.current;
    return cid && cid !== 'default'
      ? doc(db, 'companies', cid, colName, docId)
      : doc(db, colName, docId);
  }, []);

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [mode, setMode] = useState<'gate' | 'cloud' | 'demo'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1' || params.get('demo') === '1') {
        return 'demo';
      }
    }
    return 'gate';
  });
  const [role, setRole] = useState<UserRole>('admin');
  const [approvalStatus, setApprovalStatus] = useState<ApprovalStatus>('approved');
  const [currentUserProfile, setCurrentUserProfile] = useState<UserProfile | null>(null);
  const [userProfiles, setUserProfiles] = useState<UserProfile[]>([
    {
      uid: 'local-admin',
      username: 'admin',
      displayName: 'Primary Admin',
      email: 'admin@vyaparkhata.local',
      role: 'corporate_admin',
      approvalStatus: 'approved',
      companyId: 'default',
      approvedBy: 'System Bootstrap',
      approvedAt: '2026-01-01T00:00:00.000Z',
    },
  ]);
  const pendingRegistrationRef = useRef<{
    displayName: string;
    username: string;
    phone: string;
    requestedNote: string;
  } | null>(null);
  const [portalView, setPortalView] = useState<'admin' | 'seller'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('portal') === 'seller') return 'seller';
    }
    return 'admin';
  });
  const [activeBusinessUnit, setActiveBusinessUnit] = useState<string>('all');
  const [loadingData, setLoadingData] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const initialDemo = useMemo(() => loadDemoFromStorage(), []);

  const [settings, setSettings] = useState<BusinessSettings>(initialDemo.settings);
  const [suppliers, setSuppliers] = useState<Supplier[]>(initialDemo.suppliers);
  const [shipments, setShipments] = useState<Shipment[]>(initialDemo.shipments);
  const [stockBatches, setStockBatches] = useState<StockBatch[]>(initialDemo.stockBatches);
  const [spoilageLogs, setSpoilageLogs] = useState<SpoilageLog[]>(initialDemo.spoilageLogs);
  const [mandiRates, setMandiRates] = useState<MandiRate[]>(initialDemo.mandiRates);
  const [sellers, setSellers] = useState<Seller[]>(initialDemo.sellers);
  const [orders, setOrders] = useState<Order[]>(initialDemo.orders);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>(initialDemo.ledgerEntries);
  const [glAccounts, setGlAccounts] = useState<GLAccount[]>(initialDemo.glAccounts);
  const [subledgers, setSubledgers] = useState<Subledger[]>(initialDemo.subledgers);
  const [vouchers, setVouchers] = useState<Voucher[]>(initialDemo.vouchers);
  const [expenses, setExpenses] = useState<DailyExpense[]>(initialDemo.expenses);
  const [returnNotes, setReturnNotes] = useState<ReturnNote[]>(initialDemo.returnNotes);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>(initialDemo.staffMembers);
  const [payrollEntries, setPayrollEntries] = useState<PayrollEntry[]>(initialDemo.payrollEntries);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(initialDemo.auditLogs);
  const [fiscalYears, setFiscalYears] = useState<FiscalYearRecord[]>(initialDemo.fiscalYears);
  const [backupSnapshots, setBackupSnapshots] = useState<BackupSnapshot[]>(initialDemo.backupSnapshots);
  const [quotations, setQuotations] = useState<QuotationRecord[]>(initialDemo.quotations);
  const [cheques, setCheques] = useState<ChequeRecord[]>(initialDemo.cheques);
  const [warehouses, setWarehouses] = useState<WarehouseLocation[]>(initialDemo.warehouses);
  const [stockTransfers, setStockTransfers] = useState<StockTransfer[]>(initialDemo.stockTransfers);
  const [fixedAssets, setFixedAssets] = useState<FixedAsset[]>(initialDemo.fixedAssets);
  const [activeSellerId, setActiveSellerId] = useState<string>(initialDemo.sellers[0]?.id || '');

  const businessUnits = useMemo<BusinessUnit[]>(
    () => (settings.businessUnits && settings.businessUnits.length > 0 ? settings.businessUnits : DEFAULT_BUSINESS_UNITS),
    [settings.businessUnits]
  );

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'success') => {
    const id = String(Date.now());
    setToast({ id, text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3800);
  }, []);

  // Persist demo state to localStorage when in demo mode
  useEffect(() => {
    if (mode !== 'demo') return;
    try {
      const snapshot: SeedDataset = {
        settings,
        suppliers,
        shipments,
        stockBatches,
        spoilageLogs,
        mandiRates,
        sellers,
        orders,
        ledgerEntries,
        glAccounts,
        subledgers,
        vouchers,
        expenses,
        returnNotes,
        staffMembers,
        payrollEntries,
        auditLogs,
        fiscalYears,
        backupSnapshots,
        quotations,
        cheques,
        warehouses,
        stockTransfers,
        fixedAssets,
      };
      window.localStorage.setItem(getDemoStorageKey(activeTenantCompanyId), JSON.stringify(snapshot));
    } catch {
      // ignore storage quota
    }
  }, [
    activeTenantCompanyId,
    mode,
    settings,
    suppliers,
    shipments,
    stockBatches,
    spoilageLogs,
    mandiRates,
    sellers,
    orders,
    ledgerEntries,
    glAccounts,
    subledgers,
    vouchers,
    expenses,
    returnNotes,
    staffMembers,
    payrollEntries,
    auditLogs,
    fiscalYears,
    backupSnapshots,
    quotations,
    cheques,
    warehouses,
    stockTransfers,
    fixedAssets,
  ]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        setMode('cloud');
        setLoadingData(true);
        try {
          const isBootstrappedAdmin = isBootstrappedAdminEmail(user.email, user.emailVerified);

          let resolvedRole: UserRole = isBootstrappedAdmin ? 'admin' : 'seller';
          let resolvedApproval: ApprovalStatus = isBootstrappedAdmin ? 'approved' : 'pending';
          let linkedSellerId = '';

          if (!isBootstrappedAdmin) {
            try {
              const adminSnap = await getDoc(doc(db, 'admins', user.uid));
              if (adminSnap.exists()) {
                resolvedRole = 'admin';
                resolvedApproval = 'approved';
              }
            } catch {
              // not an admin
            }
          }

          const userRef = doc(db, 'users', user.uid);
          const userSnap = await getDoc(userRef);
          const pendingMeta = pendingRegistrationRef.current;
          pendingRegistrationRef.current = null;

          if (userSnap.exists()) {
            const uData = userSnap.data() as Partial<UserProfile>;
            if (isBootstrappedAdmin || uData.role === 'master_admin') {
              resolvedRole = 'master_admin';
            } else if (uData.role === 'corporate_admin' || uData.role === 'admin') {
              resolvedRole = uData.role;
            } else if (uData.role === 'staff') {
              resolvedRole = 'staff';
            }
            if (isBootstrappedAdmin) {
              resolvedApproval = 'approved';
            } else if (
              uData.approvalStatus === 'approved' ||
              uData.approvalStatus === 'pending' ||
              uData.approvalStatus === 'rejected'
            ) {
              resolvedApproval = uData.approvalStatus;
            } else {
              resolvedApproval = isCompanyAdminRole(resolvedRole) ? 'approved' : 'pending';
            }
            if (typeof uData.sellerId === 'string') {
              linkedSellerId = uData.sellerId;
            }
            if (typeof uData.companyId === 'string' && uData.companyId.trim()) {
              setActiveTenantCompanyId(uData.companyId.trim());
            }
            setCurrentUserProfile({
              uid: user.uid,
              username: uData.username || extractDisplayUsername(user.email),
              displayName: uData.displayName || user.displayName || extractDisplayUsername(user.email),
              email: uData.email || user.email || '',
              phone: uData.phone || '',
              role: resolvedRole,
              approvalStatus: resolvedApproval,
              companyId: uData.companyId || activatedDeviceCompany?.companyId || 'default',
              companyName: uData.companyName || activatedDeviceCompany?.companyName || '',
              requestedNote: uData.requestedNote || '',
              approvedBy: uData.approvedBy || '',
              approvedAt: uData.approvedAt || '',
              sellerId: linkedSellerId,
            });
          } else {
            const boundCompanyId = activatedDeviceCompany?.companyId || 'default';
            const profilePayload: Omit<UserProfile, 'createdAt' | 'updatedAt'> = {
              uid: user.uid,
              username: (pendingMeta?.username || extractDisplayUsername(user.email)).slice(0, 48),
              displayName: (
                pendingMeta?.displayName ||
                user.displayName ||
                extractDisplayUsername(user.email) ||
                'Vyapar User'
              ).slice(0, 120),
              email: (user.email || 'user@vyaparkhata.local').slice(0, 200),
              phone: (pendingMeta?.phone || '').slice(0, 24),
              role: isBootstrappedAdmin ? 'master_admin' : resolvedRole,
              approvalStatus: resolvedApproval,
              companyId: boundCompanyId,
              companyName: activatedDeviceCompany?.companyName || '',
              requestedNote: (pendingMeta?.requestedNote || '').slice(0, 240),
              approvedBy: isBootstrappedAdmin ? 'System Bootstrap' : '',
              approvedAt: isBootstrappedAdmin ? new Date().toISOString() : '',
              sellerId: linkedSellerId,
            };
            await setDoc(
              userRef,
              stripUndefined({
                ...profilePayload,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
            setCurrentUserProfile(profilePayload);
          }

          setRole(resolvedRole);
          setApprovalStatus(resolvedApproval);
          setPortalView(resolvedRole === 'seller' ? 'seller' : 'admin');
          if (linkedSellerId) {
            setActiveSellerId(linkedSellerId);
          }
        } catch (err) {
          console.error('Auth profile sync warning:', err);
        } finally {
          setLoadingData(false);
        }
      } else {
        setCurrentUserProfile(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [activatedDeviceCompany?.companyId, activatedDeviceCompany?.companyName, setActiveTenantCompanyId]);

  // Watch own user profile in Cloud mode so Admin approval unlocks access immediately
  useEffect(() => {
    if (!authReady || mode !== 'cloud' || !firebaseUser) return;
    const isBootstrappedAdmin = isBootstrappedAdminEmail(
      firebaseUser.email,
      firebaseUser.emailVerified
    );
    const unsub = onSnapshot(
      doc(db, 'users', firebaseUser.uid),
      (snap) => {
        if (!snap.exists()) return;
        const uData = snap.data() as Partial<UserProfile>;
        const nextRole: UserRole = isBootstrappedAdmin
          ? 'master_admin'
          : uData.role === 'master_admin' ||
              uData.role === 'corporate_admin' ||
              uData.role === 'admin' ||
              uData.role === 'staff'
            ? uData.role
            : 'seller';
        const nextApproval: ApprovalStatus = isBootstrappedAdmin
          ? 'approved'
          : uData.approvalStatus === 'approved' || uData.approvalStatus === 'rejected'
            ? uData.approvalStatus
            : 'pending';
        setRole(nextRole);
        setApprovalStatus(nextApproval);
        setPortalView(nextRole === 'seller' ? 'seller' : 'admin');
        if (typeof uData.companyId === 'string' && uData.companyId.trim()) {
          setActiveTenantCompanyId(uData.companyId.trim());
        }
        if (typeof uData.sellerId === 'string' && uData.sellerId) {
          setActiveSellerId(uData.sellerId);
        }
        setCurrentUserProfile({
          uid: firebaseUser.uid,
          username: uData.username || extractDisplayUsername(firebaseUser.email),
          displayName: uData.displayName || firebaseUser.displayName || extractDisplayUsername(firebaseUser.email),
          email: uData.email || firebaseUser.email || '',
          phone: uData.phone || '',
          role: nextRole,
          approvalStatus: nextApproval,
          companyId: uData.companyId || activatedDeviceCompany?.companyId || 'default',
          companyName: uData.companyName || activatedDeviceCompany?.companyName || '',
          requestedNote: uData.requestedNote || '',
          approvedBy: uData.approvedBy || '',
          approvedAt: uData.approvedAt || '',
          sellerId: uData.sellerId || '',
        });
      },
      () => {
        // handled by auth bootstrap
      }
    );
    return unsub;
  }, [activatedDeviceCompany?.companyId, activatedDeviceCompany?.companyName, authReady, firebaseUser, mode, setActiveTenantCompanyId]);

  // Attach live Firestore listeners ONLY when authenticated, approved, and role is resolved in cloud mode
  useEffect(() => {
    if (!authReady || loadingData || mode !== 'cloud' || !firebaseUser || approvalStatus !== 'approved') return;

    const unsubscribers: (() => void)[] = [];
    const uid = firebaseUser.uid;
    const isAdminUser = role !== 'seller';

    const mandiRatesQuery = isAdminUser
      ? query(tCol('mandiRates'), limit(100))
      : query(tCol('mandiRates'), where('isActive', '==', true), limit(100));

    unsubscribers.push(
      onSnapshot(
        mandiRatesQuery,
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MandiRate, 'id'>) }));
          setMandiRates(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'mandiRates')
      )
    );

    unsubscribers.push(
      onSnapshot(
        tDoc('businessSettings', 'primary'),
        (snap) => {
          if (snap.exists()) {
            setSettings({ id: snap.id, ...(snap.data() as Omit<BusinessSettings, 'id'>) });
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, 'businessSettings/primary')
      )
    );

    if (isAdminUser) {
      unsubscribers.push(
        onSnapshot(
          query(tCol('suppliers'), limit(100)),
          (snap) => setSuppliers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Supplier, 'id'>) }))),
          (err) => handleFirestoreError(err, OperationType.LIST, 'suppliers')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('shipments'), limit(120)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Shipment, 'id'>) }))
              .sort((a, b) => b.arrivalDate.localeCompare(a.arrivalDate));
            setShipments(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'shipments')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('stockBatches'), limit(120)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<StockBatch, 'id'>) }))
              .sort((a, b) => a.arrivalDate.localeCompare(b.arrivalDate));
            setStockBatches(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'stockBatches')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('spoilageLogs'), limit(80)),
          (snap) => setSpoilageLogs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SpoilageLog, 'id'>) }))),
          (err) => handleFirestoreError(err, OperationType.LIST, 'spoilageLogs')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('sellers'), limit(120)),
          (snap) => {
            const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Seller, 'id'>) }));
            setSellers(rows);
            if (rows.length > 0) {
              setActiveSellerId((curr) => (rows.some((r) => r.id === curr) ? curr : rows[0].id));
            }
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'sellers')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('orders'), limit(150)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }))
              .sort((a, b) => b.orderDate.localeCompare(a.orderDate));
            setOrders(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'orders')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('ledgerEntries'), limit(150)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerEntry, 'id'>) }))
              .sort((a, b) => b.entryDate.localeCompare(a.entryDate));
            setLedgerEntries(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'ledgerEntries')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('glAccounts'), limit(120)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<GLAccount, 'id'>) }))
              .sort((a, b) => a.code.localeCompare(b.code));
            setGlAccounts(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'glAccounts')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('subledgers'), limit(150)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Subledger, 'id'>) }))
              .sort((a, b) => a.code.localeCompare(b.code));
            setSubledgers(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'subledgers')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('vouchers'), limit(200)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Voucher, 'id'>) }))
              .sort((a, b) => {
                const cmp = b.voucherDate.localeCompare(a.voucherDate);
                return cmp !== 0 ? cmp : b.voucherNo.localeCompare(a.voucherNo);
              });
            setVouchers(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'vouchers')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('expenses'), limit(150)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<DailyExpense, 'id'>) }))
              .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate));
            setExpenses(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'expenses')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('returnNotes'), limit(120)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<ReturnNote, 'id'>) }))
              .sort((a, b) => b.noteDate.localeCompare(a.noteDate));
            setReturnNotes(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'returnNotes')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('staffMembers'), limit(100)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<StaffMember, 'id'>) }))
              .sort((a, b) => a.name.localeCompare(b.name));
            setStaffMembers(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'staffMembers')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('payrollEntries'), limit(150)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<PayrollEntry, 'id'>) }))
              .sort((a, b) => b.paidDate.localeCompare(a.paidDate));
            setPayrollEntries(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'payrollEntries')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('auditLogs'), limit(150)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, 'id'>) }))
              .sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''));
            setAuditLogs(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogs')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('fiscalYears'), limit(40)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<FiscalYearRecord, 'id'>) }))
              .sort((a, b) => b.startDate.localeCompare(a.startDate));
            setFiscalYears(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'fiscalYears')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('backupSnapshots'), limit(50)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<BackupSnapshot, 'id'>) }))
              .sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''));
            setBackupSnapshots(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'backupSnapshots')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('quotations'), limit(120)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<QuotationRecord, 'id'>) }))
              .sort((a, b) => b.issueDate.localeCompare(a.issueDate));
            setQuotations(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'quotations')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('cheques'), limit(150)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<ChequeRecord, 'id'>) }))
              .sort((a, b) => a.chequeDate.localeCompare(b.chequeDate));
            setCheques(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'cheques')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('warehouses'), limit(60)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<WarehouseLocation, 'id'>) }))
              .sort((a, b) => a.code.localeCompare(b.code));
            setWarehouses(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'warehouses')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('stockTransfers'), limit(120)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<StockTransfer, 'id'>) }))
              .sort((a, b) => b.transferDate.localeCompare(a.transferDate));
            setStockTransfers(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'stockTransfers')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('fixedAssets'), limit(100)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<FixedAsset, 'id'>) }))
              .sort((a, b) => a.assetCode.localeCompare(b.assetCode));
            setFixedAssets(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'fixedAssets')
        )
      );
      unsubscribers.push(
        onSnapshot(
          activeTenantCompanyId && activeTenantCompanyId !== 'default'
            ? query(collection(db, 'users'), where('companyId', '==', activeTenantCompanyId), limit(150))
            : query(collection(db, 'users'), limit(150)),
          (snap) => {
            const rows = snap.docs.map((d) => {
              const data = d.data() as Partial<UserProfile>;
              const normalizedRole: UserRole =
                data.role === 'master_admin' ||
                data.role === 'corporate_admin' ||
                data.role === 'admin' ||
                data.role === 'staff'
                  ? data.role
                  : 'seller';
              return {
                uid: data.uid || d.id,
                username: data.username || extractDisplayUsername(data.email),
                displayName: data.displayName || 'User',
                email: data.email || '',
                phone: data.phone || '',
                role: normalizedRole,
                companyId: data.companyId || 'default',
                companyName: data.companyName || '',
                approvalStatus:
                  data.approvalStatus === 'approved' || data.approvalStatus === 'rejected'
                    ? data.approvalStatus
                    : isCompanyAdminRole(normalizedRole)
                      ? 'approved'
                      : 'pending',
                requestedNote: data.requestedNote || '',
                approvedBy: data.approvedBy || '',
                approvedAt: data.approvedAt || '',
                sellerId: data.sellerId || '',
                createdAt: data.createdAt,
                updatedAt: data.updatedAt,
              } as UserProfile;
            });
            setUserProfiles(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'users')
        )
      );
    } else {
      unsubscribers.push(
        onSnapshot(
          query(tCol('sellers'), where('linkedUid', '==', uid), limit(10)),
          (snap) => {
            const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Seller, 'id'>) }));
            setSellers(rows);
            if (rows[0]) setActiveSellerId(rows[0].id);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'sellers')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('orders'), where('sellerUid', '==', uid), limit(50)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }))
              .sort((a, b) => b.orderDate.localeCompare(a.orderDate));
            setOrders(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'orders')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(tCol('ledgerEntries'), where('sellerUid', '==', uid), limit(50)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerEntry, 'id'>) }))
              .sort((a, b) => b.entryDate.localeCompare(a.entryDate));
            setLedgerEntries(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'ledgerEntries')
        )
      );
    }

    return () => {
      unsubscribers.forEach((fn) => fn());
    };
  }, [activeTenantCompanyId, authReady, loadingData, mode, firebaseUser, role, approvalStatus, tCol, tDoc]);

  const signInWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Signed in to VyaparKhata Cloud');
    } catch (err) {
      console.error('Google Sign-In failed:', err);
      showToast(mapFirebaseAuthError(err), 'warning');
    }
  }, [showToast]);

  const signInWithPassword = useCallback(
    async (identifier: string, password: string) => {
      const normalized = normalizeLoginIdentifier(identifier);
      if (!normalized.ok) {
        throw new Error(normalized.error || 'Invalid username or email.');
      }
      if (!password) {
        throw new Error('Please enter your password.');
      }

      // 1. Check locally provisioned Corporate Admin / Staff accounts (created via Master Admin Local Console)
      const localMatch = await verifyLocalProvisionedLogin(
        identifier,
        password,
        activatedDeviceCompany?.companyId
      );
      if (localMatch) {
        setActiveTenantCompanyId(localMatch.companyId);
        const tenantData = loadDemoFromStorage(localMatch.companyId);
        setSettings(tenantData.settings);
        setSuppliers(tenantData.suppliers);
        setShipments(tenantData.shipments);
        setStockBatches(tenantData.stockBatches);
        setSpoilageLogs(tenantData.spoilageLogs);
        setMandiRates(tenantData.mandiRates);
        setSellers(tenantData.sellers);
        setOrders(tenantData.orders);
        setLedgerEntries(tenantData.ledgerEntries);
        setGlAccounts(tenantData.glAccounts);
        setSubledgers(tenantData.subledgers);
        setVouchers(tenantData.vouchers);
        setExpenses(tenantData.expenses);
        setReturnNotes(tenantData.returnNotes);
        setStaffMembers(tenantData.staffMembers);
        setPayrollEntries(tenantData.payrollEntries);
        setAuditLogs(tenantData.auditLogs);
        setFiscalYears(tenantData.fiscalYears);
        setBackupSnapshots(tenantData.backupSnapshots);
        setQuotations(tenantData.quotations);
        setCheques(tenantData.cheques);
        setWarehouses(tenantData.warehouses);
        setStockTransfers(tenantData.stockTransfers);
        setFixedAssets(tenantData.fixedAssets);
        setRole(localMatch.role);
        setApprovalStatus('approved');
        setCurrentUserProfile({
          uid: localMatch.uid,
          username: localMatch.username,
          displayName: localMatch.displayName,
          email: localMatch.email,
          phone: localMatch.phone || '',
          role: localMatch.role,
          approvalStatus: 'approved',
          companyId: localMatch.companyId,
          companyName: localMatch.companyName,
        });
        setPortalView(localMatch.role === 'seller' ? 'seller' : 'admin');
        setMode('demo');
        showToast(`Signed in to ${localMatch.companyName} as ${localMatch.displayName}`);
        return;
      }

      // 2. Authenticate against Firebase Cloud Auth
      try {
        await signInWithEmailAndPassword(auth, normalized.email, password);
        showToast(`Signed in as ${normalized.username}`);
      } catch (err) {
        throw new Error(mapFirebaseAuthError(err));
      }
    },
    [activatedDeviceCompany?.companyId, setActiveTenantCompanyId, showToast, verifyLocalProvisionedLogin]
  );

  const registerNewUser = useCallback(
    async (payload: RegisterUserPayload): Promise<{ approvalStatus: ApprovalStatus; username: string }> => {
      const check = validateRegistrationInput(payload);
      if (!check.valid || !check.email || !check.username) {
        throw new Error(check.error || 'Please check your registration details.');
      }

      pendingRegistrationRef.current = {
        displayName: payload.displayName.trim().slice(0, 120),
        username: check.username,
        phone: (payload.phone || '').trim().slice(0, 24),
        requestedNote: (payload.requestedNote || '').trim().slice(0, 240),
      };

      try {
        const cred = await createUserWithEmailAndPassword(auth, check.email, payload.password);
        try {
          await updateProfile(cred.user, { displayName: payload.displayName.trim().slice(0, 120) });
        } catch {
          // non-blocking profile displayName sync
        }
        const isBootstrap = isBootstrappedAdminEmail(check.email, cred.user.emailVerified);
        const status: ApprovalStatus = isBootstrap ? 'approved' : 'pending';
        showToast(
          isBootstrap
            ? `Admin account "${check.username}" created & activated!`
            : `Account "${check.username}" created — waiting for Admin approval.`,
          isBootstrap ? 'success' : 'info'
        );
        return { approvalStatus: status, username: check.username };
      } catch (err) {
        pendingRegistrationRef.current = null;
        throw new Error(mapFirebaseAuthError(err));
      }
    },
    [showToast]
  );

  const refreshApprovalStatus = useCallback(async () => {
    if (mode !== 'cloud' || !firebaseUser) return;
    try {
      const snap = await getDoc(doc(db, 'users', firebaseUser.uid));
      if (!snap.exists()) return;
      const uData = snap.data() as Partial<UserProfile>;
      const isBootstrap = isBootstrappedAdminEmail(firebaseUser.email, firebaseUser.emailVerified);
      const nextStatus: ApprovalStatus = isBootstrap
        ? 'approved'
        : uData.approvalStatus === 'approved' || uData.approvalStatus === 'rejected'
          ? uData.approvalStatus
          : 'pending';
      setApprovalStatus(nextStatus);
      if (nextStatus === 'approved') {
        showToast('Your account is approved! Loading workspace...');
      } else if (nextStatus === 'rejected') {
        showToast('Access request was declined by Admin.', 'warning');
      } else {
        showToast('Still pending Admin approval.', 'info');
      }
    } catch {
      showToast('Could not check status right now.', 'warning');
    }
  }, [firebaseUser, mode, showToast]);

  const startDemoMode = useCallback((initialPortal: 'admin' | 'seller' = 'admin') => {
    const data = loadDemoFromStorage();
    setSettings(data.settings);
    setSuppliers(data.suppliers);
    setShipments(data.shipments);
    setStockBatches(data.stockBatches);
    setSpoilageLogs(data.spoilageLogs);
    setMandiRates(data.mandiRates);
    setSellers(data.sellers);
    setOrders(data.orders);
    setLedgerEntries(data.ledgerEntries);
    setGlAccounts(data.glAccounts);
    setSubledgers(data.subledgers);
    setVouchers(data.vouchers);
    setExpenses(data.expenses);
    setReturnNotes(data.returnNotes);
    setStaffMembers(data.staffMembers);
    setPayrollEntries(data.payrollEntries);
    setAuditLogs(data.auditLogs);
    setFiscalYears(data.fiscalYears);
    setBackupSnapshots(data.backupSnapshots);
    setQuotations(data.quotations);
    setCheques(data.cheques);
    setWarehouses(data.warehouses);
    setStockTransfers(data.stockTransfers);
    setFixedAssets(data.fixedAssets);
    setActiveSellerId(data.sellers[0]?.id || 'sel-kalimati-1');
    setRole('admin');
    setPortalView(initialPortal);
    setMode('demo');
  }, []);

  const logout = useCallback(async () => {
    if (mode === 'cloud') {
      await signOut(auth);
    }
    setMode('gate');
  }, [mode]);

  const resetDemoData = useCallback(() => {
    const fresh = createEmptyWorkspaceDataset();
    setSettings(fresh.settings);
    setSuppliers(fresh.suppliers);
    setShipments(fresh.shipments);
    setStockBatches(fresh.stockBatches);
    setSpoilageLogs(fresh.spoilageLogs);
    setMandiRates(fresh.mandiRates);
    setSellers(fresh.sellers);
    setOrders(fresh.orders);
    setLedgerEntries(fresh.ledgerEntries);
    setGlAccounts(fresh.glAccounts);
    setSubledgers(fresh.subledgers);
    setVouchers(fresh.vouchers);
    setExpenses(fresh.expenses);
    setReturnNotes(fresh.returnNotes);
    setStaffMembers(fresh.staffMembers);
    setPayrollEntries(fresh.payrollEntries);
    setAuditLogs(fresh.auditLogs);
    setFiscalYears(fresh.fiscalYears);
    setBackupSnapshots(fresh.backupSnapshots);
    setQuotations(fresh.quotations);
    setCheques(fresh.cheques);
    setWarehouses(fresh.warehouses);
    setStockTransfers(fresh.stockTransfers);
    setFixedAssets(fresh.fixedAssets);
    setActiveSellerId('');
    setActiveBusinessUnit('all');
    try {
      window.localStorage.removeItem(getDemoStorageKey(activeTenantCompanyId));
    } catch {
      // ignore
    }
    showToast('All entries cleared — workspace reset to zero.');
  }, [activeTenantCompanyId, showToast]);

  const clearAllWorkspaceData = useCallback(async () => {
    if (mode !== 'cloud') {
      resetDemoData();
      return;
    }
    if (role !== 'admin') {
      showToast('Only Admin can clear cloud database records.', 'warning');
      return;
    }

    const clean = createEmptyWorkspaceDataset();
    const collectionsToWipe = [
      'suppliers',
      'shipments',
      'stockBatches',
      'spoilageLogs',
      'mandiRates',
      'sellers',
      'orders',
      'ledgerEntries',
      'subledgers',
      'vouchers',
      'expenses',
      'returnNotes',
      'staffMembers',
      'payrollEntries',
      'quotations',
      'cheques',
      'warehouses',
      'stockTransfers',
      'fixedAssets',
      'glAccounts',
    ];

    try {
      const refsToDelete: ReturnType<typeof doc>[] = [];
      for (const colName of collectionsToWipe) {
        const snap = await getDocs(tCol(colName));
        snap.docs.forEach((d) => {
          refsToDelete.push(d.ref);
        });
      }

      for (let i = 0; i < refsToDelete.length; i += 400) {
        const chunk = refsToDelete.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach((ref) => batch.delete(ref));
        await batch.commit();
      }

      const glBatch = writeBatch(db);
      const nowTs = serverTimestamp();
      for (const gl of clean.glAccounts) {
        const { id, ...rest } = gl;
        glBatch.set(tDoc('glAccounts', id), stripUndefined({ ...rest, createdAt: nowTs, updatedAt: nowTs }));
      }
      const auditId = generateDocId('aud');
      glBatch.set(
        tDoc('auditLogs', auditId),
        stripUndefined({
          actorEmail: (firebaseUser?.email || BOOTSTRAPPED_USERNAME_ADMIN_EMAIL).slice(0, 200),
          module: 'Workspace',
          action: 'clear',
          referenceNo: 'RESET-0',
          summary: 'Cleared operational collections and reset Chart of Accounts to Rs. 0',
          createdAtIso: new Date().toISOString(),
          createdAt: nowTs,
        })
      );
      await glBatch.commit();

      setActiveSellerId('');
      setActiveBusinessUnit('all');
      showToast('All demo & old entries deleted from Cloud DB. Ready for fresh entries!');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'workspace-clear');
    }
  }, [firebaseUser?.email, mode, resetDemoData, role, showToast]);

  const seedCloudWithSampleData = useCallback(async () => {
    if (mode !== 'cloud' || role !== 'admin') return;
    const clean = createEmptyWorkspaceDataset();
    try {
      const batch = writeBatch(db);
      const nowTs = serverTimestamp();

      batch.set(
        tDoc('businessSettings', 'primary'),
        stripUndefined({
          firmName: clean.settings.firmName,
          panVatNo: clean.settings.panVatNo,
          godownAddress: clean.settings.godownAddress,
          adminWhatsapp: clean.settings.adminWhatsapp,
          customDomain: clean.settings.customDomain,
          githubRepo: clean.settings.githubRepo,
          invoiceFooter: clean.settings.invoiceFooter,
          defaultVatRate: clean.settings.defaultVatRate,
          fiscalYearLabel: clean.settings.fiscalYearLabel,
          businessUnits: clean.settings.businessUnits,
          updatedAt: nowTs,
        })
      );

      for (const gl of clean.glAccounts) {
        const { id, ...rest } = gl;
        batch.set(tDoc('glAccounts', id), stripUndefined({ ...rest, createdAt: nowTs, updatedAt: nowTs }));
      }

      await batch.commit();
      showToast('Clean Cloud Chart of Accounts initialized (Rs. 0 opening balances).');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'workspace-init');
    }
  }, [mode, role, showToast]);

  // --- DOMAIN MUTATIONS ---

  const addSupplier = useCallback(
    async (payload: Omit<Supplier, 'id' | 'createdAt'>) => {
      const id = generateDocId('sup');
      const nextSup: Supplier = { id, ...payload };
      if (mode === 'demo') {
        setSuppliers((prev) => [nextSup, ...prev]);
        showToast(`Supplier "${payload.name}" added.`);
        return;
      }
      try {
        await setDoc(tDoc('suppliers', id), stripUndefined({ ...payload, createdAt: serverTimestamp() }));
        showToast(`Supplier "${payload.name}" saved to cloud.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `suppliers/${id}`);
      }
    },
    [mode, showToast]
  );

  const logShipment = useCallback(
    async (payload: NewShipmentPayload): Promise<Shipment> => {
      const rateObj = mandiRates.find((r) => r.gradeId === payload.gradeId);
      const gradeName = rateObj?.gradeName || payload.gradeId;
      const unitId = inferBusinessUnitId(
        payload.businessUnitId || rateObj?.businessUnitId,
        `${gradeName} ${rateObj?.nepalLabel || ''}`
      );
      const landed = calculateLandedCost(payload);
      const vatEnabled = Boolean(payload.vatEnabled);
      const vatRate = settings.defaultVatRate ?? 13;
      const vatAmount = vatEnabled ? roundNpr((landed.totalLandedCost * vatRate) / 100) : 0;
      const totalWithVat = roundNpr(landed.totalLandedCost + vatAmount);
      const paidAmount = roundNpr(Math.min(totalWithVat, Math.max(0, Number(payload.paidAmount ?? totalWithVat) || 0)));
      const dueAmount = roundNpr(Math.max(0, totalWithVat - paidAmount));
      const paymentStatus: 'paid' | 'partial' | 'credit' =
        dueAmount <= 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'credit';

      const prefix = unitId === 'stationery' ? 'STN' : 'GAD';
      const batchCode = `${prefix}-${Math.floor(205 + Math.random() * 790)}`;
      const shipmentId = generateDocId('shp');
      const batchId = generateDocId('bat');
      const arrivalDate = payload.arrivalDate || getTodayIso();
      const dueDate = payload.dueDate || addDaysIso(arrivalDate, 15);

      const newShipment: Shipment = {
        id: shipmentId,
        batchCode,
        businessUnitId: unitId,
        supplierId: payload.supplierId || '',
        supplierName: payload.supplierName.trim(),
        origin: payload.origin.trim(),
        truckNo: payload.truckNo.trim().toUpperCase(),
        biltiNo: payload.biltiNo.trim().toUpperCase(),
        driverPhone: payload.driverPhone?.trim() || '',
        gradeId: payload.gradeId,
        gradeName,
        boras: payload.boras,
        piecesPerBora: payload.piecesPerBora,
        baseCost: payload.baseCost,
        freightBhada: payload.freightBhada,
        customsBhansar: payload.customsBhansar,
        laborHamali: payload.laborHamali,
        otherExpenses: payload.otherExpenses,
        vatEnabled,
        vatAmount,
        totalLandedCost: landed.totalLandedCost,
        landedCostPerBora: landed.landedCostPerBora,
        paymentStatus,
        paidAmount,
        dueAmount,
        dueDate,
        arrivalDate,
        status: 'received',
      };

      const supplierParty = sellers.find(
        (s) => s.id === payload.supplierId || s.shopName.toLowerCase() === newShipment.supplierName.toLowerCase()
      );
      const voucherDraft = buildPurchaseAutoVoucher({
        shipment: newShipment,
        supplierParty,
        glAccounts,
        subledgers,
        businessUnits,
      });
      const autoVoucher = voucherDraft ? materializeAutoVoucher(voucherDraft) : null;
      if (autoVoucher) {
        newShipment.autoVoucherId = autoVoucher.id;
      }

      const newBatch: StockBatch = {
        id: batchId,
        batchCode,
        businessUnitId: unitId,
        shipmentId,
        gradeId: payload.gradeId,
        gradeName,
        origin: payload.origin.trim(),
        initialBoras: payload.boras,
        remainingBoras: payload.boras,
        spoiledBoras: 0,
        piecesPerBora: payload.piecesPerBora,
        landedCostPerBora: landed.landedCostPerBora,
        arrivalDate: newShipment.arrivalDate,
        status: 'active',
      };

      if (mode === 'demo') {
        const nextBatches = [...stockBatches, newBatch];
        const totals = recomputeAvailableBorasByGrade(nextBatches);
        setShipments((prev) => [newShipment, ...prev]);
        setStockBatches(nextBatches);
        setMandiRates((prev) =>
          prev.map((r) => (r.gradeId === payload.gradeId ? { ...r, availableBoras: totals[r.gradeId] || 0 } : r))
        );
        if (autoVoucher) {
          setVouchers((prev) => [autoVoucher, ...prev]);
        }
        showToast(
          autoVoucher
            ? `Purchase ${batchCode} logged & Voucher ${autoVoucher.voucherNo} auto-posted.`
            : `Purchase ${batchCode} received (${payload.boras} units added to stock).`
        );
        return newShipment;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        const { id: _sId, ...shipmentData } = newShipment;
        const { id: _bId, ...batchData } = newBatch;
        batch.set(tDoc('shipments', shipmentId), stripUndefined({ ...shipmentData, createdAt: nowTs }));
        batch.set(
          tDoc('stockBatches', batchId),
          stripUndefined({ ...batchData, createdAt: nowTs, updatedAt: nowTs })
        );
        if (rateObj) {
          const nextAvail = (rateObj.availableBoras || 0) + payload.boras;
          batch.update(tDoc('mandiRates', rateObj.gradeId), {
            availableBoras: nextAvail,
            updatedAt: nowTs,
          });
        }
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(tDoc('vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
        }
        await batch.commit();
        showToast(`Purchase ${batchCode} logged & GL Voucher auto-posted.`);
        return newShipment;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `shipments/${shipmentId}`);
      }
    },
    [businessUnits, glAccounts, mandiRates, mode, sellers, settings.defaultVatRate, showToast, stockBatches, subledgers]
  );

  const recordSupplierPayment = useCallback(
    async (shipmentId: string, amount: number, paymentMode: 'cash' | 'bank', note?: string) => {
      const target = shipments.find((s) => s.id === shipmentId);
      if (!target) throw new Error('Purchase record not found.');
      const totalBill = roundNpr(target.totalLandedCost + (target.vatEnabled ? target.vatAmount || 0 : 0));
      const currPaid = roundNpr(target.paidAmount ?? totalBill);
      const currDue = roundNpr(target.dueAmount ?? Math.max(0, totalBill - currPaid));
      const cleanAmt = roundNpr(Math.min(currDue, Math.max(1, Number(amount) || 0)));
      if (cleanAmt <= 0) throw new Error('No balance due on this purchase.');

      const nextPaid = roundNpr(currPaid + cleanAmt);
      const nextDue = roundNpr(Math.max(0, totalBill - nextPaid));
      const nextStatus: 'paid' | 'partial' | 'credit' =
        nextDue <= 0 ? 'paid' : nextPaid > 0 ? 'partial' : 'credit';

      const today = getTodayIso();
      const supplierParty = sellers.find(
        (s) => s.id === target.supplierId || s.shopName.toLowerCase() === target.supplierName.toLowerCase()
      );
      const voucherDraft = buildSupplierPaymentAutoVoucher({
        paymentId: generateDocId('spay'),
        referenceNo: target.batchCode,
        paymentDate: today,
        amount: cleanAmt,
        supplierName: target.supplierName,
        supplierParty,
        paymentMode,
        businessUnitId: inferBusinessUnitId(target.businessUnitId, target.gradeName),
        note: note?.trim(),
        glAccounts,
        subledgers,
      });
      const autoVoucher = voucherDraft ? materializeAutoVoucher(voucherDraft) : null;

      if (mode === 'demo') {
        setShipments((prev) =>
          prev.map((s) =>
            s.id === shipmentId
              ? { ...s, paidAmount: nextPaid, dueAmount: nextDue, paymentStatus: nextStatus }
              : s
          )
        );
        if (autoVoucher) {
          setVouchers((prev) => [autoVoucher, ...prev]);
        }
        showToast(
          `Paid Rs. ${cleanAmt.toLocaleString('en-IN')} to ${target.supplierName}${autoVoucher ? ` (${autoVoucher.voucherNo})` : ''}.`
        );
        return;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        batch.update(tDoc('shipments', shipmentId), {
          paidAmount: nextPaid,
          dueAmount: nextDue,
          paymentStatus: nextStatus,
        });
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(tDoc('vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
        }
        await batch.commit();
        showToast(`Supplier payment Rs. ${cleanAmt.toLocaleString('en-IN')} synced & GL posted.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `shipments/${shipmentId}`);
      }
    },
    [glAccounts, mode, sellers, shipments, showToast, subledgers]
  );

  const logSpoilage = useCallback(
    async (batchId: string, borasLost: number, reason: string) => {
      const target = stockBatches.find((b) => b.id === batchId);
      if (!target) return;
      const clampedLoss = Math.min(target.remainingBoras, Math.max(1, Math.round(borasLost)));
      const newRemaining = Math.max(0, target.remainingBoras - clampedLoss);
      const newSpoiled = target.spoiledBoras + clampedLoss;
      const newStatus: 'active' | 'depleted' = newRemaining <= 0 ? 'depleted' : 'active';
      const estimatedLossNpr = Math.round(clampedLoss * target.landedCostPerBora);
      const logId = generateDocId('spl');

      const logRecord: SpoilageLog = {
        id: logId,
        batchId: target.id,
        batchCode: target.batchCode,
        gradeName: target.gradeName,
        borasLost: clampedLoss,
        estimatedLossNpr,
        reason: reason.trim() || 'Damaged / spoiled stock write-off',
      };

      if (mode === 'demo') {
        const nextBatches = stockBatches.map((b) =>
          b.id === batchId
            ? { ...b, remainingBoras: newRemaining, spoiledBoras: newSpoiled, status: newStatus }
            : b
        );
        const totals = recomputeAvailableBorasByGrade(nextBatches);
        setStockBatches(nextBatches);
        setSpoilageLogs((prev) => [logRecord, ...prev]);
        setMandiRates((prev) =>
          prev.map((r) => (r.gradeId === target.gradeId ? { ...r, availableBoras: totals[r.gradeId] || 0 } : r))
        );
        showToast(`Damage / spoilage logged: -${clampedLoss} units from ${target.batchCode}.`, 'warning');
        return;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        const { id: _lid, ...logData } = logRecord;
        batch.update(tDoc('stockBatches', batchId), {
          remainingBoras: newRemaining,
          spoiledBoras: newSpoiled,
          status: newStatus,
          updatedAt: nowTs,
        });
        batch.set(tDoc('spoilageLogs', logId), stripUndefined({ ...logData, createdAt: nowTs }));
        const rateObj = mandiRates.find((r) => r.gradeId === target.gradeId);
        if (rateObj) {
          batch.update(tDoc('mandiRates', rateObj.gradeId), {
            availableBoras: Math.max(0, (rateObj.availableBoras || 0) - clampedLoss),
            updatedAt: nowTs,
          });
        }
        await batch.commit();
        showToast(`Damage / spoilage logged: -${clampedLoss} units deducted from ${target.batchCode}.`, 'warning');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `spoilageLogs/${logId}`);
      }
    },
    [mandiRates, mode, showToast, stockBatches]
  );

  const updateMandiRate = useCallback(
    async (gradeId: string, ratePerBora: number, isActive = true) => {
      const target = mandiRates.find((r) => r.gradeId === gradeId);
      if (!target) return;
      const cleanRate = Math.max(1, Math.round(ratePerBora));
      const ratePerGoti = Math.max(0.01, Number((cleanRate / Math.max(1, target.piecesPerBora)).toFixed(2)));

      if (mode === 'demo') {
        setMandiRates((prev) =>
          prev.map((r) =>
            r.gradeId === gradeId ? { ...r, ratePerBora: cleanRate, ratePerGoti, isActive } : r
          )
        );
        showToast(`Catalog rate updated for ${target.gradeName}.`);
        return;
      }

      try {
        await updateDoc(tDoc('mandiRates', gradeId), {
          ratePerBora: cleanRate,
          ratePerGoti,
          isActive,
          updatedAt: serverTimestamp(),
        });
        showToast(`Published new rate for ${target.gradeName} to Buyer Portal.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `mandiRates/${gradeId}`);
      }
    },
    [mandiRates, mode, showToast]
  );

  const createCatalogItem = useCallback(
    async (payload: NewCatalogItemPayload): Promise<MandiRate> => {
      const cleanName = payload.gradeName.trim();
      if (!cleanName) {
        throw new Error('Item / product name is required.');
      }
      const cleanPieces = Math.max(1, Math.min(500, Math.round(Number(payload.piecesPerBora) || 1)));
      const cleanRate = Math.max(1, Math.round(Number(payload.ratePerBora) || 1));
      const ratePerGoti = Math.max(0.01, Number((cleanRate / cleanPieces).toFixed(2)));
      const openingQty = Math.max(0, Math.round(Number(payload.openingStock) || 0));
      const costPerUnit = Math.max(0, Math.round(Number(payload.purchaseCostPerUnit) || Math.round(cleanRate * 0.78)));
      const cat = payload.category.trim() || 'Stationery Shop';
      const unit = payload.unitLabel.trim() || 'Pack';
      const nepalLabel = `${cat} · ${cleanPieces} Pcs / ${unit}`.slice(0, 100);
      const unitId = inferBusinessUnitId(payload.businessUnitId, `${cat} ${cleanName}`);
      const gradeId = generateDocId('item');

      const newItem: MandiRate = {
        id: gradeId,
        gradeId,
        businessUnitId: unitId,
        gradeName: cleanName.slice(0, 100),
        nepalLabel,
        piecesPerBora: cleanPieces,
        ratePerBora: cleanRate,
        ratePerGoti,
        availableBoras: openingQty,
        reorderLevel: Math.max(0, Math.round(Number(payload.reorderLevel ?? 15))),
        isActive: true,
      };

      let openingBatch: StockBatch | null = null;
      if (openingQty > 0) {
        const batchId = generateDocId('bat');
        const batchCode = `OPN-${Math.floor(100 + Math.random() * 899)}`;
        openingBatch = {
          id: batchId,
          batchCode,
          businessUnitId: unitId,
          gradeId,
          gradeName: newItem.gradeName,
          origin: (payload.origin || cat).trim().slice(0, 100) || 'Local Shop Stock',
          initialBoras: openingQty,
          remainingBoras: openingQty,
          spoiledBoras: 0,
          piecesPerBora: cleanPieces,
          landedCostPerBora: costPerUnit,
          arrivalDate: getTodayIso(),
          status: 'active',
        };
      }

      if (mode === 'demo') {
        setMandiRates((prev) => [newItem, ...prev]);
        if (openingBatch) {
          setStockBatches((prev) => [openingBatch!, ...prev]);
        }
        showToast(
          openingBatch
            ? `Added "${newItem.gradeName}" with ${openingQty} ${unit} opening stock.`
            : `Added "${newItem.gradeName}" to product catalog.`
        );
        return newItem;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        const { id: _rateDocId, ...rateData } = newItem;
        batch.set(tDoc('mandiRates', gradeId), stripUndefined({ ...rateData, updatedAt: nowTs }));
        if (openingBatch) {
          const { id: batchDocId, ...batchData } = openingBatch;
          batch.set(
            tDoc('stockBatches', batchDocId),
            stripUndefined({ ...batchData, createdAt: nowTs, updatedAt: nowTs })
          );
        }
        await batch.commit();
        showToast(`Catalog item "${newItem.gradeName}" saved to cloud.`);
        return newItem;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `mandiRates/${gradeId}`);
      }
    },
    [mode, showToast]
  );

  const createBulkBill = useCallback(
    async (payload: NewBulkBillPayload): Promise<Order> => {
      const seller = sellers.find((s) => s.id === payload.sellerId);
      if (!seller) {
        throw new Error('Selected customer party not found.');
      }

      let rawLines: DraftLineItemInput[] = [];
      if (payload.lineItems && payload.lineItems.length > 0) {
        rawLines = payload.lineItems.slice(0, 15);
      } else if (payload.gradeId) {
        const rateObj = mandiRates.find((r) => r.gradeId === payload.gradeId);
        if (!rateObj) throw new Error('Selected product item not found.');
        rawLines = [
          {
            gradeId: rateObj.gradeId,
            gradeName: rateObj.gradeName,
            qty: Math.max(1, Math.round(payload.boras || 1)),
            piecesPerUnit: rateObj.piecesPerBora,
            unitRate: Math.max(1, roundNpr(payload.ratePerBora || rateObj.ratePerBora)),
            discount: 0,
          },
        ];
      }

      const vatEnabled = Boolean(payload.vatEnabled);
      const vatRate = payload.vatRate ?? settings.defaultVatRate ?? 13;
      const calc = calculateMultiItemBill(rawLines, vatEnabled, vatRate);
      if (calc.lineItems.length === 0 || calc.grandTotal <= 0) {
        throw new Error('Add at least one valid product line with quantity and rate greater than 0.');
      }

      const primaryLine = calc.lineItems[0];
      const primaryRateObj = mandiRates.find((r) => r.gradeId === primaryLine.gradeId);
      const unitId = inferBusinessUnitId(
        payload.businessUnitId || primaryRateObj?.businessUnitId,
        `${primaryLine.gradeName} ${primaryRateObj?.nepalLabel || ''}`
      );

      // Deduct FIFO sequentially across all line items
      let workingBatches = [...stockBatches];
      const allBatchUpdates = new Map<string, { newRemaining: number; newStatus: 'active' | 'depleted' }>();
      const deductedByGrade = new Map<string, number>();
      let totalEstimatedCost = 0;

      for (const li of calc.lineItems) {
        const fifo = allocateStockFIFO(workingBatches, li.gradeId, li.qty);
        totalEstimatedCost = roundNpr(totalEstimatedCost + fifo.estimatedCost);
        deductedByGrade.set(li.gradeId, (deductedByGrade.get(li.gradeId) || 0) + fifo.allocatedBoras);
        for (const ded of fifo.deductions) {
          allBatchUpdates.set(ded.batchId, { newRemaining: ded.newRemaining, newStatus: ded.newStatus });
          workingBatches = workingBatches.map((b) =>
            b.id === ded.batchId ? { ...b, remainingBoras: ded.newRemaining, status: ded.newStatus } : b
          );
        }
      }

      const split = calculateBillingSplit(calc.grandTotal, payload.nagadPaid);
      const today = getTodayIso();
      const orderId = generateDocId('ord');
      const invoiceNo = `VK-2026-${Math.floor(510 + Math.random() * 485)}`;
      const summaryName =
        calc.lineItems.length > 1
          ? `${primaryLine.gradeName} + ${calc.lineItems.length - 1} items`.slice(0, 100)
          : primaryLine.gradeName.slice(0, 100);

      const newOrder: Order = {
        id: orderId,
        invoiceNo,
        businessUnitId: unitId,
        sellerId: seller.id,
        sellerUid: seller.linkedUid || '',
        sellerName: seller.shopName,
        sellerPhone: seller.whatsappPhone,
        gradeId: primaryLine.gradeId,
        gradeName: summaryName,
        boras: calc.totalQty,
        piecesPerBora: primaryLine.piecesPerUnit,
        ratePerBora: Math.max(1, Math.round(calc.subtotal / Math.max(1, calc.totalQty))),
        lineItems: calc.lineItems,
        subtotal: calc.subtotal,
        discountAmount: calc.discountAmount,
        vatEnabled: calc.vatEnabled,
        vatRate: calc.vatRate,
        vatAmount: calc.vatAmount,
        totalAmount: calc.grandTotal,
        nagadPaid: split.nagadPaid,
        udhaarAdded: split.udhaarAdded,
        estimatedCost: totalEstimatedCost,
        paymentStatus: split.paymentStatus,
        paymentMethod: split.paymentMethod,
        orderStatus: 'confirmed',
        deliveryMode: payload.deliveryMode,
        note: payload.note?.trim().slice(0, 240) || '',
        orderDate: today,
      };

      const voucherDraft = buildSalesAutoVoucher({
        order: newOrder,
        seller,
        glAccounts,
        subledgers,
        businessUnits,
      });
      const autoVoucher = voucherDraft ? materializeAutoVoucher(voucherDraft) : null;
      if (autoVoucher) {
        newOrder.autoVoucherId = autoVoucher.id;
      }

      const nextUdhaar = roundNpr(seller.currentUdhaar + split.udhaarAdded);
      const nextPurchases = roundNpr(seller.totalPurchases + calc.grandTotal);
      const nextOldestDue = nextUdhaar > 0 ? seller.oldestDueDate || today : '';

      const ledgerId = generateDocId('led');
      const newLedgerEntry: LedgerEntry | null =
        split.udhaarAdded > 0
          ? {
              id: ledgerId,
              sellerId: seller.id,
              sellerUid: seller.linkedUid || '',
              sellerName: seller.shopName,
              entryType: 'bill_debit',
              amount: split.udhaarAdded,
              paymentMethod: split.paymentMethod,
              referenceNo: invoiceNo,
              note: `${calc.lineItems.length} item(s) ${calc.vatEnabled ? '13% VAT Bill' : 'PAN Bill'} (Nagad Rs. ${split.nagadPaid.toLocaleString('en-IN')})`.slice(0, 240),
              balanceAfter: nextUdhaar,
              entryDate: today,
            }
          : null;

      if (mode === 'demo') {
        const totals = recomputeAvailableBorasByGrade(workingBatches);
        setStockBatches(workingBatches);
        setMandiRates((prev) =>
          prev.map((r) => (deductedByGrade.has(r.gradeId) ? { ...r, availableBoras: totals[r.gradeId] || 0 } : r))
        );
        setOrders((prev) => [newOrder, ...prev]);
        setSellers((prev) =>
          prev.map((s) =>
            s.id === seller.id
              ? {
                  ...s,
                  currentUdhaar: nextUdhaar,
                  totalPurchases: nextPurchases,
                  lastActivityDate: today,
                  oldestDueDate: nextOldestDue,
                }
              : s
          )
        );
        if (newLedgerEntry) {
          setLedgerEntries((prev) => [newLedgerEntry, ...prev]);
        }
        if (autoVoucher) {
          setVouchers((prev) => [autoVoucher, ...prev]);
        }
        showToast(
          autoVoucher
            ? `Bill ${invoiceNo} generated & GL Voucher ${autoVoucher.voucherNo} auto-posted.`
            : `Bill ${invoiceNo} generated for ${seller.shopName}.`
        );
        return newOrder;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        const { id: _oid, ...orderData } = newOrder;
        batch.set(tDoc('orders', orderId), stripUndefined({ ...orderData, createdAt: nowTs, updatedAt: nowTs }));

        for (const [bId, upd] of allBatchUpdates.entries()) {
          batch.update(tDoc('stockBatches', bId), {
            remainingBoras: upd.newRemaining,
            status: upd.newStatus,
            updatedAt: nowTs,
          });
        }

        for (const [gId, decQty] of deductedByGrade.entries()) {
          const rObj = mandiRates.find((r) => r.gradeId === gId);
          if (rObj) {
            batch.update(tDoc('mandiRates', gId), {
              availableBoras: Math.max(0, (rObj.availableBoras || 0) - decQty),
              updatedAt: nowTs,
            });
          }
        }

        batch.update(tDoc('sellers', seller.id), {
          currentUdhaar: nextUdhaar,
          totalPurchases: nextPurchases,
          lastActivityDate: today,
          oldestDueDate: nextOldestDue,
          updatedAt: nowTs,
        });

        if (newLedgerEntry) {
          const { id: _lid, ...ledData } = newLedgerEntry;
          batch.set(tDoc('ledgerEntries', ledgerId), stripUndefined({ ...ledData, createdAt: nowTs }));
        }
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(tDoc('vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
        }

        await batch.commit();
        showToast(`Bill ${invoiceNo} saved, Khata updated & GL Voucher auto-posted.`);
        return newOrder;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `orders/${orderId}`);
      }
    },
    [businessUnits, glAccounts, mandiRates, mode, sellers, settings.defaultVatRate, showToast, stockBatches, subledgers]
  );

  const approvePortalOrder = useCallback(
    async (orderId: string, nagadPaid: number): Promise<Order | null> => {
      const target = orders.find((o) => o.id === orderId);
      if (!target || target.orderStatus !== 'pending_approval') return null;
      const seller = sellers.find((s) => s.id === target.sellerId);
      const rateObj = mandiRates.find((r) => r.gradeId === target.gradeId);
      if (!seller) return null;

      const split = calculateBillingSplit(target.totalAmount, nagadPaid);
      const fifo = allocateStockFIFO(stockBatches, target.gradeId, target.boras);
      const today = getTodayIso();

      const updatedOrder: Order = {
        ...target,
        businessUnitId: inferBusinessUnitId(target.businessUnitId || rateObj?.businessUnitId, target.gradeName),
        nagadPaid: split.nagadPaid,
        udhaarAdded: split.udhaarAdded,
        estimatedCost: fifo.estimatedCost,
        paymentStatus: split.paymentStatus,
        paymentMethod: split.paymentMethod,
        orderStatus: 'confirmed',
      };

      const voucherDraft = buildSalesAutoVoucher({
        order: updatedOrder,
        seller,
        glAccounts,
        subledgers,
        businessUnits,
      });
      const autoVoucher = voucherDraft ? materializeAutoVoucher(voucherDraft) : null;
      if (autoVoucher) {
        updatedOrder.autoVoucherId = autoVoucher.id;
      }

      const nextUdhaar = roundNpr(seller.currentUdhaar + split.udhaarAdded);
      const nextPurchases = roundNpr(seller.totalPurchases + target.totalAmount);
      const nextOldestDue = nextUdhaar > 0 ? seller.oldestDueDate || today : '';

      const ledgerId = generateDocId('led');
      const newLedgerEntry: LedgerEntry | null =
        split.udhaarAdded > 0
          ? {
              id: ledgerId,
              sellerId: seller.id,
              sellerUid: seller.linkedUid || '',
              sellerName: seller.shopName,
              entryType: 'bill_debit',
              amount: split.udhaarAdded,
              paymentMethod: split.paymentMethod,
              referenceNo: target.invoiceNo,
              note: `Portal Order Approved: ${target.boras} Units ${target.gradeName}`,
              balanceAfter: nextUdhaar,
              entryDate: today,
            }
          : null;

      if (mode === 'demo') {
        const nextBatches = stockBatches.map((b) => {
          const ded = fifo.deductions.find((d) => d.batchId === b.id);
          return ded ? { ...b, remainingBoras: ded.newRemaining, status: ded.newStatus } : b;
        });
        const totals = recomputeAvailableBorasByGrade(nextBatches);
        setStockBatches(nextBatches);
        if (rateObj) {
          setMandiRates((prev) =>
            prev.map((r) => (r.gradeId === rateObj.gradeId ? { ...r, availableBoras: totals[r.gradeId] || 0 } : r))
          );
        }
        setOrders((prev) => prev.map((o) => (o.id === orderId ? updatedOrder : o)));
        setSellers((prev) =>
          prev.map((s) =>
            s.id === seller.id
              ? {
                  ...s,
                  currentUdhaar: nextUdhaar,
                  totalPurchases: nextPurchases,
                  lastActivityDate: today,
                  oldestDueDate: nextOldestDue,
                }
              : s
          )
        );
        if (newLedgerEntry) {
          setLedgerEntries((prev) => [newLedgerEntry, ...prev]);
        }
        if (autoVoucher) {
          setVouchers((prev) => [autoVoucher, ...prev]);
        }
        showToast(`Portal order ${target.invoiceNo} approved & GL posted.`);
        return updatedOrder;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        batch.update(tDoc('orders', orderId), stripUndefined({
          nagadPaid: split.nagadPaid,
          udhaarAdded: split.udhaarAdded,
          estimatedCost: fifo.estimatedCost,
          paymentStatus: split.paymentStatus,
          paymentMethod: split.paymentMethod,
          orderStatus: 'confirmed',
          autoVoucherId: updatedOrder.autoVoucherId,
          updatedAt: nowTs,
        }));
        for (const ded of fifo.deductions) {
          batch.update(tDoc('stockBatches', ded.batchId), {
            remainingBoras: ded.newRemaining,
            status: ded.newStatus,
            updatedAt: nowTs,
          });
        }
        if (rateObj) {
          batch.update(tDoc('mandiRates', rateObj.gradeId), {
            availableBoras: Math.max(0, (rateObj.availableBoras || 0) - fifo.allocatedBoras),
            updatedAt: nowTs,
          });
        }
        batch.update(tDoc('sellers', seller.id), {
          currentUdhaar: nextUdhaar,
          totalPurchases: nextPurchases,
          lastActivityDate: today,
          oldestDueDate: nextOldestDue,
          updatedAt: nowTs,
        });
        if (newLedgerEntry) {
          const { id: _lid, ...ledData } = newLedgerEntry;
          batch.set(tDoc('ledgerEntries', ledgerId), stripUndefined({ ...ledData, createdAt: nowTs }));
        }
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(tDoc('vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
        }
        await batch.commit();
        showToast(`Order ${target.invoiceNo} approved and synced.`);
        return updatedOrder;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
      }
    },
    [businessUnits, glAccounts, mandiRates, mode, orders, sellers, showToast, stockBatches, subledgers]
  );

  const updateOrderStatus = useCallback(
    async (orderId: string, status: OrderStatus) => {
      if (mode === 'demo') {
        setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, orderStatus: status } : o)));
        showToast(`Order status updated to ${status.replace('_', ' ')}.`);
        return;
      }
      try {
        await updateDoc(tDoc('orders', orderId), {
          orderStatus: status,
          updatedAt: serverTimestamp(),
        });
        showToast(`Order marked ${status.replace('_', ' ')}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
      }
    },
    [mode, showToast]
  );

  const placeSellerOrderRequest = useCallback(
    async (payload: SellerOrderRequestPayload): Promise<Order> => {
      const seller = sellers.find((s) => s.id === payload.sellerId);
      const rateObj = mandiRates.find((r) => r.gradeId === payload.gradeId);
      if (!seller || !rateObj) {
        throw new Error('Party or selected catalog item not available.');
      }
      const boras = Math.max(1, Math.round(payload.boras));
      const totalAmount = boras * rateObj.ratePerBora;
      const orderId = generateDocId('req');
      const invoiceNo = `REQ-2026-${Math.floor(600 + Math.random() * 390)}`;
      const today = getTodayIso();

      const newReq: Order = {
        id: orderId,
        invoiceNo,
        businessUnitId: inferBusinessUnitId(rateObj.businessUnitId, `${rateObj.gradeName} ${rateObj.nepalLabel}`),
        sellerId: seller.id,
        sellerUid: seller.linkedUid || firebaseUser?.uid || '',
        sellerName: seller.shopName,
        sellerPhone: seller.whatsappPhone,
        gradeId: rateObj.gradeId,
        gradeName: rateObj.gradeName,
        boras,
        piecesPerBora: rateObj.piecesPerBora,
        ratePerBora: rateObj.ratePerBora,
        subtotal: totalAmount,
        discountAmount: 0,
        vatEnabled: false,
        vatRate: 0,
        vatAmount: 0,
        totalAmount,
        nagadPaid: 0,
        udhaarAdded: 0,
        paymentStatus: 'unbilled',
        paymentMethod: 'credit',
        orderStatus: 'pending_approval',
        deliveryMode: payload.deliveryMode,
        note: payload.note?.trim() || '',
        orderDate: today,
      };

      if (mode === 'demo') {
        setOrders((prev) => [newReq, ...prev]);
        showToast(`Order request ${invoiceNo} sent to Admin for approval.`);
        return newReq;
      }

      try {
        const nowTs = serverTimestamp();
        const { id: _oid, ...reqData } = newReq;
        await setDoc(tDoc('orders', orderId), stripUndefined({ ...reqData, createdAt: nowTs, updatedAt: nowTs }));
        showToast(`Order request ${invoiceNo} submitted.`);
        return newReq;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `orders/${orderId}`);
      }
    },
    [firebaseUser?.uid, mandiRates, mode, sellers, showToast]
  );

  const recordCashJama = useCallback(
    async (sellerId: string, amount: number, note: string): Promise<LedgerEntry> => {
      const seller = sellers.find((s) => s.id === sellerId);
      if (!seller) {
        throw new Error('Customer party not found.');
      }
      const cleanAmt = Math.max(1, Math.round(amount));
      const nextUdhaar = Math.max(0, roundNpr(seller.currentUdhaar - cleanAmt));
      const today = getTodayIso();
      const entryId = generateDocId('jam');
      const refNo = `JAM-${Math.floor(890 + Math.random() * 900)}`;

      const entry: LedgerEntry = {
        id: entryId,
        sellerId: seller.id,
        sellerUid: seller.linkedUid || '',
        sellerName: seller.shopName,
        entryType: 'cash_jama',
        amount: cleanAmt,
        paymentMethod: 'cash',
        referenceNo: refNo,
        note: note.trim() || 'Cash Vasuli received',
        balanceAfter: nextUdhaar,
        entryDate: today,
      };

      const voucherDraft = buildCashJamaAutoVoucher({
        entryId,
        referenceNo: refNo,
        entryDate: today,
        amount: cleanAmt,
        seller,
        note: entry.note || '',
        glAccounts,
        subledgers,
      });
      const autoVoucher = voucherDraft ? materializeAutoVoucher(voucherDraft) : null;

      if (mode === 'demo') {
        setLedgerEntries((prev) => [entry, ...prev]);
        setSellers((prev) =>
          prev.map((s) =>
            s.id === seller.id
              ? {
                  ...s,
                  currentUdhaar: nextUdhaar,
                  lastActivityDate: today,
                  oldestDueDate: nextUdhaar <= 0 ? '' : s.oldestDueDate,
                }
              : s
          )
        );
        if (autoVoucher) {
          setVouchers((prev) => [autoVoucher, ...prev]);
        }
        showToast(
          `Cash Jama Rs. ${cleanAmt.toLocaleString('en-IN')} recorded${autoVoucher ? ` & Receipt ${autoVoucher.voucherNo} posted` : ''}.`
        );
        return entry;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        const { id: _eid, ...entryData } = entry;
        batch.set(tDoc('ledgerEntries', entryId), stripUndefined({ ...entryData, createdAt: nowTs }));
        batch.update(tDoc('sellers', seller.id), {
          currentUdhaar: nextUdhaar,
          lastActivityDate: today,
          oldestDueDate: nextUdhaar <= 0 ? '' : seller.oldestDueDate || '',
          updatedAt: nowTs,
        });
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(tDoc('vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
        }
        await batch.commit();
        showToast(`Cash Jama Rs. ${cleanAmt.toLocaleString('en-IN')} synced & GL posted.`);
        return entry;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `ledgerEntries/${entryId}`);
      }
    },
    [glAccounts, mode, sellers, showToast, subledgers]
  );

  const addSeller = useCallback(
    async (payload: NewSellerPayload): Promise<Seller> => {
      const id = generateDocId('sel');
      const today = getTodayIso();
      const opening = Math.max(0, Math.round(payload.openingUdhaar || 0));
      const partyType: PartyType = payload.partyType || 'customer';
      const shouldAutoSubledger = payload.autoCreateSubledger !== false;

      const preferredGlCode =
        partyType === 'customer' ? '1100' : partyType === 'transporter' ? '2100' : '2001';
      const parentGl =
        glAccounts.find((g) => g.code === preferredGlCode) ||
        glAccounts.find((g) => g.isControlAccount) ||
        glAccounts[0];

      const subId = shouldAutoSubledger && parentGl ? generateDocId('sub') : undefined;
      const prefix =
        partyType === 'customer'
          ? 'CUST'
          : partyType === 'supplier'
            ? 'SUP'
            : partyType === 'transporter'
              ? 'TRN'
              : 'AGT';
      const subCode = `${prefix}-${Math.floor(100 + Math.random() * 899)}`;

      const newSeller: Seller = {
        id,
        shopName: payload.shopName.trim().slice(0, 120),
        ownerName: payload.ownerName.trim().slice(0, 100),
        whatsappPhone: payload.whatsappPhone.trim().slice(0, 20),
        marketArea: payload.marketArea.trim().slice(0, 100),
        creditLimit: Math.max(0, Math.round(payload.creditLimit)),
        currentUdhaar: partyType === 'customer' ? opening : 0,
        totalPurchases: partyType === 'customer' ? opening : 0,
        lastActivityDate: today,
        oldestDueDate: partyType === 'customer' && opening > 0 ? today : '',
        partyType,
        panVatNo: payload.panVatNo?.trim().slice(0, 40) || '',
        paymentTermsDays: Math.max(0, Math.round(payload.paymentTermsDays ?? 7)),
        subledgerId: subId || '',
        status: 'active',
      };

      const linkedSubledger: Subledger | null =
        subId && parentGl
          ? {
              id: subId,
              code: subCode,
              name: newSeller.shopName,
              glAccountId: parentGl.id,
              glAccountCode: parentGl.code,
              glAccountName: parentGl.name,
              subledgerType: partyType === 'agent' ? 'supplier' : partyType,
              partyId: id,
              openingBalance: opening,
              openingSide: partyType === 'customer' ? 'debit' : 'credit',
              phone: newSeller.whatsappPhone,
              panVatNo: newSeller.panVatNo || '',
              notes: `Auto-linked to Party Master (${partyType})`,
              isActive: true,
            }
          : null;

      if (mode === 'demo') {
        setSellers((prev) => [newSeller, ...prev]);
        if (linkedSubledger) {
          setSubledgers((prev) => [linkedSubledger, ...prev]);
        }
        showToast(
          linkedSubledger
            ? `Party "${newSeller.shopName}" created with Subledger ${linkedSubledger.code}.`
            : `Party "${newSeller.shopName}" registered.`
        );
        return newSeller;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        const { id: _sid, ...sellerData } = newSeller;
        batch.set(tDoc('sellers', id), stripUndefined({ ...sellerData, createdAt: nowTs, updatedAt: nowTs }));
        if (linkedSubledger) {
          const { id: _subId, ...subData } = linkedSubledger;
          batch.set(
            tDoc('subledgers', linkedSubledger.id),
            stripUndefined({ ...subData, createdAt: nowTs, updatedAt: nowTs })
          );
        }
        await batch.commit();
        showToast(
          linkedSubledger
            ? `Party "${newSeller.shopName}" & Subledger ${linkedSubledger.code} synced to cloud.`
            : `Party "${newSeller.shopName}" added to cloud.`
        );
        return newSeller;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `sellers/${id}`);
      }
    },
    [glAccounts, mode, showToast]
  );

  const toggleSellerStatus = useCallback(
    async (sellerId: string) => {
      const target = sellers.find((s) => s.id === sellerId);
      if (!target) return;
      const nextStatus: 'active' | 'hold' = target.status === 'active' ? 'hold' : 'active';
      if (mode === 'demo') {
        setSellers((prev) => prev.map((s) => (s.id === sellerId ? { ...s, status: nextStatus } : s)));
        showToast(`${target.shopName} marked ${nextStatus}.`);
        return;
      }
      try {
        await updateDoc(tDoc('sellers', sellerId), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
        showToast(`${target.shopName} status set to ${nextStatus}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `sellers/${sellerId}`);
      }
    },
    [mode, sellers, showToast]
  );

  const saveBusinessSettings = useCallback(
    async (next: Omit<BusinessSettings, 'id' | 'updatedAt'>) => {
      const updated: BusinessSettings = { id: 'primary', ...next };
      if (mode === 'demo') {
        setSettings(updated);
        showToast('Firm profile & settings saved.');
        return;
      }
      try {
        await setDoc(
          tDoc('businessSettings', 'primary'),
          stripUndefined({ ...next, updatedAt: serverTimestamp() })
        );
        showToast('Firm settings synced to cloud.');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'businessSettings/primary');
      }
    },
    [mode, showToast]
  );

  // --- ACCOUNTING & ERP MUTATIONS ---

  const createGLAccount = useCallback(
    async (payload: NewGLAccountPayload): Promise<GLAccount> => {
      const cleanCode = payload.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const cleanName = payload.name.trim().slice(0, 120);
      if (cleanCode.length < 2 || !cleanName) {
        throw new Error('GL Code (min 2 alphanumeric chars) and Account Name are required.');
      }
      if (glAccounts.some((g) => g.code.toUpperCase() === cleanCode)) {
        throw new Error(`GL Code "${cleanCode}" already exists in Chart of Accounts.`);
      }

      const id = generateDocId('gl');
      const normalBalance = payload.normalBalance || getDefaultNormalBalance(payload.group);
      const openingSide = payload.openingSide || normalBalance;
      const openingBalance = Math.max(0, Math.round(Number(payload.openingBalance) || 0));

      const newGl: GLAccount = {
        id,
        code: cleanCode.slice(0, 24),
        name: cleanName,
        group: payload.group,
        normalBalance,
        openingBalance,
        openingSide,
        isControlAccount: Boolean(payload.isControlAccount),
        description: payload.description?.trim().slice(0, 240) || '',
        isActive: true,
      };

      if (mode === 'demo') {
        setGlAccounts((prev) => [...prev, newGl].sort((a, b) => a.code.localeCompare(b.code)));
        showToast(`GL Account ${newGl.code} — ${newGl.name} created.`);
        return newGl;
      }

      try {
        const nowTs = serverTimestamp();
        const { id: _id, ...glData } = newGl;
        await setDoc(
          tDoc('glAccounts', id),
          stripUndefined({ ...glData, createdAt: nowTs, updatedAt: nowTs })
        );
        showToast(`GL Account ${newGl.code} — ${newGl.name} saved to cloud.`);
        return newGl;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `glAccounts/${id}`);
      }
    },
    [glAccounts, mode, showToast]
  );

  const toggleGLAccountStatus = useCallback(
    async (glId: string) => {
      const target = glAccounts.find((g) => g.id === glId);
      if (!target) return;
      const nextActive = !target.isActive;
      if (mode === 'demo') {
        setGlAccounts((prev) => prev.map((g) => (g.id === glId ? { ...g, isActive: nextActive } : g)));
        showToast(`GL ${target.code} ${nextActive ? 'activated' : 'archived'}.`);
        return;
      }
      try {
        await updateDoc(tDoc('glAccounts', glId), {
          isActive: nextActive,
          updatedAt: serverTimestamp(),
        });
        showToast(`GL ${target.code} status updated.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `glAccounts/${glId}`);
      }
    },
    [glAccounts, mode, showToast]
  );

  const createSubledger = useCallback(
    async (payload: NewSubledgerPayload): Promise<Subledger> => {
      const parentGl = glAccounts.find((g) => g.id === payload.glAccountId);
      if (!parentGl) {
        throw new Error('Please choose a valid parent General Ledger account.');
      }
      const cleanCode = payload.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const cleanName = payload.name.trim().slice(0, 120);
      if (cleanCode.length < 2 || !cleanName) {
        throw new Error('Subledger Code (min 2 chars) and Name are required.');
      }
      if (subledgers.some((s) => s.code.toUpperCase() === cleanCode)) {
        throw new Error(`Subledger Code "${cleanCode}" already exists.`);
      }

      const id = generateDocId('sub');
      const newSub: Subledger = {
        id,
        code: cleanCode.slice(0, 32),
        name: cleanName,
        glAccountId: parentGl.id,
        glAccountCode: parentGl.code,
        glAccountName: parentGl.name,
        subledgerType: payload.subledgerType,
        partyId: payload.partyId || '',
        openingBalance: Math.max(0, Math.round(Number(payload.openingBalance) || 0)),
        openingSide: payload.openingSide || parentGl.normalBalance,
        phone: payload.phone?.trim().slice(0, 24) || '',
        panVatNo: payload.panVatNo?.trim().slice(0, 40) || '',
        notes: payload.notes?.trim().slice(0, 240) || '',
        isActive: true,
      };

      if (mode === 'demo') {
        setSubledgers((prev) => [...prev, newSub].sort((a, b) => a.code.localeCompare(b.code)));
        showToast(`Subledger ${newSub.code} linked under GL ${parentGl.code}.`);
        return newSub;
      }

      try {
        const nowTs = serverTimestamp();
        const { id: _id, ...subData } = newSub;
        await setDoc(
          tDoc('subledgers', id),
          stripUndefined({ ...subData, createdAt: nowTs, updatedAt: nowTs })
        );
        showToast(`Subledger ${newSub.code} saved under GL ${parentGl.code}.`);
        return newSub;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `subledgers/${id}`);
      }
    },
    [glAccounts, mode, showToast, subledgers]
  );

  const toggleSubledgerStatus = useCallback(
    async (subId: string) => {
      const target = subledgers.find((s) => s.id === subId);
      if (!target) return;
      const nextActive = !target.isActive;
      if (mode === 'demo') {
        setSubledgers((prev) => prev.map((s) => (s.id === subId ? { ...s, isActive: nextActive } : s)));
        showToast(`Subledger ${target.code} ${nextActive ? 'activated' : 'archived'}.`);
        return;
      }
      try {
        await updateDoc(tDoc('subledgers', subId), {
          isActive: nextActive,
          updatedAt: serverTimestamp(),
        });
        showToast(`Subledger ${target.code} status updated.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `subledgers/${subId}`);
      }
    },
    [mode, showToast, subledgers]
  );

  const postVoucher = useCallback(
    async (payload: NewVoucherPayload): Promise<Voucher> => {
      const validation = validateVoucherLines(payload.lines);
      if (!validation.valid) {
        throw new Error(validation.error || 'Voucher is not balanced.');
      }

      const prefixMap: Record<VoucherType, string> = {
        journal: 'JV',
        receipt: 'RV',
        payment: 'PV',
        contra: 'CV',
        sales: 'SL',
        purchase: 'PUR',
      };
      const id = generateDocId('vch');
      const voucherNo = `${prefixMap[payload.voucherType]}-2026-${Math.floor(210 + Math.random() * 780)}`;
      const cleanLines = validation.cleanedLines.map((l) => stripUndefined({ ...l }) as unknown as VoucherLine);

      const newVoucher: Voucher = {
        id,
        voucherNo,
        voucherType: payload.voucherType,
        voucherDate: payload.voucherDate || getTodayIso(),
        businessUnitId: payload.businessUnitId || (activeBusinessUnit !== 'all' ? activeBusinessUnit : 'shared'),
        sourceType: 'manual',
        narration: payload.narration.trim().slice(0, 280),
        referenceNo: payload.referenceNo?.trim().slice(0, 48) || '',
        totalDebit: validation.totalDebit,
        totalCredit: validation.totalCredit,
        lines: cleanLines,
        status: 'posted',
      };

      if (mode === 'demo') {
        setVouchers((prev) => [newVoucher, ...prev]);
        showToast(`Voucher ${voucherNo} posted (Dr = Cr Rs. ${newVoucher.totalDebit.toLocaleString('en-IN')}).`);
        return newVoucher;
      }

      try {
        const nowTs = serverTimestamp();
        const { id: _id, ...vData } = newVoucher;
        await setDoc(
          tDoc('vouchers', id),
          stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs })
        );
        showToast(`Voucher ${voucherNo} posted to cloud ledger.`);
        return newVoucher;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `vouchers/${id}`);
      }
    },
    [activeBusinessUnit, mode, showToast]
  );

  const voidVoucher = useCallback(
    async (voucherId: string) => {
      const target = vouchers.find((v) => v.id === voucherId);
      if (!target || target.status === 'void') return;
      if (mode === 'demo') {
        setVouchers((prev) => prev.map((v) => (v.id === voucherId ? { ...v, status: 'void' } : v)));
        showToast(`Voucher ${target.voucherNo} marked Void.`, 'warning');
        return;
      }
      try {
        await updateDoc(tDoc('vouchers', voucherId), {
          status: 'void',
          updatedAt: serverTimestamp(),
        });
        showToast(`Voucher ${target.voucherNo} voided in cloud ledger.`, 'warning');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `vouchers/${voucherId}`);
      }
    },
    [mode, showToast, vouchers]
  );

  // --- 100% KAROBAR MUTATIONS: EXPENSES, RETURNS & PAYROLL ---

  const addDailyExpense = useCallback(
    async (payload: NewDailyExpensePayload): Promise<DailyExpense> => {
      const amount = roundNpr(Number(payload.amount) || 0);
      if (amount <= 0) throw new Error('Expense amount must be greater than Rs. 0.');
      const expGl = glAccounts.find((g) => g.id === payload.glAccountId);
      if (!expGl) throw new Error('Select a valid Expense GL head.');
      const paidTo = payload.paidTo.trim();
      const category = payload.category.trim();
      if (!paidTo || !category) throw new Error('Expense category and Paid To payee are required.');

      const id = generateDocId('exp');
      const expenseNo = `EXP-2026-${Math.floor(110 + Math.random() * 880)}`;
      const expenseDate = payload.expenseDate || getTodayIso();

      const voucherDraft = buildExpenseAutoVoucher({
        expenseId: id,
        expenseNo,
        expenseDate,
        businessUnitId: payload.businessUnitId,
        category,
        glAccountId: expGl.id,
        paymentMode: payload.paymentMode,
        amount,
        paidTo,
        note: payload.note?.trim(),
        glAccounts,
        subledgers,
      });
      const autoVoucher = voucherDraft ? materializeAutoVoucher(voucherDraft) : null;

      const newExp: DailyExpense = {
        id,
        expenseNo,
        expenseDate,
        businessUnitId: payload.businessUnitId,
        category: category.slice(0, 80),
        glAccountId: expGl.id,
        glAccountName: expGl.name,
        paymentMode: payload.paymentMode,
        amount,
        paidTo: paidTo.slice(0, 120),
        referenceNo: payload.referenceNo?.trim().slice(0, 48) || '',
        note: payload.note?.trim().slice(0, 240) || '',
        voucherId: autoVoucher?.id || '',
      };

      if (mode === 'demo') {
        setExpenses((prev) => [newExp, ...prev]);
        if (autoVoucher) {
          setVouchers((prev) => [autoVoucher, ...prev]);
        }
        showToast(
          `Expense ${expenseNo} (Rs. ${amount.toLocaleString('en-IN')}) saved & Voucher ${autoVoucher?.voucherNo || ''} auto-posted.`
        );
        return newExp;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        const { id: _eid, ...expData } = newExp;
        batch.set(tDoc('expenses', id), stripUndefined({ ...expData, createdAt: nowTs }));
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(tDoc('vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
        }
        await batch.commit();
        showToast(`Expense ${expenseNo} synced & GL Voucher auto-posted.`);
        return newExp;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `expenses/${id}`);
      }
    },
    [glAccounts, mode, showToast, subledgers]
  );

  const createReturnNote = useCallback(
    async (payload: NewReturnNotePayload): Promise<ReturnNote> => {
      const party = sellers.find((s) => s.id === payload.partyId);
      const item = mandiRates.find((r) => r.gradeId === payload.gradeId);
      if (!party || !item) throw new Error('Select a valid Party and Product Item.');
      const qty = Math.max(1, Math.round(Number(payload.quantity) || 0));
      const unitRate = roundNpr(Math.max(1, Number(payload.unitRate) || item.ratePerBora));
      const subtotal = roundNpr(qty * unitRate);
      const vatRate = settings.defaultVatRate ?? 13;
      const vatAmount = payload.vatEnabled ? roundNpr((subtotal * vatRate) / 100) : 0;
      const totalAmount = roundNpr(subtotal + vatAmount);

      const id = generateDocId('ret');
      const noteNo = `${payload.noteType === 'sales_return' ? 'CN' : 'DN'}-2026-${Math.floor(100 + Math.random() * 890)}`;
      const noteDate = payload.noteDate || getTodayIso();

      const newNote: ReturnNote = {
        id,
        noteNo,
        noteType: payload.noteType,
        noteDate,
        businessUnitId: payload.businessUnitId,
        partyId: party.id,
        partyName: party.shopName,
        referenceInvoiceNo: payload.referenceInvoiceNo?.trim().slice(0, 48) || '',
        gradeId: item.gradeId,
        gradeName: item.gradeName,
        quantity: qty,
        unitRate,
        subtotal,
        vatAmount,
        totalAmount,
        reason: payload.reason.trim().slice(0, 240) || 'Goods returned',
      };

      const voucherDraft = buildReturnAutoVoucher({
        returnNote: newNote,
        party,
        glAccounts,
        subledgers,
      });
      const autoVoucher = voucherDraft ? materializeAutoVoucher(voucherDraft) : null;
      if (autoVoucher) {
        newNote.voucherId = autoVoucher.id;
      }

      // Compute stock adjustment
      const nextStockDelta = payload.noteType === 'sales_return' ? qty : -qty;
      const nextAvailable = Math.max(0, (item.availableBoras || 0) + nextStockDelta);

      // Update latest matching stock batch (or create return batch if none for sales return)
      let targetBatch = stockBatches.find((b) => b.gradeId === item.gradeId && b.status === 'active') ||
        stockBatches.find((b) => b.gradeId === item.gradeId);
      let updatedBatch: StockBatch | null = null;
      if (targetBatch) {
        const nextRem = Math.max(0, targetBatch.remainingBoras + nextStockDelta);
        updatedBatch = {
          ...targetBatch,
          remainingBoras: nextRem,
          status: nextRem > 0 ? 'active' : 'depleted',
        };
      }

      const nextCustomerUdhaar =
        payload.noteType === 'sales_return'
          ? Math.max(0, roundNpr(party.currentUdhaar - totalAmount))
          : party.currentUdhaar;

      if (mode === 'demo') {
        setReturnNotes((prev) => [newNote, ...prev]);
        if (updatedBatch) {
          setStockBatches((prev) => prev.map((b) => (b.id === updatedBatch!.id ? updatedBatch! : b)));
        }
        setMandiRates((prev) =>
          prev.map((r) => (r.gradeId === item.gradeId ? { ...r, availableBoras: nextAvailable } : r))
        );
        if (payload.noteType === 'sales_return') {
          setSellers((prev) =>
            prev.map((s) =>
              s.id === party.id
                ? { ...s, currentUdhaar: nextCustomerUdhaar, lastActivityDate: noteDate }
                : s
            )
          );
        }
        if (autoVoucher) {
          setVouchers((prev) => [autoVoucher, ...prev]);
        }
        showToast(
          `${payload.noteType === 'sales_return' ? 'Credit Note' : 'Debit Note'} ${noteNo} issued & stock + GL updated.`
        );
        return newNote;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        const { id: _rid, ...retData } = newNote;
        batch.set(tDoc('returnNotes', id), stripUndefined({ ...retData, createdAt: nowTs }));
        if (updatedBatch) {
          batch.update(tDoc('stockBatches', updatedBatch.id), {
            remainingBoras: updatedBatch.remainingBoras,
            status: updatedBatch.status,
            updatedAt: nowTs,
          });
        }
        batch.update(tDoc('mandiRates', item.gradeId), {
          availableBoras: nextAvailable,
          updatedAt: nowTs,
        });
        if (payload.noteType === 'sales_return') {
          batch.update(tDoc('sellers', party.id), {
            currentUdhaar: nextCustomerUdhaar,
            lastActivityDate: noteDate,
            updatedAt: nowTs,
          });
        }
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(tDoc('vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
        }
        await batch.commit();
        showToast(`${noteNo} saved & GL reversal auto-posted.`);
        return newNote;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `returnNotes/${id}`);
      }
    },
    [glAccounts, mandiRates, mode, sellers, settings.defaultVatRate, showToast, stockBatches, subledgers]
  );

  const addStaffMember = useCallback(
    async (payload: NewStaffMemberPayload): Promise<StaffMember> => {
      const name = payload.name.trim();
      const roleTitle = payload.role.trim();
      const phone = payload.phone.trim();
      const salary = Math.round(Number(payload.monthlySalary) || 0);
      if (!name || !roleTitle || phone.length < 6 || salary <= 0) {
        throw new Error('Staff name, role, valid phone, and monthly salary > Rs. 0 are required.');
      }

      const id = generateDocId('stf');
      const member: StaffMember = {
        id,
        name: name.slice(0, 100),
        role: roleTitle.slice(0, 80),
        phone: phone.slice(0, 24),
        businessUnitId: payload.businessUnitId,
        monthlySalary: salary,
        joinDate: payload.joinDate || getTodayIso(),
        address: payload.address?.trim().slice(0, 160) || '',
        notes: payload.notes?.trim().slice(0, 240) || '',
        status: 'active',
      };

      if (mode === 'demo') {
        setStaffMembers((prev) => [...prev, member].sort((a, b) => a.name.localeCompare(b.name)));
        showToast(`Staff member "${member.name}" added.`);
        return member;
      }

      try {
        const nowTs = serverTimestamp();
        const { id: _id, ...stfData } = member;
        await setDoc(tDoc('staffMembers', id), stripUndefined({ ...stfData, createdAt: nowTs, updatedAt: nowTs }));
        showToast(`Staff member "${member.name}" saved to cloud.`);
        return member;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `staffMembers/${id}`);
      }
    },
    [mode, showToast]
  );

  const toggleStaffStatus = useCallback(
    async (staffId: string) => {
      const target = staffMembers.find((s) => s.id === staffId);
      if (!target) return;
      const nextStatus: 'active' | 'inactive' = target.status === 'active' ? 'inactive' : 'active';
      if (mode === 'demo') {
        setStaffMembers((prev) => prev.map((s) => (s.id === staffId ? { ...s, status: nextStatus } : s)));
        showToast(`${target.name} marked ${nextStatus}.`);
        return;
      }
      try {
        await updateDoc(tDoc('staffMembers', staffId), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
        showToast(`${target.name} status updated.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `staffMembers/${staffId}`);
      }
    },
    [mode, showToast, staffMembers]
  );

  const recordPayrollPayment = useCallback(
    async (payload: NewPayrollPaymentPayload): Promise<PayrollEntry> => {
      const staff = staffMembers.find((s) => s.id === payload.staffId);
      if (!staff) throw new Error('Staff member not found.');

      const calc = calculatePayrollNetPayable(
        staff.monthlySalary,
        payload.workingDays,
        payload.presentDays,
        payload.bonusAdded,
        payload.advanceDeducted
      );
      if (calc.netPayable <= 0) {
        throw new Error('Net payable salary must be greater than Rs. 0.');
      }

      const id = generateDocId('pay');
      const paidDate = payload.paidDate || getTodayIso();

      const voucherDraft = buildPayrollAutoVoucher({
        payrollId: id,
        staffName: staff.name,
        monthKey: payload.monthKey,
        businessUnitId: staff.businessUnitId,
        netPayable: calc.netPayable,
        paymentMode: payload.paymentMode,
        paidDate,
        glAccounts,
        subledgers,
      });
      const autoVoucher = voucherDraft ? materializeAutoVoucher(voucherDraft) : null;

      const entry: PayrollEntry = {
        id,
        staffId: staff.id,
        staffName: staff.name,
        businessUnitId: staff.businessUnitId,
        monthKey: payload.monthKey,
        workingDays: Math.max(1, Math.min(31, Math.round(payload.workingDays))),
        presentDays: Math.max(0, Math.min(31, Number(payload.presentDays))),
        monthlySalary: staff.monthlySalary,
        advanceDeducted: Math.max(0, Math.round(payload.advanceDeducted || 0)),
        bonusAdded: Math.max(0, Math.round(payload.bonusAdded || 0)),
        netPayable: calc.netPayable,
        paymentMode: payload.paymentMode,
        paidDate,
        status: 'paid',
        note: payload.note?.trim().slice(0, 240) || '',
        voucherId: autoVoucher?.id || '',
      };

      if (mode === 'demo') {
        setPayrollEntries((prev) => [entry, ...prev]);
        if (autoVoucher) {
          setVouchers((prev) => [autoVoucher, ...prev]);
        }
        showToast(
          `Salary Rs. ${calc.netPayable.toLocaleString('en-IN')} paid to ${staff.name} & Voucher ${autoVoucher?.voucherNo || ''} auto-posted.`
        );
        return entry;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        const { id: _pid, ...payData } = entry;
        batch.set(tDoc('payrollEntries', id), stripUndefined({ ...payData, createdAt: nowTs }));
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(tDoc('vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
        }
        await batch.commit();
        showToast(`Salary paid to ${staff.name} & GL Voucher auto-posted.`);
        return entry;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `payrollEntries/${id}`);
      }
    },
    [glAccounts, mode, showToast, staffMembers, subledgers]
  );

  const appendAuditLog = useCallback(
    async (
      moduleName: string,
      action: AuditLogEntry['action'],
      summary: string,
      referenceNo?: string
    ) => {
      const id = generateDocId('aud');
      const createdAtIso = new Date().toISOString();
      const entry: AuditLogEntry = {
        id,
        actorEmail: (firebaseUser?.email || 'local-admin@vyaparkhata.erp').slice(0, 200),
        module: moduleName.slice(0, 64),
        action,
        referenceNo: (referenceNo || '').slice(0, 64),
        summary: summary.slice(0, 280),
        createdAtIso,
      };
      if (mode === 'demo') {
        setAuditLogs((prev) => [entry, ...prev].slice(0, 200));
        return;
      }
      try {
        const { id: _id, ...data } = entry;
        await setDoc(tDoc('auditLogs', id), stripUndefined({ ...data, createdAt: serverTimestamp() }));
      } catch {
        // non-blocking audit log write
      }
    },
    [firebaseUser?.email, mode]
  );

  const assertDateNotLocked = useCallback(
    (isoDate: string) => {
      const locked = findLockedFiscalYearForDate(isoDate, fiscalYears);
      if (locked) {
        throw new Error(
          `Period locked: ${locked.label} (${locked.startDate} to ${locked.endDate}) is locked against new entries.`
        );
      }
    },
    [fiscalYears]
  );

  const createFiscalYear = useCallback(
    async (payload: NewFiscalYearPayload): Promise<FiscalYearRecord> => {
      const label = payload.label.trim().slice(0, 48);
      if (label.length < 3) throw new Error('Fiscal year label is required.');
      if (!payload.startDate || !payload.endDate || payload.endDate <= payload.startDate) {
        throw new Error('End date must be after start date.');
      }
      const id = generateDocId('fy');
      const record: FiscalYearRecord = {
        id,
        label,
        startDate: payload.startDate,
        endDate: payload.endDate,
        status: 'open',
        notes: payload.notes?.trim().slice(0, 240) || '',
      };

      if (mode === 'demo') {
        setFiscalYears((prev) => [record, ...prev]);
        await appendAuditLog('Fiscal Years', 'create', `Created fiscal period ${label} (${payload.startDate} to ${payload.endDate})`, label);
        showToast(`Fiscal Year ${label} created.`);
        return record;
      }

      try {
        const { id: _id, ...data } = record;
        const nowTs = serverTimestamp();
        await setDoc(tDoc('fiscalYears', id), stripUndefined({ ...data, createdAt: nowTs, updatedAt: nowTs }));
        await appendAuditLog('Fiscal Years', 'create', `Created fiscal period ${label}`, label);
        showToast(`Fiscal Year ${label} created.`);
        return record;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `fiscalYears/${id}`);
      }
    },
    [appendAuditLog, mode, showToast]
  );

  const toggleFiscalYearLock = useCallback(
    async (fyId: string) => {
      const target = fiscalYears.find((f) => f.id === fyId);
      if (!target) return;
      const nextStatus: FiscalYearRecord['status'] = target.status === 'locked' ? 'open' : 'locked';
      const lockedAt = nextStatus === 'locked' ? new Date().toISOString() : '';

      if (mode === 'demo') {
        setFiscalYears((prev) =>
          prev.map((f) => (f.id === fyId ? { ...f, status: nextStatus, lockedAt } : f))
        );
        await appendAuditLog(
          'Fiscal Years',
          nextStatus === 'locked' ? 'lock' : 'unlock',
          `${nextStatus === 'locked' ? 'Locked' : 'Re-opened'} accounting period ${target.label}`,
          target.label
        );
        showToast(`${target.label} is now ${nextStatus === 'locked' ? 'LOCKED' : 'OPEN'}.`);
        return;
      }

      try {
        const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = target;
        await updateDoc(
          tDoc('fiscalYears', fyId),
          stripUndefined({ ...rest, status: nextStatus, lockedAt, updatedAt: serverTimestamp() })
        );
        await appendAuditLog(
          'Fiscal Years',
          nextStatus === 'locked' ? 'lock' : 'unlock',
          `${nextStatus === 'locked' ? 'Locked' : 'Re-opened'} accounting period ${target.label}`,
          target.label
        );
        showToast(`${target.label} is now ${nextStatus === 'locked' ? 'LOCKED' : 'OPEN'}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `fiscalYears/${fyId}`);
      }
    },
    [appendAuditLog, fiscalYears, mode, showToast]
  );

  const exportFullDatabaseBackup = useCallback(
    async (notes?: string): Promise<BackupSnapshot> => {
      const exportedAt = new Date().toISOString();
      const backupPayload: Record<string, unknown> = {
        settings,
        suppliers,
        shipments,
        stockBatches,
        spoilageLogs,
        mandiRates,
        sellers,
        orders,
        ledgerEntries,
        glAccounts,
        subledgers,
        vouchers,
        expenses,
        returnNotes,
        staffMembers,
        payrollEntries,
        fiscalYears,
        quotations,
        cheques,
        warehouses,
        stockTransfers,
        fixedAssets,
        auditLogs,
      };
      const { envelope, metadata } = createFullBackupEnvelope(
        settings.firmName,
        backupPayload,
        exportedAt
      );

      // Trigger downloadable JSON file in browser
      const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `vyaparkhata-backup-${exportedAt.slice(0, 10)}-${metadata.checksum.slice(0, 4)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);

      const id = generateDocId('bkp');
      const snap: BackupSnapshot = {
        id,
        backupCode: metadata.backupCode,
        createdByEmail: (firebaseUser?.email || 'local-admin@vyaparkhata.erp').slice(0, 200),
        totalTables: metadata.totalTables,
        totalRecords: metadata.totalRecords,
        checksum: metadata.checksum,
        notes: (notes?.trim() || metadata.notes || '').slice(0, 240),
        createdAtIso: exportedAt,
      };

      if (mode === 'demo') {
        setBackupSnapshots((prev) => [snap, ...prev]);
        await appendAuditLog('Backup & Restore', 'backup', `Exported full backup ${snap.backupCode} (${snap.totalRecords} records, checksum ${snap.checksum})`, snap.backupCode);
        showToast(`Full JSON Backup ${snap.backupCode} downloaded (${snap.totalRecords} records).`);
        return snap;
      }

      try {
        const { id: _id, ...data } = snap;
        await setDoc(tDoc('backupSnapshots', id), stripUndefined({ ...data, createdAt: serverTimestamp() }));
        await appendAuditLog('Backup & Restore', 'backup', `Exported full backup ${snap.backupCode} (${snap.totalRecords} records)`, snap.backupCode);
        showToast(`Full JSON Backup ${snap.backupCode} downloaded & logged to Cloud.`);
        return snap;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `backupSnapshots/${id}`);
      }
    },
    [
      appendAuditLog,
      auditLogs,
      cheques,
      expenses,
      firebaseUser?.email,
      fiscalYears,
      fixedAssets,
      glAccounts,
      ledgerEntries,
      mandiRates,
      mode,
      orders,
      payrollEntries,
      quotations,
      returnNotes,
      sellers,
      settings,
      shipments,
      showToast,
      spoilageLogs,
      staffMembers,
      stockBatches,
      stockTransfers,
      subledgers,
      suppliers,
      vouchers,
      warehouses,
    ]
  );

  const restoreDatabaseBackup = useCallback(
    async (rawJsonText: string): Promise<{ restoredRecords: number }> => {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawJsonText);
      } catch {
        throw new Error('Selected file is not valid JSON.');
      }

      const check = validateBackupEnvelope(parsedJson);
      if (!check.valid || !check.envelope) {
        throw new Error(check.error || 'Backup verification failed.');
      }

      const d = check.envelope.data as Partial<SeedDataset>;

      if (mode === 'demo') {
        if (d.settings) setSettings(d.settings);
        if (Array.isArray(d.suppliers)) setSuppliers(d.suppliers);
        if (Array.isArray(d.shipments)) setShipments(d.shipments);
        if (Array.isArray(d.stockBatches)) setStockBatches(d.stockBatches);
        if (Array.isArray(d.spoilageLogs)) setSpoilageLogs(d.spoilageLogs);
        if (Array.isArray(d.mandiRates)) setMandiRates(d.mandiRates);
        if (Array.isArray(d.sellers)) setSellers(d.sellers);
        if (Array.isArray(d.orders)) setOrders(d.orders);
        if (Array.isArray(d.ledgerEntries)) setLedgerEntries(d.ledgerEntries);
        if (Array.isArray(d.glAccounts) && d.glAccounts.length > 0) setGlAccounts(d.glAccounts);
        if (Array.isArray(d.subledgers)) setSubledgers(d.subledgers);
        if (Array.isArray(d.vouchers)) setVouchers(d.vouchers);
        if (Array.isArray(d.expenses)) setExpenses(d.expenses);
        if (Array.isArray(d.returnNotes)) setReturnNotes(d.returnNotes);
        if (Array.isArray(d.staffMembers)) setStaffMembers(d.staffMembers);
        if (Array.isArray(d.payrollEntries)) setPayrollEntries(d.payrollEntries);
        if (Array.isArray(d.fiscalYears) && d.fiscalYears.length > 0) setFiscalYears(d.fiscalYears);
        if (Array.isArray(d.quotations)) setQuotations(d.quotations);
        if (Array.isArray(d.cheques)) setCheques(d.cheques);
        if (Array.isArray(d.warehouses)) setWarehouses(d.warehouses);
        if (Array.isArray(d.stockTransfers)) setStockTransfers(d.stockTransfers);
        if (Array.isArray(d.fixedAssets)) setFixedAssets(d.fixedAssets);
        await appendAuditLog(
          'Backup & Restore',
          'restore',
          `Restored verified backup (${check.envelope.totalRecords} records, checksum ${check.envelope.checksum})`,
          check.envelope.checksum
        );
        showToast(`Backup restored cleanly (${check.envelope.totalRecords} records verified).`);
        return { restoredRecords: check.envelope.totalRecords };
      }

      if (role !== 'admin') {
        throw new Error('Only Admin can restore a Cloud database backup.');
      }

      const collectionOrder: { key: keyof SeedDataset; col: string; hasUpdatedAt: boolean }[] = [
        { key: 'glAccounts', col: 'glAccounts', hasUpdatedAt: true },
        { key: 'suppliers', col: 'suppliers', hasUpdatedAt: false },
        { key: 'mandiRates', col: 'mandiRates', hasUpdatedAt: true },
        { key: 'sellers', col: 'sellers', hasUpdatedAt: true },
        { key: 'subledgers', col: 'subledgers', hasUpdatedAt: true },
        { key: 'warehouses', col: 'warehouses', hasUpdatedAt: true },
        { key: 'fiscalYears', col: 'fiscalYears', hasUpdatedAt: true },
        { key: 'shipments', col: 'shipments', hasUpdatedAt: false },
        { key: 'stockBatches', col: 'stockBatches', hasUpdatedAt: true },
        { key: 'spoilageLogs', col: 'spoilageLogs', hasUpdatedAt: false },
        { key: 'orders', col: 'orders', hasUpdatedAt: true },
        { key: 'ledgerEntries', col: 'ledgerEntries', hasUpdatedAt: false },
        { key: 'vouchers', col: 'vouchers', hasUpdatedAt: true },
        { key: 'expenses', col: 'expenses', hasUpdatedAt: false },
        { key: 'returnNotes', col: 'returnNotes', hasUpdatedAt: false },
        { key: 'staffMembers', col: 'staffMembers', hasUpdatedAt: true },
        { key: 'payrollEntries', col: 'payrollEntries', hasUpdatedAt: false },
        { key: 'quotations', col: 'quotations', hasUpdatedAt: true },
        { key: 'cheques', col: 'cheques', hasUpdatedAt: true },
        { key: 'stockTransfers', col: 'stockTransfers', hasUpdatedAt: true },
        { key: 'fixedAssets', col: 'fixedAssets', hasUpdatedAt: true },
      ];

      try {
        const nowTs = serverTimestamp();
        const writes: { col: string; id: string; payload: Record<string, unknown> }[] = [];
        for (const item of collectionOrder) {
          const rows = d[item.key];
          if (!Array.isArray(rows)) continue;
          for (const row of rows as unknown as Record<string, unknown>[]) {
            const docId = typeof row.id === 'string' && row.id.length > 0 ? row.id : generateDocId('rst');
            const { id: _id, createdAt: _c, updatedAt: _u, ...cleanFields } = row;
            const payload =
              item.col === 'mandiRates'
                ? stripUndefined({ ...cleanFields, updatedAt: nowTs })
                : item.hasUpdatedAt
                  ? stripUndefined({ ...cleanFields, createdAt: nowTs, updatedAt: nowTs })
                  : stripUndefined({ ...cleanFields, createdAt: nowTs });
            writes.push({ col: item.col, id: docId, payload });
          }
        }

        for (let i = 0; i < writes.length; i += 350) {
          const batch = writeBatch(db);
          for (const w of writes.slice(i, i + 350)) {
            batch.set(tDoc(w.col, w.id), w.payload);
          }
          await batch.commit();
        }

        await appendAuditLog(
          'Backup & Restore',
          'restore',
          `Restored ${writes.length} records to Cloud Firestore (checksum ${check.envelope.checksum})`,
          check.envelope.checksum
        );
        showToast(`Cloud Database restored cleanly (${writes.length} records).`);
        return { restoredRecords: writes.length };
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'backup-restore');
      }
    },
    [appendAuditLog, mode, role, showToast]
  );

  const createQuotation = useCallback(
    async (payload: NewQuotationPayload): Promise<QuotationRecord> => {
      assertDateNotLocked(payload.issueDate);
      const party = sellers.find((s) => s.id === payload.partyId);
      if (!party) throw new Error('Select a valid party first.');
      if (!payload.lineItems.length) throw new Error('Add at least one item line.');

      const enrichedLines: OrderLineItem[] = payload.lineItems.slice(0, 15).map((li) => {
        const rate = mandiRates.find((r) => r.gradeId === li.gradeId);
        const qty = Math.max(1, Number(li.qty) || 1);
        const unitRate = Math.max(1, Number(li.unitRate) || rate?.ratePerBora || 1);
        const discount = Math.max(0, Number(li.discount) || 0);
        return {
          gradeId: li.gradeId,
          gradeName: rate?.gradeName || li.gradeId,
          qty,
          piecesPerUnit: rate?.piecesPerBora || 1,
          unitRate,
          discount,
          lineTotal: Math.max(0, roundNpr(qty * unitRate - discount)),
        };
      });

      const totals = computeQuotationTotals(enrichedLines, payload.vatEnabled, settings.defaultVatRate ?? 13);
      const id = generateDocId(payload.docType === 'quotation' ? 'qtn' : 'po');
      const prefix = payload.docType === 'quotation' ? 'QTN' : 'PO';
      const docNo = `${prefix}-2026-${Math.floor(100 + Math.random() * 899)}`;

      const record: QuotationRecord = {
        id,
        docNo,
        docType: payload.docType,
        businessUnitId: payload.businessUnitId || 'wholesale',
        partyId: party.id,
        partyName: party.shopName,
        issueDate: payload.issueDate || getTodayIso(),
        validUntil: payload.validUntil || addDaysIso(payload.issueDate || getTodayIso(), 15),
        lineItems: enrichedLines,
        subtotal: totals.subtotal,
        vatEnabled: payload.vatEnabled,
        vatAmount: totals.vatAmount,
        totalAmount: totals.totalAmount,
        status: 'sent',
        convertedRefNo: '',
        notes: payload.notes?.trim().slice(0, 240) || '',
      };

      if (mode === 'demo') {
        setQuotations((prev) => [record, ...prev]);
        await appendAuditLog(
          'Quotations & POs',
          'create',
          `Created ${payload.docType === 'quotation' ? 'Quotation' : 'Purchase Order'} ${docNo} for ${party.shopName} (Rs. ${totals.totalAmount.toLocaleString('en-IN')})`,
          docNo
        );
        showToast(`${docNo} created for ${party.shopName}.`);
        return record;
      }

      try {
        const { id: _id, ...data } = record;
        const nowTs = serverTimestamp();
        await setDoc(tDoc('quotations', id), stripUndefined({ ...data, createdAt: nowTs, updatedAt: nowTs }));
        await appendAuditLog('Quotations & POs', 'create', `Created ${docNo} for ${party.shopName}`, docNo);
        showToast(`${docNo} saved to Cloud.`);
        return record;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `quotations/${id}`);
      }
    },
    [appendAuditLog, assertDateNotLocked, mandiRates, mode, sellers, settings.defaultVatRate, showToast]
  );

  const updateQuotationStatus = useCallback(
    async (quoteId: string, status: QuotationRecord['status']) => {
      const target = quotations.find((q) => q.id === quoteId);
      if (!target) return;
      if (mode === 'demo') {
        setQuotations((prev) => prev.map((q) => (q.id === quoteId ? { ...q, status } : q)));
        await appendAuditLog('Quotations & POs', 'update', `Updated ${target.docNo} status to ${status}`, target.docNo);
        showToast(`${target.docNo} marked as ${status}.`);
        return;
      }
      try {
        const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = target;
        await updateDoc(tDoc('quotations', quoteId), stripUndefined({ ...rest, status, updatedAt: serverTimestamp() }));
        await appendAuditLog('Quotations & POs', 'update', `Updated ${target.docNo} status to ${status}`, target.docNo);
        showToast(`${target.docNo} marked as ${status}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `quotations/${quoteId}`);
      }
    },
    [appendAuditLog, mode, quotations, showToast]
  );

  const convertQuotationToSalesBill = useCallback(
    async (quoteId: string, nagadPaid: number): Promise<Order> => {
      const qtn = quotations.find((q) => q.id === quoteId);
      if (!qtn) throw new Error('Quotation not found.');
      if (qtn.status === 'converted') throw new Error('Quotation is already converted to a Sales Bill.');

      const bill = await createBulkBill({
        businessUnitId: qtn.businessUnitId,
        sellerId: qtn.partyId,
        lineItems: qtn.lineItems.map((l) => ({
          gradeId: l.gradeId,
          gradeName: l.gradeName,
          piecesPerUnit: l.piecesPerUnit,
          qty: l.qty,
          unitRate: l.unitRate,
          discount: l.discount,
        })),
        vatEnabled: qtn.vatEnabled,
        vatRate: settings.defaultVatRate ?? 13,
        nagadPaid,
        deliveryMode: 'godown_pickup',
        note: `Converted from ${qtn.docNo}${qtn.notes ? ` · ${qtn.notes}` : ''}`.slice(0, 240),
      });

      if (mode === 'demo') {
        setQuotations((prev) =>
          prev.map((q) =>
            q.id === quoteId ? { ...q, status: 'converted', convertedRefNo: bill.invoiceNo } : q
          )
        );
      } else {
        const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = qtn;
        await updateDoc(
          tDoc('quotations', quoteId),
          stripUndefined({
            ...rest,
            status: 'converted',
            convertedRefNo: bill.invoiceNo,
            updatedAt: serverTimestamp(),
          })
        );
      }
      await appendAuditLog(
        'Quotations & POs',
        'convert',
        `Converted ${qtn.docNo} into Sales Bill ${bill.invoiceNo}`,
        bill.invoiceNo
      );
      return bill;
    },
    [appendAuditLog, createBulkBill, mode, quotations, settings.defaultVatRate]
  );

  const addCheque = useCallback(
    async (payload: NewChequePayload): Promise<ChequeRecord> => {
      assertDateNotLocked(payload.chequeDate);
      const party = sellers.find((s) => s.id === payload.partyId);
      if (!party) throw new Error('Select a valid party.');
      if (!payload.chequeNo.trim() || !payload.bankName.trim() || payload.amount <= 0) {
        throw new Error('Cheque number, bank name, and positive amount are required.');
      }

      const id = generateDocId('chq');
      const record: ChequeRecord = {
        id,
        chequeNo: payload.chequeNo.trim().slice(0, 40),
        direction: payload.direction,
        businessUnitId: payload.businessUnitId || 'wholesale',
        partyId: party.id,
        partyName: party.shopName,
        bankName: payload.bankName.trim().slice(0, 100),
        chequeDate: payload.chequeDate,
        amount: roundNpr(payload.amount),
        status: 'pending',
        referenceNo: payload.referenceNo?.trim().slice(0, 48) || '',
        voucherId: '',
        notes: payload.notes?.trim().slice(0, 240) || '',
      };

      if (mode === 'demo') {
        setCheques((prev) => [record, ...prev]);
        await appendAuditLog(
          'Cheques & PDC',
          'create',
          `Recorded ${record.direction} cheque ${record.chequeNo} (${record.bankName}) Rs. ${record.amount.toLocaleString('en-IN')}`,
          record.chequeNo
        );
        showToast(`Cheque ${record.chequeNo} added to PDC Register.`);
        return record;
      }

      try {
        const { id: _id, ...data } = record;
        const nowTs = serverTimestamp();
        await setDoc(tDoc('cheques', id), stripUndefined({ ...data, createdAt: nowTs, updatedAt: nowTs }));
        await appendAuditLog('Cheques & PDC', 'create', `Recorded cheque ${record.chequeNo} (${record.bankName})`, record.chequeNo);
        showToast(`Cheque ${record.chequeNo} saved to Cloud.`);
        return record;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `cheques/${id}`);
      }
    },
    [appendAuditLog, assertDateNotLocked, mode, sellers, showToast]
  );

  const updateChequeStatus = useCallback(
    async (chequeId: string, status: ChequeRecord['status']) => {
      const target = cheques.find((c) => c.id === chequeId);
      if (!target) return;

      let autoVoucher: Voucher | null = null;
      if (status === 'cleared' && target.status !== 'cleared') {
        const bankGl = glAccounts.find((g) => g.code === '1010') || glAccounts.find((g) => g.code === '1001');
        const partyGl =
          target.direction === 'received'
            ? glAccounts.find((g) => g.code === '1100')
            : glAccounts.find((g) => g.code === '2001');
        if (bankGl && partyGl) {
          const lines: VoucherLine[] =
            target.direction === 'received'
              ? [
                  {
                    glAccountId: bankGl.id,
                    glAccountCode: bankGl.code,
                    glAccountName: bankGl.name,
                    debit: target.amount,
                    credit: 0,
                    lineMemo: `Cheque ${target.chequeNo} cleared (${target.bankName})`,
                  },
                  {
                    glAccountId: partyGl.id,
                    glAccountCode: partyGl.code,
                    glAccountName: partyGl.name,
                    debit: 0,
                    credit: target.amount,
                    lineMemo: `Received from ${target.partyName}`,
                  },
                ]
              : [
                  {
                    glAccountId: partyGl.id,
                    glAccountCode: partyGl.code,
                    glAccountName: partyGl.name,
                    debit: target.amount,
                    credit: 0,
                    lineMemo: `Cheque ${target.chequeNo} paid to ${target.partyName}`,
                  },
                  {
                    glAccountId: bankGl.id,
                    glAccountCode: bankGl.code,
                    glAccountName: bankGl.name,
                    debit: 0,
                    credit: target.amount,
                    lineMemo: `Cleared via ${target.bankName}`,
                  },
                ];

          autoVoucher = materializeAutoVoucher({
            voucherType: target.direction === 'received' ? 'receipt' : 'payment',
            voucherDate: getTodayIso(),
            businessUnitId: target.businessUnitId,
            sourceType: target.direction === 'received' ? 'receipt' : 'supplier_payment',
            sourceId: target.id,
            narration: `Cheque ${target.chequeNo} (${target.bankName}) cleared — ${target.partyName}`,
            referenceNo: target.chequeNo,
            totalDebit: target.amount,
            totalCredit: target.amount,
            lines,
          });
        }
      }

      if (mode === 'demo') {
        setCheques((prev) =>
          prev.map((c) =>
            c.id === chequeId
              ? { ...c, status, voucherId: autoVoucher?.id || c.voucherId || '' }
              : c
          )
        );
        if (autoVoucher) {
          setVouchers((prev) => [autoVoucher!, ...prev]);
        }
        await appendAuditLog(
          'Cheques & PDC',
          'update',
          `Cheque ${target.chequeNo} marked ${status}${autoVoucher ? ` · Auto-posted ${autoVoucher.voucherNo}` : ''}`,
          target.chequeNo
        );
        showToast(
          autoVoucher
            ? `Cheque ${target.chequeNo} cleared & Bank Voucher ${autoVoucher.voucherNo} auto-posted.`
            : `Cheque ${target.chequeNo} updated to ${status}.`
        );
        return;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = target;
        batch.update(
          tDoc('cheques', chequeId),
          stripUndefined({
            ...rest,
            status,
            voucherId: autoVoucher?.id || target.voucherId || '',
            updatedAt: nowTs,
          })
        );
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(tDoc('vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
        }
        await batch.commit();
        await appendAuditLog('Cheques & PDC', 'update', `Cheque ${target.chequeNo} marked ${status}`, target.chequeNo);
        showToast(
          autoVoucher
            ? `Cheque ${target.chequeNo} cleared & GL Voucher auto-posted.`
            : `Cheque ${target.chequeNo} updated to ${status}.`
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `cheques/${chequeId}`);
      }
    },
    [appendAuditLog, cheques, glAccounts, mode, showToast]
  );

  const addWarehouse = useCallback(
    async (payload: NewWarehousePayload): Promise<WarehouseLocation> => {
      const code = payload.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-').slice(0, 32);
      if (code.length < 2 || !payload.name.trim()) {
        throw new Error('Godown code and name are required.');
      }
      const id = generateDocId('wh');
      const record: WarehouseLocation = {
        id,
        code,
        name: payload.name.trim().slice(0, 120),
        businessUnitId: payload.businessUnitId || 'wholesale',
        address: payload.address.trim().slice(0, 200) || 'Kathmandu, Nepal',
        managerName: payload.managerName.trim().slice(0, 100) || 'Admin',
        phone: payload.phone.trim().slice(0, 24) || '9800000000',
        capacityUnits: Math.max(1, Math.round(payload.capacityUnits || 1000)),
        status: 'active',
      };

      if (mode === 'demo') {
        setWarehouses((prev) => [...prev, record]);
        await appendAuditLog('Godowns & Transfers', 'create', `Added godown/store ${record.code} — ${record.name}`, record.code);
        showToast(`Warehouse ${record.name} added.`);
        return record;
      }

      try {
        const { id: _id, ...data } = record;
        const nowTs = serverTimestamp();
        await setDoc(tDoc('warehouses', id), stripUndefined({ ...data, createdAt: nowTs, updatedAt: nowTs }));
        await appendAuditLog('Godowns & Transfers', 'create', `Added godown ${record.code} — ${record.name}`, record.code);
        showToast(`Warehouse ${record.name} saved to Cloud.`);
        return record;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `warehouses/${id}`);
      }
    },
    [appendAuditLog, mode, showToast]
  );

  const toggleWarehouseStatus = useCallback(
    async (warehouseId: string) => {
      const target = warehouses.find((w) => w.id === warehouseId);
      if (!target) return;
      const nextStatus: WarehouseLocation['status'] = target.status === 'active' ? 'inactive' : 'active';
      if (mode === 'demo') {
        setWarehouses((prev) => prev.map((w) => (w.id === warehouseId ? { ...w, status: nextStatus } : w)));
        showToast(`${target.name} marked ${nextStatus}.`);
        return;
      }
      try {
        const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = target;
        await updateDoc(tDoc('warehouses', warehouseId), stripUndefined({ ...rest, status: nextStatus, updatedAt: serverTimestamp() }));
        showToast(`${target.name} marked ${nextStatus}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `warehouses/${warehouseId}`);
      }
    },
    [mode, showToast, warehouses]
  );

  const createStockTransfer = useCallback(
    async (payload: NewStockTransferPayload): Promise<StockTransfer> => {
      assertDateNotLocked(payload.transferDate);
      const fromWh = warehouses.find((w) => w.id === payload.fromWarehouseId);
      const toWh = warehouses.find((w) => w.id === payload.toWarehouseId);
      const item = mandiRates.find((r) => r.gradeId === payload.gradeId);
      if (!fromWh || !toWh) throw new Error('Select valid source and destination godowns.');
      if (fromWh.id === toWh.id) throw new Error('Source and destination godowns must be different.');
      if (!item) throw new Error('Select a valid catalog item.');
      if (payload.quantity <= 0) throw new Error('Transfer quantity must be greater than zero.');

      const id = generateDocId('trf');
      const transferNo = `TRF-2026-${Math.floor(100 + Math.random() * 899)}`;
      const record: StockTransfer = {
        id,
        transferNo,
        transferDate: payload.transferDate || getTodayIso(),
        fromWarehouseId: fromWh.id,
        fromWarehouseName: fromWh.name,
        toWarehouseId: toWh.id,
        toWarehouseName: toWh.name,
        gradeId: item.gradeId,
        gradeName: item.gradeName,
        quantity: Math.round(payload.quantity),
        driverInfo: payload.driverInfo?.trim().slice(0, 120) || '',
        status: 'in_transit',
        notes: payload.notes?.trim().slice(0, 240) || '',
      };

      if (mode === 'demo') {
        setStockTransfers((prev) => [record, ...prev]);
        await appendAuditLog(
          'Godowns & Transfers',
          'create',
          `Transfer ${transferNo}: ${record.quantity} ${item.gradeName} (${fromWh.name} → ${toWh.name})`,
          transferNo
        );
        showToast(`Transfer Slip ${transferNo} created.`);
        return record;
      }

      try {
        const { id: _id, ...data } = record;
        const nowTs = serverTimestamp();
        await setDoc(tDoc('stockTransfers', id), stripUndefined({ ...data, createdAt: nowTs, updatedAt: nowTs }));
        await appendAuditLog('Godowns & Transfers', 'create', `Created transfer ${transferNo}`, transferNo);
        showToast(`Transfer Slip ${transferNo} saved to Cloud.`);
        return record;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `stockTransfers/${id}`);
      }
    },
    [appendAuditLog, assertDateNotLocked, mandiRates, mode, showToast, warehouses]
  );

  const updateStockTransferStatus = useCallback(
    async (transferId: string, status: StockTransfer['status']) => {
      const target = stockTransfers.find((t) => t.id === transferId);
      if (!target) return;
      if (mode === 'demo') {
        setStockTransfers((prev) => prev.map((t) => (t.id === transferId ? { ...t, status } : t)));
        await appendAuditLog('Godowns & Transfers', 'update', `Transfer ${target.transferNo} marked ${status}`, target.transferNo);
        showToast(`Transfer ${target.transferNo} marked ${status}.`);
        return;
      }
      try {
        const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = target;
        await updateDoc(tDoc('stockTransfers', transferId), stripUndefined({ ...rest, status, updatedAt: serverTimestamp() }));
        await appendAuditLog('Godowns & Transfers', 'update', `Transfer ${target.transferNo} marked ${status}`, target.transferNo);
        showToast(`Transfer ${target.transferNo} marked ${status}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `stockTransfers/${transferId}`);
      }
    },
    [appendAuditLog, mode, showToast, stockTransfers]
  );

  const addFixedAsset = useCallback(
    async (payload: NewFixedAssetPayload): Promise<FixedAsset> => {
      assertDateNotLocked(payload.purchaseDate);
      const assetCode = payload.assetCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-').slice(0, 32);
      if (assetCode.length < 2 || !payload.name.trim() || payload.purchaseCost <= 0) {
        throw new Error('Asset code, name, and positive purchase cost are required.');
      }
      const id = generateDocId('ast');
      const record: FixedAsset = {
        id,
        assetCode,
        name: payload.name.trim().slice(0, 120),
        category: payload.category.trim().slice(0, 80) || 'Equipment',
        businessUnitId: payload.businessUnitId || 'wholesale',
        purchaseDate: payload.purchaseDate,
        purchaseCost: roundNpr(payload.purchaseCost),
        depreciationRatePct: Math.max(0, Math.min(100, Number(payload.depreciationRatePct) || 0)),
        salvageValue: Math.max(0, Math.min(roundNpr(payload.purchaseCost), roundNpr(payload.salvageValue || 0))),
        location: payload.location?.trim().slice(0, 120) || '',
        status: 'active',
        notes: payload.notes?.trim().slice(0, 240) || '',
      };

      if (mode === 'demo') {
        setFixedAssets((prev) => [...prev, record]);
        await appendAuditLog('Fixed Assets', 'create', `Registered asset ${record.assetCode} — ${record.name} (Rs. ${record.purchaseCost.toLocaleString('en-IN')})`, record.assetCode);
        showToast(`Fixed Asset ${record.name} registered.`);
        return record;
      }

      try {
        const { id: _id, ...data } = record;
        const nowTs = serverTimestamp();
        await setDoc(tDoc('fixedAssets', id), stripUndefined({ ...data, createdAt: nowTs, updatedAt: nowTs }));
        await appendAuditLog('Fixed Assets', 'create', `Registered asset ${record.assetCode} — ${record.name}`, record.assetCode);
        showToast(`Fixed Asset ${record.name} saved to Cloud.`);
        return record;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `fixedAssets/${id}`);
      }
    },
    [appendAuditLog, assertDateNotLocked, mode, showToast]
  );

  const toggleFixedAssetStatus = useCallback(
    async (assetId: string) => {
      const target = fixedAssets.find((a) => a.id === assetId);
      if (!target) return;
      const nextStatus: FixedAsset['status'] = target.status === 'active' ? 'disposed' : 'active';
      if (mode === 'demo') {
        setFixedAssets((prev) => prev.map((a) => (a.id === assetId ? { ...a, status: nextStatus } : a)));
        await appendAuditLog('Fixed Assets', 'update', `Asset ${target.assetCode} marked ${nextStatus}`, target.assetCode);
        showToast(`Asset ${target.name} marked ${nextStatus}.`);
        return;
      }
      try {
        const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = target;
        await updateDoc(tDoc('fixedAssets', assetId), stripUndefined({ ...rest, status: nextStatus, updatedAt: serverTimestamp() }));
        await appendAuditLog('Fixed Assets', 'update', `Asset ${target.assetCode} marked ${nextStatus}`, target.assetCode);
        showToast(`Asset ${target.name} marked ${nextStatus}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `fixedAssets/${assetId}`);
      }
    },
    [appendAuditLog, fixedAssets, mode, showToast]
  );

  const activeCompanyId = activeTenantCompanyId || 'default';
  const isReadOnlyMode = !licenseAccess.canWrite;

  // Merge local provisioned accounts for this company when running in demo/local preview mode
  const effectiveUserProfiles = useMemo<UserProfile[]>(() => {
    if (mode !== 'demo') return userProfiles;
    const companyAccounts = localAccounts.filter((a) => a.companyId === activeCompanyId);
    const byEmail = new Map<string, UserProfile>();
    for (const u of userProfiles) {
      if (!u.companyId || u.companyId === activeCompanyId || activeCompanyId === 'default') {
        byEmail.set(u.email.toLowerCase(), u);
      }
    }
    for (const acc of companyAccounts) {
      if (!byEmail.has(acc.email.toLowerCase())) {
        byEmail.set(acc.email.toLowerCase(), {
          uid: acc.uid,
          username: acc.username,
          displayName: acc.displayName,
          email: acc.email,
          phone: acc.phone || '',
          role: acc.role,
          companyId: acc.companyId,
          companyName: acc.companyName,
          approvalStatus: 'approved',
          approvedBy: acc.createdByRole === 'master_admin' ? 'Master Admin' : 'Corporate Admin',
          approvedAt: acc.createdAtIso,
        });
      }
    }
    return Array.from(byEmail.values());
  }, [activeCompanyId, localAccounts, mode, userProfiles]);

  const approvedUserCount = useMemo(
    () =>
      effectiveUserProfiles.filter(
        (u) => u.approvalStatus === 'approved' && u.role !== 'master_admin'
      ).length,
    [effectiveUserProfiles]
  );

  const seatStatus = useMemo<UserSeatCheckResult>(
    () => checkCompanyUserSeatLimit(approvedUserCount, activeLicense?.maxUsers ?? 50),
    [activeLicense?.maxUsers, approvedUserCount]
  );

  const effectiveSettings = useMemo<BusinessSettings>(() => {
    if (!activeCompany) return settings;
    return {
      ...settings,
      companyId: activeCompany.id,
      firmName: activeCompany.name || settings.firmName,
      tagline: activeCompany.tagline || settings.tagline,
      logoDataUrl: activeCompany.logoDataUrl ?? settings.logoDataUrl,
      panVatNo: activeCompany.panVatNo || settings.panVatNo,
      registrationNo: activeCompany.registrationNo || settings.registrationNo,
      companyEmail: activeCompany.email || settings.companyEmail,
      godownAddress: activeCompany.address || settings.godownAddress,
      adminWhatsapp: activeCompany.phone || settings.adminWhatsapp,
      invoiceFooter: activeCompany.invoiceFooter || settings.invoiceFooter,
      defaultVatRate:
        typeof activeCompany.defaultVatRate === 'number'
          ? activeCompany.defaultVatRate
          : settings.defaultVatRate,
      fiscalYearLabel: activeCompany.fiscalYearLabel || settings.fiscalYearLabel,
    };
  }, [activeCompany, settings]);

  const assertWritable = useCallback(() => {
    if (isReadOnlyMode) {
      const msg =
        licenseAccess.bannerMessage ||
        'License expired or suspended — Read-Only Mode active. Contact your Master Admin to renew.';
      showToast(msg, 'warning');
      throw new Error(msg);
    }
  }, [isReadOnlyMode, licenseAccess.bannerMessage, showToast]);

  const guardWrite = useCallback(
    <TArgs extends unknown[], TReturn>(fn: (...args: TArgs) => Promise<TReturn>) =>
      async (...args: TArgs): Promise<TReturn> => {
        assertWritable();
        return fn(...args);
      },
    [assertWritable]
  );

  const approveUserAccount = useCallback(
    async (targetUid: string, assignedRole: UserRole, sellerId?: string) => {
      assertWritable();
      if (!isCompanyAdminRole(role)) {
        throw new Error('Only Company Admin can approve user accounts.');
      }
      const target = effectiveUserProfiles.find((u) => u.uid === targetUid);
      if (!target) {
        throw new Error('User account not found.');
      }
      if (target.approvalStatus !== 'approved' && !seatStatus.allowed) {
        throw new Error(
          seatStatus.reason ||
            `User seat limit reached (${seatStatus.used}/${seatStatus.max}). Contact Master Admin to upgrade seats.`
        );
      }
      const safeAssignedRole: UserRole =
        assignedRole === 'master_admin' ? 'corporate_admin' : assignedRole;
      const approver = extractDisplayUsername(firebaseUser?.email) || 'admin';
      const approvedAt = new Date().toISOString();
      const linkedSeller = safeAssignedRole === 'seller' ? (sellerId || '').trim() : '';

      if (mode === 'demo') {
        setUserProfiles((prev) =>
          prev.map((u) =>
            u.uid === targetUid
              ? {
                  ...u,
                  role: safeAssignedRole,
                  approvalStatus: 'approved',
                  sellerId: linkedSeller,
                  approvedBy: approver,
                  approvedAt,
                }
              : u
          )
        );
        await appendAuditLog(
          'Users & Approvals',
          'update',
          `Approved user ${target.username || target.email} as ${safeAssignedRole.toUpperCase()}`,
          target.username || target.uid
        );
        showToast(`${target.displayName} approved as ${safeAssignedRole}.`);
        return;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        const { createdAt: _c, updatedAt: _u, ...rest } = target;
        batch.update(
          doc(db, 'users', targetUid),
          stripUndefined({
            ...rest,
            role: safeAssignedRole,
            companyId: target.companyId || activeCompanyId,
            companyName: target.companyName || activeCompany?.name || effectiveSettings.firmName,
            approvalStatus: 'approved',
            sellerId: linkedSeller,
            approvedBy: (firebaseUser?.email || 'admin').slice(0, 200),
            approvedAt,
            updatedAt: nowTs,
          })
        );

        const adminDocRef = doc(db, 'admins', targetUid);
        const adminSnap = await getDoc(adminDocRef);
        const isGrantingAdmin = safeAssignedRole === 'admin' || safeAssignedRole === 'corporate_admin';
        if (isGrantingAdmin && !adminSnap.exists() && activeCompanyId === 'default') {
          batch.set(adminDocRef, {
            uid: targetUid,
            email: target.email,
            createdAt: nowTs,
          });
        } else if (!isGrantingAdmin && adminSnap.exists() && !isBootstrappedAdminEmail(target.email, true)) {
          batch.delete(adminDocRef);
        }

        if (linkedSeller) {
          batch.update(tDoc('sellers', linkedSeller), {
            linkedUid: targetUid,
            updatedAt: nowTs,
          });
        }

        await batch.commit();
        await appendAuditLog(
          'Users & Approvals',
          'update',
          `Approved ${target.username || target.email} as ${safeAssignedRole.toUpperCase()}`,
          target.username || targetUid
        );
        showToast(`${target.displayName} approved and access granted.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
      }
    },
    [
      activeCompany?.name,
      activeCompanyId,
      appendAuditLog,
      assertWritable,
      effectiveSettings.firmName,
      effectiveUserProfiles,
      firebaseUser?.email,
      mode,
      role,
      seatStatus.allowed,
      seatStatus.used,
      seatStatus.max,
      seatStatus.reason,
      showToast,
      tDoc,
    ]
  );

  const rejectUserAccount = useCallback(
    async (targetUid: string) => {
      assertWritable();
      if (!isCompanyAdminRole(role)) {
        throw new Error('Only Company Admin can reject or revoke user accounts.');
      }
      const target = effectiveUserProfiles.find((u) => u.uid === targetUid);
      if (!target) return;
      if (isBootstrappedAdminEmail(target.email, true) || target.uid === firebaseUser?.uid) {
        throw new Error('Primary Admin account cannot be revoked.');
      }

      if (mode === 'demo') {
        setUserProfiles((prev) =>
          prev.map((u) =>
            u.uid === targetUid
              ? { ...u, role: 'seller', approvalStatus: 'rejected', sellerId: '' }
              : u
          )
        );
        await appendAuditLog(
          'Users & Approvals',
          'update',
          `Revoked / rejected access for ${target.username || target.email}`,
          target.username || target.uid
        );
        showToast(`Access rejected / revoked for ${target.displayName}.`, 'warning');
        return;
      }

      try {
        const batch = writeBatch(db);
        const nowTs = serverTimestamp();
        const { createdAt: _c, updatedAt: _u, ...rest } = target;
        batch.update(
          doc(db, 'users', targetUid),
          stripUndefined({
            ...rest,
            role: 'seller',
            approvalStatus: 'rejected',
            sellerId: '',
            updatedAt: nowTs,
          })
        );
        const adminDocRef = doc(db, 'admins', targetUid);
        const adminSnap = await getDoc(adminDocRef);
        if (adminSnap.exists()) {
          batch.delete(adminDocRef);
        }
        await batch.commit();
        await appendAuditLog(
          'Users & Approvals',
          'update',
          `Revoked / rejected access for ${target.username || target.email}`,
          target.username || targetUid
        );
        showToast(`Access declined for ${target.displayName}.`, 'warning');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
      }
    },
    [appendAuditLog, assertWritable, effectiveUserProfiles, firebaseUser?.uid, mode, role, showToast]
  );

  const createCompanyStaffUser = useCallback(
    async (payload: {
      displayName: string;
      identifier: string;
      password: string;
      phone?: string;
      role: 'staff' | 'seller';
    }) => {
      assertWritable();
      if (!isCompanyAdminRole(role)) {
        throw new Error('Only Company Admin can create staff accounts.');
      }
      if (!seatStatus.allowed) {
        throw new Error(
          seatStatus.reason ||
            `License user limit reached (${seatStatus.used}/${seatStatus.max} seats used). Contact Master Admin to increase max users.`
        );
      }
      const created = await provisionCompanyUser({
        companyId: activeCompanyId,
        companyName: activeCompany?.name || effectiveSettings.firmName,
        displayName: payload.displayName,
        identifier: payload.identifier,
        password: payload.password,
        phone: payload.phone,
        role: payload.role,
        createdByRole: 'corporate_admin',
      });
      await appendAuditLog(
        'Users & Approvals',
        'create',
        `Created ${payload.role} login @${created.username} for ${activeCompany?.name || effectiveSettings.firmName}`,
        created.username
      );
      showToast(`Account @${created.username} created and activated.`);
    },
    [
      activeCompany?.name,
      activeCompanyId,
      appendAuditLog,
      assertWritable,
      effectiveSettings.firmName,
      provisionCompanyUser,
      role,
      seatStatus.allowed,
      seatStatus.used,
      seatStatus.max,
      seatStatus.reason,
      showToast,
    ]
  );

  const createDemoPendingUser = useCallback(
    async (payload: { displayName: string; username: string; phone?: string; requestedNote?: string }) => {
      const normalized = normalizeLoginIdentifier(payload.username);
      if (!normalized.ok) {
        throw new Error(normalized.error || 'Invalid username.');
      }
      if (!payload.displayName.trim()) {
        throw new Error('Full name is required.');
      }
      if (effectiveUserProfiles.some((u) => u.email.toLowerCase() === normalized.email)) {
        throw new Error('This username already exists in the list.');
      }
      const newProfile: UserProfile = {
        uid: generateDocId('usr'),
        username: normalized.username,
        displayName: payload.displayName.trim().slice(0, 120),
        email: normalized.email,
        phone: (payload.phone || '').trim().slice(0, 24),
        role: 'seller',
        companyId: activeCompanyId,
        companyName: activeCompany?.name || effectiveSettings.firmName,
        approvalStatus: 'pending',
        requestedNote: (payload.requestedNote || '').trim().slice(0, 240),
        approvedBy: '',
        approvedAt: '',
        sellerId: '',
      };
      setUserProfiles((prev) => [newProfile, ...prev]);
      await appendAuditLog(
        'Users & Approvals',
        'create',
        `New signup request from ${newProfile.displayName} (@${newProfile.username}) awaiting Admin approval`,
        newProfile.username
      );
      showToast(`Pending signup request added for ${newProfile.displayName}.`, 'info');
    },
    [activeCompany?.name, activeCompanyId, appendAuditLog, effectiveSettings.firmName, effectiveUserProfiles, showToast]
  );

  const value: MandiStoreContextValue = {
    mode,
    authReady,
    loadingData,
    firebaseUser,
    role,
    approvalStatus,
    currentUserProfile,
    userProfiles: effectiveUserProfiles,
    portalView,
    setPortalView,
    activeSellerId,
    setActiveSellerId,
    activeBusinessUnit,
    setActiveBusinessUnit,
    businessUnits,
    signInWithGoogle,
    signInWithPassword,
    registerNewUser,
    approveUserAccount,
    rejectUserAccount,
    refreshApprovalStatus,
    createDemoPendingUser,
    startDemoMode,
    logout,
    resetDemoData,
    clearAllWorkspaceData: guardWrite(clearAllWorkspaceData),
    seedCloudWithSampleData: guardWrite(seedCloudWithSampleData),
    activeCompanyId,
    activeCompany,
    activeLicense,
    licenseAccess,
    isReadOnlyMode,
    seatStatus,
    createCompanyStaffUser,
    toast,
    showToast,
    settings: effectiveSettings,
    suppliers,
    shipments,
    stockBatches,
    spoilageLogs,
    mandiRates,
    sellers,
    orders,
    ledgerEntries,
    glAccounts,
    subledgers,
    vouchers,
    expenses,
    returnNotes,
    staffMembers,
    payrollEntries,
    auditLogs,
    fiscalYears,
    backupSnapshots,
    quotations,
    cheques,
    warehouses,
    stockTransfers,
    fixedAssets,
    logShipment: guardWrite(logShipment),
    recordSupplierPayment: guardWrite(recordSupplierPayment),
    addSupplier: guardWrite(addSupplier),
    logSpoilage: guardWrite(logSpoilage),
    updateMandiRate: guardWrite(updateMandiRate),
    createCatalogItem: guardWrite(createCatalogItem),
    createBulkBill: guardWrite(createBulkBill),
    approvePortalOrder: guardWrite(approvePortalOrder),
    updateOrderStatus: guardWrite(updateOrderStatus),
    placeSellerOrderRequest: guardWrite(placeSellerOrderRequest),
    recordCashJama: guardWrite(recordCashJama),
    addSeller: guardWrite(addSeller),
    toggleSellerStatus: guardWrite(toggleSellerStatus),
    saveBusinessSettings: guardWrite(saveBusinessSettings),
    createGLAccount: guardWrite(createGLAccount),
    toggleGLAccountStatus: guardWrite(toggleGLAccountStatus),
    createSubledger: guardWrite(createSubledger),
    toggleSubledgerStatus: guardWrite(toggleSubledgerStatus),
    postVoucher: guardWrite(postVoucher),
    voidVoucher: guardWrite(voidVoucher),
    addDailyExpense: guardWrite(addDailyExpense),
    createReturnNote: guardWrite(createReturnNote),
    addStaffMember: guardWrite(addStaffMember),
    toggleStaffStatus: guardWrite(toggleStaffStatus),
    recordPayrollPayment: guardWrite(recordPayrollPayment),
    createFiscalYear: guardWrite(createFiscalYear),
    toggleFiscalYearLock: guardWrite(toggleFiscalYearLock),
    exportFullDatabaseBackup,
    restoreDatabaseBackup: guardWrite(restoreDatabaseBackup),
    createQuotation: guardWrite(createQuotation),
    updateQuotationStatus: guardWrite(updateQuotationStatus),
    convertQuotationToSalesBill: guardWrite(convertQuotationToSalesBill),
    addCheque: guardWrite(addCheque),
    updateChequeStatus: guardWrite(updateChequeStatus),
    addWarehouse: guardWrite(addWarehouse),
    toggleWarehouseStatus: guardWrite(toggleWarehouseStatus),
    createStockTransfer: guardWrite(createStockTransfer),
    updateStockTransferStatus: guardWrite(updateStockTransferStatus),
    addFixedAsset: guardWrite(addFixedAsset),
    toggleFixedAssetStatus: guardWrite(toggleFixedAssetStatus),
  };

  return <MandiStoreContext.Provider value={value}>{children}</MandiStoreContext.Provider>;
};

export function useMandiStore() {
  const ctx = useContext(MandiStoreContext);
  if (!ctx) {
    throw new Error('useMandiStore must be used within MandiStoreProvider');
  }
  return ctx;
}
