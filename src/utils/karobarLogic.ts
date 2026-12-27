import type {
  BusinessUnit,
  GLAccount,
  MandiRate,
  Order,
  OrderLineItem,
  ReturnNote,
  Seller,
  Shipment,
  StockBatch,
  Subledger,
  Voucher,
  VoucherLine,
} from '../types';
import { roundNpr } from './accountingLogic';

export const DEFAULT_BUSINESS_UNITS: BusinessUnit[] = [
  {
    id: 'wholesale',
    name: 'Wholesale Trading',
    shortLabel: 'Wholesale',
    salesGlCode: '4001',
    purchaseGlCode: '5001',
  },
  {
    id: 'stationery',
    name: 'Stationery Shop',
    shortLabel: 'Stationery',
    salesGlCode: '4002',
    purchaseGlCode: '5005',
  },
];

export function inferBusinessUnitId(
  explicitUnitId?: string,
  labelOrName?: string
): string {
  if (explicitUnitId && explicitUnitId.trim()) return explicitUnitId.trim();
  const hay = (labelOrName || '').toLowerCase();
  if (
    hay.includes('stationery') ||
    hay.includes('paper') ||
    hay.includes('notebook') ||
    hay.includes('pen') ||
    hay.includes('book') ||
    hay.includes('stn-')
  ) {
    return 'stationery';
  }
  return 'wholesale';
}

export function getBusinessUnitLabel(
  unitId: string | undefined,
  units: BusinessUnit[] = DEFAULT_BUSINESS_UNITS
): string {
  if (!unitId || unitId === 'all') return 'All Karobar';
  if (unitId === 'shared') return 'Shared / Overhead';
  const match = units.find((u) => u.id === unitId);
  return match ? match.name : unitId;
}

export function isDateInRange(dateStr: string, fromDate?: string, toDate?: string): boolean {
  if (!dateStr) return true;
  if (fromDate && dateStr < fromDate) return false;
  if (toDate && dateStr > toDate) return false;
  return true;
}

// --- 1. MULTI-ITEM BILLING & OPTIONAL 13% NEPAL VAT CALCULATOR ---

export interface DraftLineItemInput {
  gradeId: string;
  gradeName: string;
  qty: number;
  piecesPerUnit: number;
  unitRate: number;
  discount?: number;
}

export interface MultiItemBillCalculation {
  lineItems: OrderLineItem[];
  totalQty: number;
  grossAmount: number;
  discountAmount: number;
  subtotal: number; // taxable amount after discount
  vatEnabled: boolean;
  vatRate: number;
  vatAmount: number;
  grandTotal: number;
}

export function calculateMultiItemBill(
  inputs: DraftLineItemInput[],
  vatEnabled: boolean,
  vatRate = 13
): MultiItemBillCalculation {
  let totalQty = 0;
  let grossAmount = 0;
  let discountAmount = 0;
  const lineItems: OrderLineItem[] = [];

  for (const item of inputs) {
    const qty = Math.max(0, Math.round(Number(item.qty) || 0));
    const unitRate = Math.max(0, roundNpr(Number(item.unitRate) || 0));
    const piecesPerUnit = Math.max(1, Math.round(Number(item.piecesPerUnit) || 1));
    if (qty <= 0 || unitRate <= 0) continue;

    const lineGross = roundNpr(qty * unitRate);
    const rawDisc = Math.max(0, roundNpr(Number(item.discount) || 0));
    const clampedDisc = Math.min(lineGross, rawDisc);
    const lineTotal = roundNpr(lineGross - clampedDisc);

    totalQty += qty;
    grossAmount = roundNpr(grossAmount + lineGross);
    discountAmount = roundNpr(discountAmount + clampedDisc);

    lineItems.push({
      gradeId: item.gradeId,
      gradeName: item.gradeName,
      qty,
      piecesPerUnit,
      unitRate,
      discount: clampedDisc,
      lineTotal,
    });
  }

  const subtotal = roundNpr(Math.max(0, grossAmount - discountAmount));
  const cleanVatRate = vatEnabled ? Math.max(0, Math.min(30, Number(vatRate) || 13)) : 0;
  const vatAmount = vatEnabled ? roundNpr((subtotal * cleanVatRate) / 100) : 0;
  const grandTotal = roundNpr(subtotal + vatAmount);

  return {
    lineItems,
    totalQty,
    grossAmount,
    discountAmount,
    subtotal,
    vatEnabled,
    vatRate: cleanVatRate,
    vatAmount,
    grandTotal,
  };
}

// --- 2. PRO-RATA PAYROLL CALCULATOR ---

export interface PayrollCalculation {
  dailyRate: number;
  proRataSalary: number;
  netPayable: number;
}

export function calculatePayrollNetPayable(
  monthlySalary: number,
  workingDays: number,
  presentDays: number,
  bonusAdded = 0,
  advanceDeducted = 0
): PayrollCalculation {
  const safeSalary = Math.max(0, Number(monthlySalary) || 0);
  const safeWorking = Math.max(1, Math.min(31, Math.round(Number(workingDays) || 26)));
  const safePresent = Math.max(0, Math.min(safeWorking, Number(presentDays) || 0));
  const safeBonus = Math.max(0, Number(bonusAdded) || 0);
  const safeAdvance = Math.max(0, Number(advanceDeducted) || 0);

  const dailyRate = roundNpr(safeSalary / safeWorking);
  const proRataSalary = Math.round((safeSalary * safePresent) / safeWorking);
  const netPayable = Math.max(0, Math.round(proRataSalary + safeBonus - safeAdvance));

  return { dailyRate, proRataSalary, netPayable };
}

// --- 3. DETERMINISTIC AUTO-POSTING DOUBLE-ENTRY GL VOUCHER BUILDERS ---

function findGl(glAccounts: GLAccount[], code: string, fallbackGroup?: GLAccount['group']): GLAccount | undefined {
  return (
    glAccounts.find((g) => g.code === code) ||
    (fallbackGroup ? glAccounts.find((g) => g.group === fallbackGroup) : undefined) ||
    glAccounts[0]
  );
}

function findBankSubledger(subledgers: Subledger[], bankGlId?: string): Subledger | undefined {
  if (!bankGlId) return undefined;
  return subledgers.find((s) => s.glAccountId === bankGlId && s.isActive) || subledgers.find((s) => s.subledgerType === 'bank');
}

function findPartySubledger(subledgers: Subledger[], partyId?: string, subledgerId?: string): Subledger | undefined {
  if (subledgerId) {
    const exact = subledgers.find((s) => s.id === subledgerId);
    if (exact) return exact;
  }
  if (partyId) {
    return subledgers.find((s) => s.partyId === partyId);
  }
  return undefined;
}

function makeLine(
  gl: GLAccount,
  debit: number,
  credit: number,
  memo?: string,
  sub?: Subledger
): VoucherLine {
  const line: VoucherLine = {
    glAccountId: gl.id,
    glAccountCode: gl.code,
    glAccountName: gl.name,
    debit: roundNpr(debit),
    credit: roundNpr(credit),
  };
  if (sub) {
    line.subledgerId = sub.id;
    line.subledgerName = sub.name;
  }
  if (memo) {
    line.lineMemo = memo.slice(0, 140);
  }
  return line;
}

export interface AutoVoucherDraft {
  voucherType: Voucher['voucherType'];
  voucherDate: string;
  businessUnitId: string;
  sourceType: NonNullable<Voucher['sourceType']>;
  sourceId: string;
  referenceNo: string;
  narration: string;
  totalDebit: number;
  totalCredit: number;
  lines: VoucherLine[];
}

export function buildSalesAutoVoucher(params: {
  order: Order;
  seller?: Seller;
  glAccounts: GLAccount[];
  subledgers: Subledger[];
  businessUnits?: BusinessUnit[];
}): AutoVoucherDraft | null {
  const { order, seller, glAccounts, subledgers, businessUnits = DEFAULT_BUSINESS_UNITS } = params;
  const total = roundNpr(order.totalAmount);
  if (total <= 0 || glAccounts.length === 0) return null;

  const unitId = inferBusinessUnitId(order.businessUnitId, order.gradeName);
  const unit = businessUnits.find((u) => u.id === unitId);
  const salesGlCode = unit?.salesGlCode || (unitId === 'stationery' ? '4002' : '4001');

  const cashGl = findGl(glAccounts, '1001', 'asset');
  const debtorsGl = findGl(glAccounts, '1100', 'asset');
  const salesGl = findGl(glAccounts, salesGlCode, 'income');
  const vatPayableGl = findGl(glAccounts, '2300', 'liability');
  if (!cashGl || !debtorsGl || !salesGl) return null;

  const custSub = findPartySubledger(subledgers, seller?.id || order.sellerId, seller?.subledgerId);
  const lines: VoucherLine[] = [];

  const nagad = roundNpr(order.nagadPaid);
  const udhaar = roundNpr(order.udhaarAdded);
  if (nagad > 0) {
    lines.push(makeLine(cashGl, nagad, 0, `Nagad received for ${order.invoiceNo}`));
  }
  if (udhaar > 0) {
    lines.push(makeLine(debtorsGl, udhaar, 0, `Udhaar posted to ${order.sellerName}`, custSub));
  }

  const vatAmt = order.vatEnabled && (order.vatAmount || 0) > 0 && vatPayableGl ? roundNpr(order.vatAmount || 0) : 0;
  const netSales = roundNpr(total - vatAmt);

  if (netSales > 0) {
    lines.push(
      makeLine(
        salesGl,
        0,
        netSales,
        `${order.lineItems && order.lineItems.length > 1 ? `${order.lineItems.length} items` : order.gradeName} (${order.invoiceNo})`
      )
    );
  }
  if (vatAmt > 0 && vatPayableGl) {
    lines.push(makeLine(vatPayableGl, 0, vatAmt, `Output 13% VAT on ${order.invoiceNo}`));
  }

  const totalDebit = roundNpr(lines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = roundNpr(lines.reduce((s, l) => s + l.credit, 0));
  if (lines.length < 2 || totalDebit !== totalCredit) return null;

  return {
    voucherType: 'sales',
    voucherDate: order.orderDate,
    businessUnitId: unitId,
    sourceType: 'sales',
    sourceId: order.id,
    referenceNo: order.invoiceNo,
    narration: `Auto Sales Bill ${order.invoiceNo} — ${order.sellerName}${vatAmt > 0 ? ' (13% VAT)' : ' (PAN Bill)'}`,
    totalDebit,
    totalCredit,
    lines,
  };
}

export function buildPurchaseAutoVoucher(params: {
  shipment: Shipment;
  supplierParty?: Seller;
  glAccounts: GLAccount[];
  subledgers: Subledger[];
  businessUnits?: BusinessUnit[];
}): AutoVoucherDraft | null {
  const { shipment, supplierParty, glAccounts, subledgers, businessUnits = DEFAULT_BUSINESS_UNITS } = params;
  const totalWithVat = roundNpr(shipment.totalLandedCost + (shipment.vatEnabled ? shipment.vatAmount || 0 : 0));
  if (totalWithVat <= 0 || glAccounts.length === 0) return null;

  const unitId = inferBusinessUnitId(shipment.businessUnitId, shipment.gradeName);
  const unit = businessUnits.find((u) => u.id === unitId);
  const purchaseGlCode = unit?.purchaseGlCode || (unitId === 'stationery' ? '5005' : '5001');

  const purchaseGl = findGl(glAccounts, purchaseGlCode, 'expense');
  const freightGl = findGl(glAccounts, '5020', 'expense');
  const bhansarGl = findGl(glAccounts, '5010', 'expense');
  const hamaliGl = findGl(glAccounts, '5030', 'expense');
  const vatRecvGl = findGl(glAccounts, '1300', 'asset');
  const cashGl = findGl(glAccounts, '1001', 'asset');
  const creditorsGl = findGl(glAccounts, '2001', 'liability');
  if (!purchaseGl || !cashGl || !creditorsGl) return null;

  const supSub = findPartySubledger(subledgers, supplierParty?.id || shipment.supplierId, supplierParty?.subledgerId);
  const lines: VoucherLine[] = [];

  const baseAndOther = roundNpr(shipment.baseCost + shipment.otherExpenses);
  if (baseAndOther > 0) {
    lines.push(makeLine(purchaseGl, baseAndOther, 0, `${shipment.boras} units ${shipment.gradeName} (${shipment.batchCode})`));
  }
  if (shipment.freightBhada > 0 && freightGl) {
    lines.push(makeLine(freightGl, shipment.freightBhada, 0, `Freight / Bhada ${shipment.biltiNo}`));
  }
  if (shipment.customsBhansar > 0 && bhansarGl) {
    lines.push(makeLine(bhansarGl, shipment.customsBhansar, 0, `Customs / Bhansar ${shipment.batchCode}`));
  }
  if (shipment.laborHamali > 0 && hamaliGl) {
    lines.push(makeLine(hamaliGl, shipment.laborHamali, 0, `Hamali & unloading ${shipment.batchCode}`));
  }
  const vatAmt = shipment.vatEnabled && (shipment.vatAmount || 0) > 0 && vatRecvGl ? roundNpr(shipment.vatAmount || 0) : 0;
  if (vatAmt > 0 && vatRecvGl) {
    lines.push(makeLine(vatRecvGl, vatAmt, 0, `Input 13% VAT on ${shipment.batchCode}`));
  }

  const paidNow = roundNpr(Math.min(totalWithVat, Math.max(0, shipment.paidAmount ?? 0)));
  const dueNow = roundNpr(totalWithVat - paidNow);

  if (paidNow > 0) {
    lines.push(makeLine(cashGl, 0, paidNow, `Paid on purchase ${shipment.batchCode}`));
  }
  if (dueNow > 0) {
    lines.push(makeLine(creditorsGl, 0, dueNow, `Payable to ${shipment.supplierName}`, supSub));
  }

  const totalDebit = roundNpr(lines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = roundNpr(lines.reduce((s, l) => s + l.credit, 0));
  if (lines.length < 2 || totalDebit !== totalCredit) return null;

  return {
    voucherType: 'purchase',
    voucherDate: shipment.arrivalDate,
    businessUnitId: unitId,
    sourceType: 'purchase',
    sourceId: shipment.id,
    referenceNo: shipment.batchCode,
    narration: `Auto Purchase ${shipment.batchCode} from ${shipment.supplierName} (${shipment.boras} units)`,
    totalDebit,
    totalCredit,
    lines,
  };
}

export function buildCashJamaAutoVoucher(params: {
  entryId: string;
  referenceNo: string;
  entryDate: string;
  amount: number;
  seller: Seller;
  note: string;
  glAccounts: GLAccount[];
  subledgers: Subledger[];
}): AutoVoucherDraft | null {
  const { entryId, referenceNo, entryDate, amount, seller, note, glAccounts, subledgers } = params;
  const cleanAmt = roundNpr(amount);
  const cashGl = findGl(glAccounts, '1001', 'asset');
  const debtorsGl = findGl(glAccounts, '1100', 'asset');
  if (cleanAmt <= 0 || !cashGl || !debtorsGl) return null;

  const custSub = findPartySubledger(subledgers, seller.id, seller.subledgerId);
  const lines = [
    makeLine(cashGl, cleanAmt, 0, `Cash Vasuli from ${seller.shopName}`),
    makeLine(debtorsGl, 0, cleanAmt, note || `Khata Jama ${referenceNo}`, custSub),
  ];

  return {
    voucherType: 'receipt',
    voucherDate: entryDate,
    businessUnitId: 'shared',
    sourceType: 'receipt',
    sourceId: entryId,
    referenceNo,
    narration: `Auto Cash Jama (${referenceNo}) received from ${seller.shopName}`,
    totalDebit: cleanAmt,
    totalCredit: cleanAmt,
    lines,
  };
}

export function buildSupplierPaymentAutoVoucher(params: {
  paymentId: string;
  referenceNo: string;
  paymentDate: string;
  amount: number;
  supplierName: string;
  supplierParty?: Seller;
  paymentMode: 'cash' | 'bank';
  businessUnitId: string;
  note?: string;
  glAccounts: GLAccount[];
  subledgers: Subledger[];
}): AutoVoucherDraft | null {
  const {
    paymentId,
    referenceNo,
    paymentDate,
    amount,
    supplierName,
    supplierParty,
    paymentMode,
    businessUnitId,
    note,
    glAccounts,
    subledgers,
  } = params;
  const cleanAmt = roundNpr(amount);
  const creditorsGl = findGl(glAccounts, '2001', 'liability');
  const payGl = paymentMode === 'bank' ? findGl(glAccounts, '1010', 'asset') : findGl(glAccounts, '1001', 'asset');
  if (cleanAmt <= 0 || !creditorsGl || !payGl) return null;

  const supSub = findPartySubledger(subledgers, supplierParty?.id, supplierParty?.subledgerId);
  const bankSub = paymentMode === 'bank' ? findBankSubledger(subledgers, payGl.id) : undefined;
  const lines = [
    makeLine(creditorsGl, cleanAmt, 0, note || `Supplier settlement ${referenceNo}`, supSub),
    makeLine(payGl, 0, cleanAmt, `Paid to ${supplierName} via ${paymentMode}`, bankSub),
  ];

  return {
    voucherType: 'payment',
    voucherDate: paymentDate,
    businessUnitId: businessUnitId || 'wholesale',
    sourceType: 'supplier_payment',
    sourceId: paymentId,
    referenceNo,
    narration: `Supplier Payment (${referenceNo}) to ${supplierName} via ${paymentMode.toUpperCase()}`,
    totalDebit: cleanAmt,
    totalCredit: cleanAmt,
    lines,
  };
}

export function buildExpenseAutoVoucher(params: {
  expenseId: string;
  expenseNo: string;
  expenseDate: string;
  businessUnitId: string;
  category: string;
  glAccountId: string;
  paymentMode: 'cash' | 'bank';
  amount: number;
  paidTo: string;
  note?: string;
  glAccounts: GLAccount[];
  subledgers: Subledger[];
}): AutoVoucherDraft | null {
  const {
    expenseId,
    expenseNo,
    expenseDate,
    businessUnitId,
    category,
    glAccountId,
    paymentMode,
    amount,
    paidTo,
    note,
    glAccounts,
    subledgers,
  } = params;
  const cleanAmt = roundNpr(amount);
  const expGl = glAccounts.find((g) => g.id === glAccountId) || findGl(glAccounts, '5070', 'expense');
  const payGl = paymentMode === 'bank' ? findGl(glAccounts, '1010', 'asset') : findGl(glAccounts, '1001', 'asset');
  if (cleanAmt <= 0 || !expGl || !payGl) return null;

  const bankSub = paymentMode === 'bank' ? findBankSubledger(subledgers, payGl.id) : undefined;
  const lines = [
    makeLine(expGl, cleanAmt, 0, `${category} — ${paidTo}${note ? ` (${note})` : ''}`),
    makeLine(payGl, 0, cleanAmt, `Daily Expense ${expenseNo} via ${paymentMode}`, bankSub),
  ];

  return {
    voucherType: 'payment',
    voucherDate: expenseDate,
    businessUnitId,
    sourceType: 'expense',
    sourceId: expenseId,
    referenceNo: expenseNo,
    narration: `Daily Expense ${expenseNo}: ${category} paid to ${paidTo}`,
    totalDebit: cleanAmt,
    totalCredit: cleanAmt,
    lines,
  };
}

export function buildReturnAutoVoucher(params: {
  returnNote: ReturnNote;
  party?: Seller;
  glAccounts: GLAccount[];
  subledgers: Subledger[];
}): AutoVoucherDraft | null {
  const { returnNote, party, glAccounts, subledgers } = params;
  const total = roundNpr(returnNote.totalAmount);
  const subtotal = roundNpr(returnNote.subtotal);
  const vat = roundNpr(returnNote.vatAmount);
  if (total <= 0 || glAccounts.length === 0) return null;

  const partySub = findPartySubledger(subledgers, party?.id || returnNote.partyId, party?.subledgerId);
  const lines: VoucherLine[] = [];

  if (returnNote.noteType === 'sales_return') {
    const salesRetGl = findGl(glAccounts, '4003', 'income') || findGl(glAccounts, '4001', 'income');
    const vatPayGl = findGl(glAccounts, '2300', 'liability');
    const debtorsGl = findGl(glAccounts, '1100', 'asset');
    if (!salesRetGl || !debtorsGl) return null;

    if (subtotal > 0) {
      lines.push(makeLine(salesRetGl, subtotal, 0, `Credit Note ${returnNote.noteNo} — ${returnNote.gradeName}`));
    }
    if (vat > 0 && vatPayGl) {
      lines.push(makeLine(vatPayGl, vat, 0, `Output VAT reversed on ${returnNote.noteNo}`));
    }
    lines.push(makeLine(debtorsGl, 0, total, `Credit Note adjusted to ${returnNote.partyName}`, partySub));
  } else {
    const creditorsGl = findGl(glAccounts, '2001', 'liability');
    const purRetGl = findGl(glAccounts, '5006', 'expense') || findGl(glAccounts, '5001', 'expense');
    const vatRecvGl = findGl(glAccounts, '1300', 'asset');
    if (!creditorsGl || !purRetGl) return null;

    lines.push(makeLine(creditorsGl, total, 0, `Debit Note ${returnNote.noteNo} to ${returnNote.partyName}`, partySub));
    if (subtotal > 0) {
      lines.push(makeLine(purRetGl, 0, subtotal, `Purchase Return ${returnNote.gradeName}`));
    }
    if (vat > 0 && vatRecvGl) {
      lines.push(makeLine(vatRecvGl, 0, vat, `Input VAT reversed on ${returnNote.noteNo}`));
    }
  }

  const totalDebit = roundNpr(lines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = roundNpr(lines.reduce((s, l) => s + l.credit, 0));
  if (lines.length < 2 || totalDebit !== totalCredit) return null;

  return {
    voucherType: 'journal',
    voucherDate: returnNote.noteDate,
    businessUnitId: returnNote.businessUnitId,
    sourceType: 'return',
    sourceId: returnNote.id,
    referenceNo: returnNote.noteNo,
    narration: `${returnNote.noteType === 'sales_return' ? 'Sales Return (Credit Note)' : 'Purchase Return (Debit Note)'} ${returnNote.noteNo} — ${returnNote.partyName}`,
    totalDebit,
    totalCredit,
    lines,
  };
}

export function buildPayrollAutoVoucher(params: {
  payrollId: string;
  staffName: string;
  monthKey: string;
  businessUnitId: string;
  netPayable: number;
  paymentMode: 'cash' | 'bank';
  paidDate: string;
  glAccounts: GLAccount[];
  subledgers: Subledger[];
}): AutoVoucherDraft | null {
  const { payrollId, staffName, monthKey, businessUnitId, netPayable, paymentMode, paidDate, glAccounts, subledgers } = params;
  const cleanAmt = roundNpr(netPayable);
  const salaryGl = findGl(glAccounts, '5060', 'expense');
  const payGl = paymentMode === 'bank' ? findGl(glAccounts, '1010', 'asset') : findGl(glAccounts, '1001', 'asset');
  if (cleanAmt <= 0 || !salaryGl || !payGl) return null;

  const bankSub = paymentMode === 'bank' ? findBankSubledger(subledgers, payGl.id) : undefined;
  const lines = [
    makeLine(salaryGl, cleanAmt, 0, `Monthly salary ${monthKey} — ${staffName}`),
    makeLine(payGl, 0, cleanAmt, `Salary paid to ${staffName} via ${paymentMode}`, bankSub),
  ];

  return {
    voucherType: 'payment',
    voucherDate: paidDate,
    businessUnitId,
    sourceType: 'payroll',
    sourceId: payrollId,
    referenceNo: `SAL-${monthKey}`,
    narration: `Staff Salary Paid (${monthKey}) — ${staffName}`,
    totalDebit: cleanAmt,
    totalCredit: cleanAmt,
    lines,
  };
}

// --- 4. ROJMEL / DAILY CASH & BANK BOOK REPORT ---

export interface RojmelRow {
  date: string;
  voucherNo: string;
  voucherType: string;
  businessUnitId: string;
  accountCode: string;
  accountName: string;
  narration: string;
  referenceNo?: string;
  cashIn: number;
  cashOut: number;
  runningCash: number;
}

export interface RojmelSummary {
  openingCash: number;
  openingBank: number;
  periodCashIn: number;
  periodCashOut: number;
  periodBankIn: number;
  periodBankOut: number;
  closingCash: number;
  closingBank: number;
  totalLiquidClosing: number;
  rows: RojmelRow[];
}

export function computeRojmelReport(
  glAccounts: GLAccount[],
  vouchers: Voucher[],
  fromDate?: string,
  toDate?: string,
  businessUnitId = 'all'
): RojmelSummary {
  const cashAcc = glAccounts.find((g) => g.code === '1001');
  const bankAcc = glAccounts.find((g) => g.code === '1010');

  let openingCash = cashAcc
    ? cashAcc.openingSide === 'debit'
      ? cashAcc.openingBalance
      : -cashAcc.openingBalance
    : 0;
  let openingBank = bankAcc
    ? bankAcc.openingSide === 'debit'
      ? bankAcc.openingBalance
      : -bankAcc.openingBalance
    : 0;

  const sortedVouchers = [...vouchers]
    .filter((v) => v.status !== 'void')
    .sort((a, b) => {
      const cmp = a.voucherDate.localeCompare(b.voucherDate);
      return cmp !== 0 ? cmp : a.voucherNo.localeCompare(b.voucherNo);
    });

  let periodCashIn = 0;
  let periodCashOut = 0;
  let periodBankIn = 0;
  let periodBankOut = 0;
  const rows: RojmelRow[] = [];

  for (const v of sortedVouchers) {
    const vUnit = v.businessUnitId || 'wholesale';
    const matchesUnit = businessUnitId === 'all' || vUnit === businessUnitId;
    const isBefore = Boolean(fromDate && v.voucherDate < fromDate);
    const isAfter = Boolean(toDate && v.voucherDate > toDate);

    for (const line of v.lines || []) {
      const isCash = line.glAccountCode === '1001' || line.glAccountId === cashAcc?.id;
      const isBank = line.glAccountCode === '1010' || line.glAccountId === bankAcc?.id;
      if (!isCash && !isBank) continue;

      const dr = roundNpr(Number(line.debit) || 0);
      const cr = roundNpr(Number(line.credit) || 0);

      if (isBefore) {
        if (isCash) openingCash = roundNpr(openingCash + dr - cr);
        if (isBank) openingBank = roundNpr(openingBank + dr - cr);
        continue;
      }

      if (isAfter || !matchesUnit) continue;

      if (isCash) {
        periodCashIn = roundNpr(periodCashIn + dr);
        periodCashOut = roundNpr(periodCashOut + cr);
      } else if (isBank) {
        periodBankIn = roundNpr(periodBankIn + dr);
        periodBankOut = roundNpr(periodBankOut + cr);
      }

      rows.push({
        date: v.voucherDate,
        voucherNo: v.voucherNo,
        voucherType: v.voucherType,
        businessUnitId: vUnit,
        accountCode: line.glAccountCode,
        accountName: isCash ? 'Cash (1001)' : 'Bank (1010)',
        narration: line.lineMemo || v.narration,
        referenceNo: v.referenceNo,
        cashIn: dr,
        cashOut: cr,
        runningCash: 0,
      });
    }
  }

  let running = roundNpr(openingCash + openingBank);
  for (const r of rows) {
    running = roundNpr(running + r.cashIn - r.cashOut);
    r.runningCash = running;
  }

  const closingCash = roundNpr(openingCash + periodCashIn - periodCashOut);
  const closingBank = roundNpr(openingBank + periodBankIn - periodBankOut);

  return {
    openingCash: roundNpr(openingCash),
    openingBank: roundNpr(openingBank),
    periodCashIn,
    periodCashOut,
    periodBankIn,
    periodBankOut,
    closingCash,
    closingBank,
    totalLiquidClosing: roundNpr(closingCash + closingBank),
    rows: rows.reverse(),
  };
}

// --- 5. SALES & PURCHASE REGISTER + NEPAL 13% VAT SUMMARY ---

export interface SalesRegisterRow {
  id: string;
  date: string;
  invoiceNo: string;
  businessUnitId: string;
  customerName: string;
  itemSummary: string;
  billType: 'VAT (13%)' | 'PAN Bill';
  taxableAmount: number;
  discountAmount: number;
  vatAmount: number;
  totalAmount: number;
  nagadPaid: number;
  udhaarAdded: number;
}

export interface PurchaseRegisterRow {
  id: string;
  date: string;
  batchCode: string;
  businessUnitId: string;
  supplierName: string;
  itemName: string;
  qty: number;
  taxableAmount: number;
  vatAmount: number;
  totalWithVat: number;
  paidAmount: number;
  dueAmount: number;
}

export interface VatRegisterReport {
  salesRows: SalesRegisterRow[];
  purchaseRows: PurchaseRegisterRow[];
  totalTaxableSales: number;
  totalNonVatSales: number;
  outputVat: number;
  salesReturnVatReversed: number;
  netOutputVat: number;
  totalTaxablePurchases: number;
  inputVat: number;
  purchaseReturnVatReversed: number;
  netInputVat: number;
  netVatPayable: number; // positive = payable to IRD, negative = VAT credit receivable
}

export function computeSalesPurchaseVatRegister(
  orders: Order[],
  shipments: Shipment[],
  returnNotes: ReturnNote[],
  fromDate?: string,
  toDate?: string,
  businessUnitId = 'all'
): VatRegisterReport {
  const salesRows: SalesRegisterRow[] = [];
  let totalTaxableSales = 0;
  let totalNonVatSales = 0;
  let outputVat = 0;

  for (const o of orders) {
    if (o.orderStatus === 'cancelled' || o.orderStatus === 'pending_approval') continue;
    if (!isDateInRange(o.orderDate, fromDate, toDate)) continue;
    const unitId = inferBusinessUnitId(o.businessUnitId, o.gradeName);
    if (businessUnitId !== 'all' && unitId !== businessUnitId) continue;

    const vatAmt = o.vatEnabled ? roundNpr(o.vatAmount || 0) : 0;
    const discountAmt = roundNpr(o.discountAmount || 0);
    const taxable = roundNpr(o.subtotal ?? o.totalAmount - vatAmt);
    const itemSummary =
      o.lineItems && o.lineItems.length > 1
        ? `${o.lineItems[0].gradeName} + ${o.lineItems.length - 1} more`
        : `${o.gradeName} (${o.boras})`;

    if (o.vatEnabled && vatAmt > 0) {
      totalTaxableSales = roundNpr(totalTaxableSales + taxable);
      outputVat = roundNpr(outputVat + vatAmt);
    } else {
      totalNonVatSales = roundNpr(totalNonVatSales + taxable);
    }

    salesRows.push({
      id: o.id,
      date: o.orderDate,
      invoiceNo: o.invoiceNo,
      businessUnitId: unitId,
      customerName: o.sellerName,
      itemSummary,
      billType: o.vatEnabled && vatAmt > 0 ? 'VAT (13%)' : 'PAN Bill',
      taxableAmount: taxable,
      discountAmount: discountAmt,
      vatAmount: vatAmt,
      totalAmount: o.totalAmount,
      nagadPaid: o.nagadPaid,
      udhaarAdded: o.udhaarAdded,
    });
  }

  const purchaseRows: PurchaseRegisterRow[] = [];
  let totalTaxablePurchases = 0;
  let inputVat = 0;

  for (const s of shipments) {
    if (!isDateInRange(s.arrivalDate, fromDate, toDate)) continue;
    const unitId = inferBusinessUnitId(s.businessUnitId, s.gradeName);
    if (businessUnitId !== 'all' && unitId !== businessUnitId) continue;

    const vatAmt = s.vatEnabled ? roundNpr(s.vatAmount || 0) : 0;
    const totalWithVat = roundNpr(s.totalLandedCost + vatAmt);
    const paid = roundNpr(s.paidAmount ?? totalWithVat);
    const due = roundNpr(s.dueAmount ?? Math.max(0, totalWithVat - paid));

    totalTaxablePurchases = roundNpr(totalTaxablePurchases + s.totalLandedCost);
    inputVat = roundNpr(inputVat + vatAmt);

    purchaseRows.push({
      id: s.id,
      date: s.arrivalDate,
      batchCode: s.batchCode,
      businessUnitId: unitId,
      supplierName: s.supplierName,
      itemName: s.gradeName,
      qty: s.boras,
      taxableAmount: s.totalLandedCost,
      vatAmount: vatAmt,
      totalWithVat,
      paidAmount: paid,
      dueAmount: due,
    });
  }

  let salesReturnVatReversed = 0;
  let purchaseReturnVatReversed = 0;

  for (const rn of returnNotes) {
    if (!isDateInRange(rn.noteDate, fromDate, toDate)) continue;
    if (businessUnitId !== 'all' && rn.businessUnitId !== businessUnitId) continue;
    if (rn.noteType === 'sales_return') {
      salesReturnVatReversed = roundNpr(salesReturnVatReversed + (rn.vatAmount || 0));
    } else {
      purchaseReturnVatReversed = roundNpr(purchaseReturnVatReversed + (rn.vatAmount || 0));
    }
  }

  const netOutputVat = roundNpr(Math.max(0, outputVat - salesReturnVatReversed));
  const netInputVat = roundNpr(Math.max(0, inputVat - purchaseReturnVatReversed));
  const netVatPayable = roundNpr(netOutputVat - netInputVat);

  return {
    salesRows: salesRows.sort((a, b) => b.date.localeCompare(a.date)),
    purchaseRows: purchaseRows.sort((a, b) => b.date.localeCompare(a.date)),
    totalTaxableSales,
    totalNonVatSales,
    outputVat,
    salesReturnVatReversed,
    netOutputVat,
    totalTaxablePurchases,
    inputVat,
    purchaseReturnVatReversed,
    netInputVat,
    netVatPayable,
  };
}

// --- 6. ITEM-WISE STOCK VALUATION & PROFIT MARGIN REPORT ---

export interface StockValuationRow {
  gradeId: string;
  gradeName: string;
  nepalLabel: string;
  businessUnitId: string;
  availableQty: number;
  reorderLevel: number;
  isLowStock: boolean;
  avgCostPerUnit: number;
  sellingRatePerUnit: number;
  unitMargin: number;
  marginPct: number;
  stockCostValue: number;
  stockRetailValue: number;
  potentialProfit: number;
  unitsSold: number;
}

export interface StockValuationReport {
  rows: StockValuationRow[];
  totalUnitsInStock: number;
  totalCostValue: number;
  totalRetailValue: number;
  totalPotentialProfit: number;
  avgMarginPct: number;
  lowStockCount: number;
}

export function computeStockValuationReport(
  mandiRates: MandiRate[],
  stockBatches: StockBatch[],
  orders: Order[],
  businessUnitId = 'all'
): StockValuationReport {
  const soldByGrade = new Map<string, number>();
  for (const o of orders) {
    if (o.orderStatus === 'cancelled' || o.orderStatus === 'pending_approval') continue;
    if (o.lineItems && o.lineItems.length > 0) {
      for (const li of o.lineItems) {
        soldByGrade.set(li.gradeId, (soldByGrade.get(li.gradeId) || 0) + li.qty);
      }
    } else {
      soldByGrade.set(o.gradeId, (soldByGrade.get(o.gradeId) || 0) + o.boras);
    }
  }

  const rows: StockValuationRow[] = [];

  for (const item of mandiRates) {
    const unitId = inferBusinessUnitId(item.businessUnitId, `${item.gradeName} ${item.nepalLabel}`);
    if (businessUnitId !== 'all' && unitId !== businessUnitId) continue;

    const itemBatches = stockBatches.filter((b) => b.gradeId === item.gradeId && b.remainingBoras > 0);
    const batchQty = itemBatches.reduce((sum, b) => sum + b.remainingBoras, 0);
    const availableQty = batchQty > 0 ? batchQty : item.availableBoras;
    const stockCostValue =
      batchQty > 0
        ? roundNpr(itemBatches.reduce((sum, b) => sum + b.remainingBoras * b.landedCostPerBora, 0))
        : roundNpr(availableQty * Math.round(item.ratePerBora * 0.78));

    const avgCostPerUnit = availableQty > 0 ? roundNpr(stockCostValue / availableQty) : 0;
    const sellingRatePerUnit = roundNpr(item.ratePerBora);
    const unitMargin = roundNpr(sellingRatePerUnit - avgCostPerUnit);
    const marginPct =
      sellingRatePerUnit > 0 ? roundNpr((unitMargin / sellingRatePerUnit) * 100) : 0;
    const stockRetailValue = roundNpr(availableQty * sellingRatePerUnit);
    const potentialProfit = roundNpr(stockRetailValue - stockCostValue);
    const reorderLevel = item.reorderLevel ?? 15;

    rows.push({
      gradeId: item.gradeId,
      gradeName: item.gradeName,
      nepalLabel: item.nepalLabel,
      businessUnitId: unitId,
      availableQty,
      reorderLevel,
      isLowStock: availableQty <= reorderLevel,
      avgCostPerUnit,
      sellingRatePerUnit,
      unitMargin,
      marginPct,
      stockCostValue,
      stockRetailValue,
      potentialProfit,
      unitsSold: soldByGrade.get(item.gradeId) || 0,
    });
  }

  const totalUnitsInStock = rows.reduce((s, r) => s + r.availableQty, 0);
  const totalCostValue = roundNpr(rows.reduce((s, r) => s + r.stockCostValue, 0));
  const totalRetailValue = roundNpr(rows.reduce((s, r) => s + r.stockRetailValue, 0));
  const totalPotentialProfit = roundNpr(totalRetailValue - totalCostValue);
  const avgMarginPct =
    totalRetailValue > 0 ? roundNpr((totalPotentialProfit / totalRetailValue) * 100) : 0;
  const lowStockCount = rows.filter((r) => r.isLowStock).length;

  return {
    rows: rows.sort((a, b) => b.stockCostValue - a.stockCostValue),
    totalUnitsInStock,
    totalCostValue,
    totalRetailValue,
    totalPotentialProfit,
    avgMarginPct,
    lowStockCount,
  };
}

// --- 7. BUSINESS-WISE PROFIT & LOSS COMPARISON (WHOLESALE vs STATIONERY vs COMBINED) ---

export interface BusinessUnitPnLColumn {
  unitId: string;
  unitName: string;
  revenue: number;
  directPurchases: number;
  operatingExpenses: number;
  totalExpenses: number;
  netProfit: number;
  marginPct: number;
  voucherCount: number;
}

export interface BusinessWisePnLReport {
  columns: BusinessUnitPnLColumn[];
  combined: BusinessUnitPnLColumn;
}

export function computeBusinessWisePnL(
  glAccounts: GLAccount[],
  vouchers: Voucher[],
  businessUnits: BusinessUnit[] = DEFAULT_BUSINESS_UNITS,
  fromDate?: string,
  toDate?: string
): BusinessWisePnLReport {
  const glMap = new Map(glAccounts.map((g) => [g.id, g]));
  const bucketMap = new Map<
    string,
    { revenue: number; directPurchases: number; operatingExpenses: number; voucherIds: Set<string> }
  >();

  for (const u of businessUnits) {
    bucketMap.set(u.id, { revenue: 0, directPurchases: 0, operatingExpenses: 0, voucherIds: new Set() });
  }
  bucketMap.set('shared', { revenue: 0, directPurchases: 0, operatingExpenses: 0, voucherIds: new Set() });

  const directPurchaseCodes = new Set(['5001', '5005', '5006', '5010', '5020', '5030']);

  for (const v of vouchers) {
    if (v.status === 'void') continue;
    if (!isDateInRange(v.voucherDate, fromDate, toDate)) continue;

    // Infer unit if legacy voucher has no businessUnitId
    let unitId = v.businessUnitId || '';
    if (!unitId) {
      const hasStationeryLine = (v.lines || []).some(
        (l) => l.glAccountCode === '4002' || l.glAccountCode === '5005'
      );
      unitId = hasStationeryLine ? 'stationery' : 'wholesale';
    }
    if (!bucketMap.has(unitId)) {
      bucketMap.set(unitId, { revenue: 0, directPurchases: 0, operatingExpenses: 0, voucherIds: new Set() });
    }
    const bucket = bucketMap.get(unitId)!;

    for (const line of v.lines || []) {
      const gl = glMap.get(line.glAccountId);
      if (!gl) continue;
      if (gl.group === 'income') {
        bucket.revenue = roundNpr(bucket.revenue + (line.credit - line.debit));
        bucket.voucherIds.add(v.id);
      } else if (gl.group === 'expense') {
        const expAmt = roundNpr(line.debit - line.credit);
        if (directPurchaseCodes.has(gl.code)) {
          bucket.directPurchases = roundNpr(bucket.directPurchases + expAmt);
        } else {
          bucket.operatingExpenses = roundNpr(bucket.operatingExpenses + expAmt);
        }
        bucket.voucherIds.add(v.id);
      }
    }
  }

  const columns: BusinessUnitPnLColumn[] = [];
  for (const u of businessUnits) {
    const b = bucketMap.get(u.id)!;
    const totalExpenses = roundNpr(b.directPurchases + b.operatingExpenses);
    const netProfit = roundNpr(b.revenue - totalExpenses);
    columns.push({
      unitId: u.id,
      unitName: u.name,
      revenue: b.revenue,
      directPurchases: b.directPurchases,
      operatingExpenses: b.operatingExpenses,
      totalExpenses,
      netProfit,
      marginPct: b.revenue > 0 ? roundNpr((netProfit / b.revenue) * 100) : 0,
      voucherCount: b.voucherIds.size,
    });
  }

  const shared = bucketMap.get('shared')!;
  if (shared.revenue !== 0 || shared.directPurchases !== 0 || shared.operatingExpenses !== 0) {
    const totalExpenses = roundNpr(shared.directPurchases + shared.operatingExpenses);
    const netProfit = roundNpr(shared.revenue - totalExpenses);
    columns.push({
      unitId: 'shared',
      unitName: 'Shared / Admin Overhead',
      revenue: shared.revenue,
      directPurchases: shared.directPurchases,
      operatingExpenses: shared.operatingExpenses,
      totalExpenses,
      netProfit,
      marginPct: shared.revenue > 0 ? roundNpr((netProfit / shared.revenue) * 100) : 0,
      voucherCount: shared.voucherIds.size,
    });
  }

  const combinedRevenue = roundNpr(columns.reduce((s, c) => s + c.revenue, 0));
  const combinedDirect = roundNpr(columns.reduce((s, c) => s + c.directPurchases, 0));
  const combinedOpEx = roundNpr(columns.reduce((s, c) => s + c.operatingExpenses, 0));
  const combinedTotalExp = roundNpr(combinedDirect + combinedOpEx);
  const combinedNet = roundNpr(combinedRevenue - combinedTotalExp);

  return {
    columns,
    combined: {
      unitId: 'all',
      unitName: 'Combined All Karobar',
      revenue: combinedRevenue,
      directPurchases: combinedDirect,
      operatingExpenses: combinedOpEx,
      totalExpenses: combinedTotalExp,
      netProfit: combinedNet,
      marginPct: combinedRevenue > 0 ? roundNpr((combinedNet / combinedRevenue) * 100) : 0,
      voucherCount: columns.reduce((s, c) => s + c.voucherCount, 0),
    },
  };
}

// --- 8. SUPPLIER PAYABLE AGING & PAYMENT DUE SCHEDULE ---

export interface SupplierPayableRow {
  shipmentId: string;
  batchCode: string;
  businessUnitId: string;
  supplierId?: string;
  supplierName: string;
  itemName: string;
  purchaseDate: string;
  dueDate: string;
  totalBill: number;
  paidAmount: number;
  dueAmount: number;
  daysOverdue: number;
  statusBucket: 'settled' | 'current' | 'due_soon' | 'overdue';
  statusLabel: string;
}

export interface SupplierPayableAgingReport {
  rows: SupplierPayableRow[];
  totalPayable: number;
  overduePayable: number;
  dueSoonPayable: number;
  settledCount: number;
}

function diffDays(earlierIso: string, laterIso: string): number {
  const a = new Date(earlierIso).getTime();
  const b = new Date(laterIso).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((b - a) / 86_400_000);
}

export function addDaysIso(baseIso: string, days: number): string {
  const d = new Date(baseIso);
  if (!Number.isFinite(d.getTime())) return baseIso;
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeSupplierPayableAging(
  shipments: Shipment[],
  todayIso: string,
  businessUnitId = 'all'
): SupplierPayableAgingReport {
  const rows: SupplierPayableRow[] = [];
  let totalPayable = 0;
  let overduePayable = 0;
  let dueSoonPayable = 0;
  let settledCount = 0;

  for (const s of shipments) {
    const unitId = inferBusinessUnitId(s.businessUnitId, s.gradeName);
    if (businessUnitId !== 'all' && unitId !== businessUnitId) continue;

    const totalBill = roundNpr(s.totalLandedCost + (s.vatEnabled ? s.vatAmount || 0 : 0));
    const paidAmount = roundNpr(s.paidAmount ?? totalBill);
    const dueAmount = roundNpr(s.dueAmount ?? Math.max(0, totalBill - paidAmount));
    const dueDate = s.dueDate || addDaysIso(s.arrivalDate, 15);
    const daysOverdue = dueAmount > 0 ? diffDays(dueDate, todayIso) : 0;

    let statusBucket: SupplierPayableRow['statusBucket'] = 'settled';
    let statusLabel = 'Paid / Settled';

    if (dueAmount <= 0) {
      settledCount += 1;
    } else if (daysOverdue > 0) {
      statusBucket = 'overdue';
      statusLabel = `Overdue (${daysOverdue}d)`;
      overduePayable = roundNpr(overduePayable + dueAmount);
    } else if (daysOverdue >= -5) {
      statusBucket = 'due_soon';
      statusLabel = daysOverdue === 0 ? 'Due Today' : `Due in ${Math.abs(daysOverdue)}d`;
      dueSoonPayable = roundNpr(dueSoonPayable + dueAmount);
    } else {
      statusBucket = 'current';
      statusLabel = `Due in ${Math.abs(daysOverdue)}d`;
    }

    totalPayable = roundNpr(totalPayable + dueAmount);

    rows.push({
      shipmentId: s.id,
      batchCode: s.batchCode,
      businessUnitId: unitId,
      supplierId: s.supplierId,
      supplierName: s.supplierName,
      itemName: s.gradeName,
      purchaseDate: s.arrivalDate,
      dueDate,
      totalBill,
      paidAmount,
      dueAmount,
      daysOverdue,
      statusBucket,
      statusLabel,
    });
  }

  rows.sort((a, b) => {
    if (b.dueAmount !== a.dueAmount) return b.dueAmount - a.dueAmount;
    return a.dueDate.localeCompare(b.dueDate);
  });

  return {
    rows,
    totalPayable,
    overduePayable,
    dueSoonPayable,
    settledCount,
  };
}
