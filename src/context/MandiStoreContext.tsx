import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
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
import { createSeedDataset, type SeedDataset } from '../data/seedData';
import type {
  BalanceSide,
  BusinessSettings,
  BusinessUnit,
  DailyExpense,
  DeliveryMode,
  GLAccount,
  GLGroup,
  LedgerEntry,
  MandiRate,
  Order,
  OrderStatus,
  PartyType,
  PayrollEntry,
  ReturnNote,
  Seller,
  Shipment,
  SpoilageLog,
  StaffMember,
  StockBatch,
  Subledger,
  SubledgerType,
  Supplier,
  UserRole,
  Voucher,
  VoucherLine,
  VoucherType,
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
import { handleFirestoreError, OperationType } from '../utils/firestoreError';

const DEMO_STORAGE_KEY = 'vyaparkhata_demo_workspace_v4';
const BOOTSTRAPPED_ADMIN_EMAIL = 'neersarraf@gmail.com';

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
  portalView: 'admin' | 'seller';
  setPortalView: (view: 'admin' | 'seller') => void;
  activeSellerId: string;
  setActiveSellerId: (sellerId: string) => void;
  activeBusinessUnit: string; // 'all' | unitId
  setActiveBusinessUnit: (unitId: string) => void;
  businessUnits: BusinessUnit[];
  signInWithGoogle: () => Promise<void>;
  startDemoMode: (initialPortal?: 'admin' | 'seller') => void;
  logout: () => Promise<void>;
  resetDemoData: () => void;
  seedCloudWithSampleData: () => Promise<void>;
  toast: ToastMessage | null;
  showToast: (text: string, tone?: ToastMessage['tone']) => void;
  // Collections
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
}

const MandiStoreContext = createContext<MandiStoreContextValue | null>(null);

function loadDemoFromStorage(): SeedDataset {
  const fresh = createSeedDataset();
  try {
    const raw = window.localStorage.getItem(DEMO_STORAGE_KEY);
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
          subledgers: Array.isArray(parsed.subledgers) && parsed.subledgers.length > 0 ? parsed.subledgers : fresh.subledgers,
          vouchers: Array.isArray(parsed.vouchers) && parsed.vouchers.length > 0 ? parsed.vouchers : fresh.vouchers,
          expenses: Array.isArray(parsed.expenses) ? parsed.expenses : fresh.expenses,
          returnNotes: Array.isArray(parsed.returnNotes) ? parsed.returnNotes : fresh.returnNotes,
          staffMembers: Array.isArray(parsed.staffMembers) ? parsed.staffMembers : fresh.staffMembers,
          payrollEntries: Array.isArray(parsed.payrollEntries) ? parsed.payrollEntries : fresh.payrollEntries,
        };
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return fresh;
}

export const MandiStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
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
  const [activeSellerId, setActiveSellerId] = useState<string>(initialDemo.sellers[0]?.id || 'sel-kalimati-1');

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
      };
      window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore storage quota
    }
  }, [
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
  ]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        setMode('cloud');
        setLoadingData(true);
        try {
          const isBootstrappedAdmin =
            user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL && user.emailVerified;

          let resolvedRole: UserRole = isBootstrappedAdmin ? 'admin' : 'seller';
          let linkedSellerId = '';

          if (!isBootstrappedAdmin) {
            try {
              const adminSnap = await getDoc(doc(db, 'admins', user.uid));
              if (adminSnap.exists()) {
                resolvedRole = 'admin';
              }
            } catch {
              // not an admin
            }
          }

          const userRef = doc(db, 'users', user.uid);
          const userSnap = await getDoc(userRef);
          if (userSnap.exists()) {
            const uData = userSnap.data();
            if (uData.role === 'admin' || isBootstrappedAdmin) {
              resolvedRole = 'admin';
            }
            if (typeof uData.sellerId === 'string') {
              linkedSellerId = uData.sellerId;
            }
          } else {
            await setDoc(
              userRef,
              stripUndefined({
                uid: user.uid,
                displayName: (user.displayName || user.email?.split('@')[0] || 'Vyapar User').slice(0, 120),
                email: (user.email || 'user@vyaparkhata.local').slice(0, 200),
                role: resolvedRole,
                sellerId: linkedSellerId,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          }

          setRole(resolvedRole);
          setPortalView(resolvedRole === 'admin' ? 'admin' : 'seller');
          if (linkedSellerId) {
            setActiveSellerId(linkedSellerId);
          }
        } catch (err) {
          console.error('Auth profile sync warning:', err);
        } finally {
          setLoadingData(false);
        }
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Attach live Firestore listeners ONLY when authenticated and role is resolved in cloud mode
  useEffect(() => {
    if (!authReady || loadingData || mode !== 'cloud' || !firebaseUser) return;

    const unsubscribers: (() => void)[] = [];
    const uid = firebaseUser.uid;
    const isAdminUser = role === 'admin';

    const mandiRatesQuery = isAdminUser
      ? query(collection(db, 'mandiRates'), limit(100))
      : query(collection(db, 'mandiRates'), where('isActive', '==', true), limit(100));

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
        doc(db, 'businessSettings', 'primary'),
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
          query(collection(db, 'suppliers'), limit(100)),
          (snap) => setSuppliers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Supplier, 'id'>) }))),
          (err) => handleFirestoreError(err, OperationType.LIST, 'suppliers')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'shipments'), limit(120)),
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
          query(collection(db, 'stockBatches'), limit(120)),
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
          query(collection(db, 'spoilageLogs'), limit(80)),
          (snap) => setSpoilageLogs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SpoilageLog, 'id'>) }))),
          (err) => handleFirestoreError(err, OperationType.LIST, 'spoilageLogs')
        )
      );
      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'sellers'), limit(120)),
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
          query(collection(db, 'orders'), limit(150)),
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
          query(collection(db, 'ledgerEntries'), limit(150)),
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
          query(collection(db, 'glAccounts'), limit(120)),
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
          query(collection(db, 'subledgers'), limit(150)),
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
          query(collection(db, 'vouchers'), limit(200)),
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
          query(collection(db, 'expenses'), limit(150)),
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
          query(collection(db, 'returnNotes'), limit(120)),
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
          query(collection(db, 'staffMembers'), limit(100)),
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
          query(collection(db, 'payrollEntries'), limit(150)),
          (snap) => {
            const rows = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<PayrollEntry, 'id'>) }))
              .sort((a, b) => b.paidDate.localeCompare(a.paidDate));
            setPayrollEntries(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'payrollEntries')
        )
      );
    } else {
      unsubscribers.push(
        onSnapshot(
          query(collection(db, 'sellers'), where('linkedUid', '==', uid), limit(10)),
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
          query(collection(db, 'orders'), where('sellerUid', '==', uid), limit(50)),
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
          query(collection(db, 'ledgerEntries'), where('sellerUid', '==', uid), limit(50)),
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
  }, [authReady, loadingData, mode, firebaseUser, role]);

  const signInWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Signed in to VyaparKhata Cloud');
    } catch (err) {
      console.error('Google Sign-In failed:', err);
      showToast('Sign-in was cancelled or blocked. You can also explore Demo mode.', 'warning');
    }
  }, [showToast]);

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
    const fresh = createSeedDataset();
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
    setActiveSellerId(fresh.sellers[0].id);
    setActiveBusinessUnit('all');
    showToast('Demo dataset reset to fresh multi-business ERP sample.');
  }, [showToast]);

  const seedCloudWithSampleData = useCallback(async () => {
    if (mode !== 'cloud' || role !== 'admin') return;
    const seed = createSeedDataset();
    try {
      const batch = writeBatch(db);
      const nowTs = serverTimestamp();

      batch.set(
        doc(db, 'businessSettings', 'primary'),
        stripUndefined({
          firmName: seed.settings.firmName,
          panVatNo: seed.settings.panVatNo,
          godownAddress: seed.settings.godownAddress,
          adminWhatsapp: seed.settings.adminWhatsapp,
          customDomain: seed.settings.customDomain,
          invoiceFooter: seed.settings.invoiceFooter,
          defaultVatRate: seed.settings.defaultVatRate,
          fiscalYearLabel: seed.settings.fiscalYearLabel,
          businessUnits: seed.settings.businessUnits,
          updatedAt: nowTs,
        })
      );

      for (const sup of seed.suppliers) {
        const { id, ...rest } = sup;
        batch.set(doc(db, 'suppliers', id), stripUndefined({ ...rest, createdAt: nowTs }));
      }
      for (const shp of seed.shipments) {
        const { id, ...rest } = shp;
        batch.set(doc(db, 'shipments', id), stripUndefined({ ...rest, createdAt: nowTs }));
      }
      for (const bat of seed.stockBatches) {
        const { id, ...rest } = bat;
        batch.set(doc(db, 'stockBatches', id), stripUndefined({ ...rest, createdAt: nowTs, updatedAt: nowTs }));
      }
      for (const spl of seed.spoilageLogs) {
        const { id, ...rest } = spl;
        batch.set(doc(db, 'spoilageLogs', id), stripUndefined({ ...rest, createdAt: nowTs }));
      }
      for (const r of seed.mandiRates) {
        const { id, ...rest } = r;
        batch.set(doc(db, 'mandiRates', id), stripUndefined({ ...rest, updatedAt: nowTs }));
      }
      for (const sel of seed.sellers) {
        const { id, ...rest } = sel;
        batch.set(doc(db, 'sellers', id), stripUndefined({ ...rest, createdAt: nowTs, updatedAt: nowTs }));
      }
      for (const ord of seed.orders) {
        const { id, ...rest } = ord;
        batch.set(doc(db, 'orders', id), stripUndefined({ ...rest, createdAt: nowTs, updatedAt: nowTs }));
      }
      for (const led of seed.ledgerEntries) {
        const { id, ...rest } = led;
        batch.set(doc(db, 'ledgerEntries', id), stripUndefined({ ...rest, createdAt: nowTs }));
      }
      for (const gl of seed.glAccounts) {
        const { id, ...rest } = gl;
        batch.set(doc(db, 'glAccounts', id), stripUndefined({ ...rest, createdAt: nowTs, updatedAt: nowTs }));
      }
      for (const sub of seed.subledgers) {
        const { id, ...rest } = sub;
        batch.set(doc(db, 'subledgers', id), stripUndefined({ ...rest, createdAt: nowTs, updatedAt: nowTs }));
      }
      for (const vch of seed.vouchers) {
        const { id, ...rest } = vch;
        batch.set(doc(db, 'vouchers', id), stripUndefined({ ...rest, createdAt: nowTs, updatedAt: nowTs }));
      }
      for (const exp of seed.expenses) {
        const { id, ...rest } = exp;
        batch.set(doc(db, 'expenses', id), stripUndefined({ ...rest, createdAt: nowTs }));
      }
      for (const rn of seed.returnNotes) {
        const { id, ...rest } = rn;
        batch.set(doc(db, 'returnNotes', id), stripUndefined({ ...rest, createdAt: nowTs }));
      }
      for (const stf of seed.staffMembers) {
        const { id, ...rest } = stf;
        batch.set(doc(db, 'staffMembers', id), stripUndefined({ ...rest, createdAt: nowTs, updatedAt: nowTs }));
      }
      for (const pay of seed.payrollEntries) {
        const { id, ...rest } = pay;
        batch.set(doc(db, 'payrollEntries', id), stripUndefined({ ...rest, createdAt: nowTs }));
      }

      await batch.commit();
      showToast('Complete multi-business ERP sample data synced to Firestore.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'batch-seed');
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
        await setDoc(doc(db, 'suppliers', id), stripUndefined({ ...payload, createdAt: serverTimestamp() }));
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
        batch.set(doc(db, 'shipments', shipmentId), stripUndefined({ ...shipmentData, createdAt: nowTs }));
        batch.set(
          doc(db, 'stockBatches', batchId),
          stripUndefined({ ...batchData, createdAt: nowTs, updatedAt: nowTs })
        );
        if (rateObj) {
          const nextAvail = (rateObj.availableBoras || 0) + payload.boras;
          batch.update(doc(db, 'mandiRates', rateObj.gradeId), {
            availableBoras: nextAvail,
            updatedAt: nowTs,
          });
        }
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(doc(db, 'vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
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
        batch.update(doc(db, 'shipments', shipmentId), {
          paidAmount: nextPaid,
          dueAmount: nextDue,
          paymentStatus: nextStatus,
        });
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(doc(db, 'vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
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
        batch.update(doc(db, 'stockBatches', batchId), {
          remainingBoras: newRemaining,
          spoiledBoras: newSpoiled,
          status: newStatus,
          updatedAt: nowTs,
        });
        batch.set(doc(db, 'spoilageLogs', logId), stripUndefined({ ...logData, createdAt: nowTs }));
        const rateObj = mandiRates.find((r) => r.gradeId === target.gradeId);
        if (rateObj) {
          batch.update(doc(db, 'mandiRates', rateObj.gradeId), {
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
        await updateDoc(doc(db, 'mandiRates', gradeId), {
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
        batch.set(doc(db, 'mandiRates', gradeId), stripUndefined({ ...rateData, updatedAt: nowTs }));
        if (openingBatch) {
          const { id: batchDocId, ...batchData } = openingBatch;
          batch.set(
            doc(db, 'stockBatches', batchDocId),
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
        batch.set(doc(db, 'orders', orderId), stripUndefined({ ...orderData, createdAt: nowTs, updatedAt: nowTs }));

        for (const [bId, upd] of allBatchUpdates.entries()) {
          batch.update(doc(db, 'stockBatches', bId), {
            remainingBoras: upd.newRemaining,
            status: upd.newStatus,
            updatedAt: nowTs,
          });
        }

        for (const [gId, decQty] of deductedByGrade.entries()) {
          const rObj = mandiRates.find((r) => r.gradeId === gId);
          if (rObj) {
            batch.update(doc(db, 'mandiRates', gId), {
              availableBoras: Math.max(0, (rObj.availableBoras || 0) - decQty),
              updatedAt: nowTs,
            });
          }
        }

        batch.update(doc(db, 'sellers', seller.id), {
          currentUdhaar: nextUdhaar,
          totalPurchases: nextPurchases,
          lastActivityDate: today,
          oldestDueDate: nextOldestDue,
          updatedAt: nowTs,
        });

        if (newLedgerEntry) {
          const { id: _lid, ...ledData } = newLedgerEntry;
          batch.set(doc(db, 'ledgerEntries', ledgerId), stripUndefined({ ...ledData, createdAt: nowTs }));
        }
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(doc(db, 'vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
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
        batch.update(doc(db, 'orders', orderId), stripUndefined({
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
          batch.update(doc(db, 'stockBatches', ded.batchId), {
            remainingBoras: ded.newRemaining,
            status: ded.newStatus,
            updatedAt: nowTs,
          });
        }
        if (rateObj) {
          batch.update(doc(db, 'mandiRates', rateObj.gradeId), {
            availableBoras: Math.max(0, (rateObj.availableBoras || 0) - fifo.allocatedBoras),
            updatedAt: nowTs,
          });
        }
        batch.update(doc(db, 'sellers', seller.id), {
          currentUdhaar: nextUdhaar,
          totalPurchases: nextPurchases,
          lastActivityDate: today,
          oldestDueDate: nextOldestDue,
          updatedAt: nowTs,
        });
        if (newLedgerEntry) {
          const { id: _lid, ...ledData } = newLedgerEntry;
          batch.set(doc(db, 'ledgerEntries', ledgerId), stripUndefined({ ...ledData, createdAt: nowTs }));
        }
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(doc(db, 'vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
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
        await updateDoc(doc(db, 'orders', orderId), {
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
        await setDoc(doc(db, 'orders', orderId), stripUndefined({ ...reqData, createdAt: nowTs, updatedAt: nowTs }));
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
        batch.set(doc(db, 'ledgerEntries', entryId), stripUndefined({ ...entryData, createdAt: nowTs }));
        batch.update(doc(db, 'sellers', seller.id), {
          currentUdhaar: nextUdhaar,
          lastActivityDate: today,
          oldestDueDate: nextUdhaar <= 0 ? '' : seller.oldestDueDate || '',
          updatedAt: nowTs,
        });
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(doc(db, 'vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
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
        batch.set(doc(db, 'sellers', id), stripUndefined({ ...sellerData, createdAt: nowTs, updatedAt: nowTs }));
        if (linkedSubledger) {
          const { id: _subId, ...subData } = linkedSubledger;
          batch.set(
            doc(db, 'subledgers', linkedSubledger.id),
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
        await updateDoc(doc(db, 'sellers', sellerId), {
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
          doc(db, 'businessSettings', 'primary'),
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
          doc(db, 'glAccounts', id),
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
        await updateDoc(doc(db, 'glAccounts', glId), {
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
          doc(db, 'subledgers', id),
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
        await updateDoc(doc(db, 'subledgers', subId), {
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
          doc(db, 'vouchers', id),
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
        await updateDoc(doc(db, 'vouchers', voucherId), {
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
        batch.set(doc(db, 'expenses', id), stripUndefined({ ...expData, createdAt: nowTs }));
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(doc(db, 'vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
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
        batch.set(doc(db, 'returnNotes', id), stripUndefined({ ...retData, createdAt: nowTs }));
        if (updatedBatch) {
          batch.update(doc(db, 'stockBatches', updatedBatch.id), {
            remainingBoras: updatedBatch.remainingBoras,
            status: updatedBatch.status,
            updatedAt: nowTs,
          });
        }
        batch.update(doc(db, 'mandiRates', item.gradeId), {
          availableBoras: nextAvailable,
          updatedAt: nowTs,
        });
        if (payload.noteType === 'sales_return') {
          batch.update(doc(db, 'sellers', party.id), {
            currentUdhaar: nextCustomerUdhaar,
            lastActivityDate: noteDate,
            updatedAt: nowTs,
          });
        }
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(doc(db, 'vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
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
        await setDoc(doc(db, 'staffMembers', id), stripUndefined({ ...stfData, createdAt: nowTs, updatedAt: nowTs }));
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
        await updateDoc(doc(db, 'staffMembers', staffId), {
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
        batch.set(doc(db, 'payrollEntries', id), stripUndefined({ ...payData, createdAt: nowTs }));
        if (autoVoucher) {
          const { id: vId, ...vData } = autoVoucher;
          batch.set(doc(db, 'vouchers', vId), stripUndefined({ ...vData, createdAt: nowTs, updatedAt: nowTs }));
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

  const value: MandiStoreContextValue = {
    mode,
    authReady,
    loadingData,
    firebaseUser,
    role,
    portalView,
    setPortalView,
    activeSellerId,
    setActiveSellerId,
    activeBusinessUnit,
    setActiveBusinessUnit,
    businessUnits,
    signInWithGoogle,
    startDemoMode,
    logout,
    resetDemoData,
    seedCloudWithSampleData,
    toast,
    showToast,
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
    logShipment,
    recordSupplierPayment,
    addSupplier,
    logSpoilage,
    updateMandiRate,
    createCatalogItem,
    createBulkBill,
    approvePortalOrder,
    updateOrderStatus,
    placeSellerOrderRequest,
    recordCashJama,
    addSeller,
    toggleSellerStatus,
    saveBusinessSettings,
    createGLAccount,
    toggleGLAccountStatus,
    createSubledger,
    toggleSubledgerStatus,
    postVoucher,
    voidVoucher,
    addDailyExpense,
    createReturnNote,
    addStaffMember,
    toggleStaffStatus,
    recordPayrollPayment,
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
