export type UserRole = 'admin' | 'seller';

export type PaymentStatus = 'nagad_paid' | 'partial' | 'udhaar' | 'unbilled';
export type PaymentMethod = 'cash' | 'credit' | 'mixed' | 'esewa' | 'khalti' | 'fonepay';
export type OrderStatus = 'pending_approval' | 'confirmed' | 'dispatched' | 'delivered' | 'cancelled';
export type DeliveryMode = 'godown_pickup' | 'local_delivery';

export type PartyType = 'customer' | 'supplier' | 'transporter' | 'agent';
export type GLGroup = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export type BalanceSide = 'debit' | 'credit';
export type SubledgerType =
  | 'customer'
  | 'supplier'
  | 'transporter'
  | 'bank'
  | 'godown'
  | 'expense'
  | 'staff'
  | 'other';
export type VoucherType = 'journal' | 'receipt' | 'payment' | 'contra' | 'sales' | 'purchase';
export type VoucherSourceType =
  | 'manual'
  | 'sales'
  | 'purchase'
  | 'expense'
  | 'return'
  | 'payroll'
  | 'receipt'
  | 'supplier_payment';

export type AdminTab =
  | 'overview'
  | 'procurement'
  | 'godown'
  | 'billing'
  | 'expenses'
  | 'returns'
  | 'khata'
  | 'payroll'
  | 'sellers'
  | 'gl'
  | 'subledgers'
  | 'vouchers'
  | 'reports'
  | 'settings';

export type SellerTab = 'rates' | 'orders' | 'khata';

export interface BusinessUnit {
  id: string; // e.g. 'wholesale', 'stationery'
  name: string;
  shortLabel: string;
  salesGlCode: string;
  purchaseGlCode: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  sellerId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Supplier {
  id: string;
  name: string;
  origin: string;
  phone: string;
  borderPoint?: string;
  createdAt?: unknown;
}

export interface Shipment {
  id: string;
  batchCode: string;
  businessUnitId?: string;
  supplierId?: string;
  supplierName: string;
  origin: string;
  truckNo: string;
  biltiNo: string;
  driverPhone?: string;
  gradeId: string;
  gradeName: string;
  boras: number;
  piecesPerBora: number;
  baseCost: number;
  freightBhada: number;
  customsBhansar: number;
  laborHamali: number;
  otherExpenses: number;
  vatEnabled?: boolean;
  vatAmount?: number;
  totalLandedCost: number;
  landedCostPerBora: number;
  paymentStatus?: 'paid' | 'partial' | 'credit';
  paidAmount?: number;
  dueAmount?: number;
  dueDate?: string; // YYYY-MM-DD
  autoVoucherId?: string;
  arrivalDate: string; // YYYY-MM-DD
  status: 'in_transit' | 'received';
  createdAt?: unknown;
}

export interface StockBatch {
  id: string;
  batchCode: string;
  businessUnitId?: string;
  shipmentId?: string;
  gradeId: string;
  gradeName: string;
  origin: string;
  initialBoras: number;
  remainingBoras: number;
  spoiledBoras: number;
  piecesPerBora: number;
  landedCostPerBora: number;
  arrivalDate: string; // YYYY-MM-DD
  status: 'active' | 'depleted';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SpoilageLog {
  id: string;
  batchId: string;
  batchCode: string;
  gradeName: string;
  borasLost: number;
  estimatedLossNpr: number;
  reason: string;
  createdAt?: unknown;
}

export interface MandiRate {
  id: string;
  gradeId: string;
  businessUnitId?: string;
  gradeName: string;
  nepalLabel: string;
  piecesPerBora: number;
  ratePerBora: number;
  ratePerGoti: number;
  availableBoras: number;
  reorderLevel?: number;
  isActive: boolean;
  updatedAt?: unknown;
}

export interface Seller {
  id: string;
  shopName: string;
  ownerName: string;
  whatsappPhone: string;
  marketArea: string;
  creditLimit: number;
  currentUdhaar: number;
  totalPurchases: number;
  lastActivityDate?: string;
  oldestDueDate?: string;
  linkedUid?: string;
  partyType?: PartyType;
  panVatNo?: string;
  paymentTermsDays?: number;
  subledgerId?: string;
  status: 'active' | 'hold';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderLineItem {
  gradeId: string;
  gradeName: string;
  qty: number;
  piecesPerUnit: number;
  unitRate: number;
  discount: number;
  lineTotal: number;
}

export interface Order {
  id: string;
  invoiceNo: string;
  businessUnitId?: string;
  sellerId: string;
  sellerUid?: string;
  sellerName: string;
  sellerPhone?: string;
  gradeId: string;
  gradeName: string;
  boras: number;
  piecesPerBora: number;
  ratePerBora: number;
  lineItems?: OrderLineItem[];
  subtotal?: number;
  discountAmount?: number;
  vatEnabled?: boolean;
  vatRate?: number;
  vatAmount?: number;
  totalAmount: number;
  nagadPaid: number;
  udhaarAdded: number;
  estimatedCost?: number;
  autoVoucherId?: string;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  orderStatus: OrderStatus;
  deliveryMode: DeliveryMode;
  note?: string;
  orderDate: string; // YYYY-MM-DD
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LedgerEntry {
  id: string;
  sellerId: string;
  sellerUid?: string;
  sellerName: string;
  entryType: 'bill_debit' | 'cash_jama';
  amount: number;
  paymentMethod: PaymentMethod;
  referenceNo: string;
  note?: string;
  balanceAfter: number;
  entryDate: string; // YYYY-MM-DD
  createdAt?: unknown;
}

export interface BusinessSettings {
  id: string;
  firmName: string;
  panVatNo?: string;
  godownAddress: string;
  adminWhatsapp: string;
  customDomain?: string;
  githubRepo?: string;
  invoiceFooter?: string;
  defaultVatRate?: number;
  fiscalYearLabel?: string;
  businessUnits?: BusinessUnit[];
  updatedAt?: unknown;
}

// --- PROFESSIONAL ACCOUNTING / ERP ENTITIES ---

export interface GLAccount {
  id: string;
  code: string; // e.g. 1001, 1100, 4001
  name: string;
  group: GLGroup;
  normalBalance: BalanceSide;
  openingBalance: number;
  openingSide: BalanceSide;
  isControlAccount: boolean;
  description?: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Subledger {
  id: string;
  code: string; // e.g. SUB-101
  name: string;
  glAccountId: string;
  glAccountCode: string;
  glAccountName: string;
  subledgerType: SubledgerType;
  partyId?: string;
  openingBalance: number;
  openingSide: BalanceSide;
  phone?: string;
  panVatNo?: string;
  notes?: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VoucherLine {
  glAccountId: string;
  glAccountCode: string;
  glAccountName: string;
  subledgerId?: string;
  subledgerName?: string;
  debit: number;
  credit: number;
  lineMemo?: string;
}

export interface Voucher {
  id: string;
  voucherNo: string;
  voucherType: VoucherType;
  voucherDate: string; // YYYY-MM-DD
  businessUnitId?: string;
  sourceType?: VoucherSourceType;
  sourceId?: string;
  narration: string;
  referenceNo?: string;
  totalDebit: number;
  totalCredit: number;
  lines: VoucherLine[];
  status: 'posted' | 'void';
  createdAt?: unknown;
  updatedAt?: unknown;
}

// --- 100% KAROBAR OPERATIONS: EXPENSES, RETURNS & PAYROLL ---

export interface DailyExpense {
  id: string;
  expenseNo: string;
  expenseDate: string; // YYYY-MM-DD
  businessUnitId: string;
  category: string;
  glAccountId: string;
  glAccountName: string;
  paymentMode: 'cash' | 'bank';
  amount: number;
  paidTo: string;
  referenceNo?: string;
  note?: string;
  voucherId?: string;
  createdAt?: unknown;
}

export interface ReturnNote {
  id: string;
  noteNo: string;
  noteType: 'sales_return' | 'purchase_return';
  noteDate: string; // YYYY-MM-DD
  businessUnitId: string;
  partyId: string;
  partyName: string;
  referenceInvoiceNo?: string;
  gradeId: string;
  gradeName: string;
  quantity: number;
  unitRate: number;
  subtotal: number;
  vatAmount: number;
  totalAmount: number;
  reason: string;
  voucherId?: string;
  createdAt?: unknown;
}

export interface StaffMember {
  id: string;
  name: string;
  role: string;
  phone: string;
  businessUnitId: string;
  monthlySalary: number;
  joinDate: string; // YYYY-MM-DD
  address?: string;
  notes?: string;
  status: 'active' | 'inactive';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PayrollEntry {
  id: string;
  staffId: string;
  staffName: string;
  businessUnitId: string;
  monthKey: string; // YYYY-MM
  workingDays: number;
  presentDays: number;
  monthlySalary: number;
  advanceDeducted: number;
  bonusAdded: number;
  netPayable: number;
  paymentMode: 'cash' | 'bank';
  paidDate: string; // YYYY-MM-DD
  status: 'paid' | 'pending';
  note?: string;
  voucherId?: string;
  createdAt?: unknown;
}
