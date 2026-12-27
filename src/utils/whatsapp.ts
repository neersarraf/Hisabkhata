import type { BusinessSettings, LedgerEntry, Order, Seller } from '../types';
import { formatNpr } from './mandiLogic';

export function normalizeNepalPhone(phone: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('977') && digits.length >= 13) return digits;
  if (digits.length === 10 && (digits.startsWith('98') || digits.startsWith('97') || digits.startsWith('96'))) {
    return `977${digits}`;
  }
  if (digits.startsWith('0') && digits.length === 11) {
    return `977${digits.slice(1)}`;
  }
  return digits;
}

export function buildWhatsAppUrl(phone: string, message: string): string {
  const cleanPhone = normalizeNepalPhone(phone);
  const encoded = encodeURIComponent(message);
  if (!cleanPhone) {
    return `https://wa.me/?text=${encoded}`;
  }
  return `https://wa.me/${cleanPhone}?text=${encoded}`;
}

export function buildWhatsAppBillText(
  order: Order,
  seller: Seller | undefined,
  settings: BusinessSettings
): string {
  const currentKhata = seller ? seller.currentUdhaar : order.udhaarAdded;
  const deliveryLabel = order.deliveryMode === 'godown_pickup' ? 'Counter / Godown Pickup' : 'Local Delivery';
  const panLine = settings.panVatNo ? `PAN/VAT: ${settings.panVatNo}` : null;
  const billTitle = order.vatEnabled && (order.vatAmount || 0) > 0 ? '*TAX INVOICE (13% VAT)*' : '*SALES / PAN BILL*';

  const itemLines: string[] = [];
  if (order.lineItems && order.lineItems.length > 0) {
    order.lineItems.forEach((li, idx) => {
      const discText = li.discount > 0 ? ` (Disc -${formatNpr(li.discount)})` : '';
      itemLines.push(
        `${idx + 1}. ${li.gradeName} × ${li.qty} @ ${formatNpr(li.unitRate)}${discText} = ${formatNpr(li.lineTotal)}`
      );
    });
  } else {
    const totalPieces = order.boras * order.piecesPerBora;
    itemLines.push(`Item: ${order.gradeName}`);
    itemLines.push(`Qty: ${order.boras} Units (${totalPieces.toLocaleString('en-IN')} Pcs)`);
    itemLines.push(`Rate: ${formatNpr(order.ratePerBora)} / Unit`);
  }

  const taxLines: (string | null)[] = [
    order.discountAmount && order.discountAmount > 0 ? `Discount: -${formatNpr(order.discountAmount)}` : null,
    order.subtotal !== undefined && order.vatEnabled && (order.vatAmount || 0) > 0
      ? `Taxable Subtotal: ${formatNpr(order.subtotal)}`
      : null,
    order.vatEnabled && (order.vatAmount || 0) > 0
      ? `Nepal VAT (${order.vatRate || 13}%): ${formatNpr(order.vatAmount || 0)}`
      : null,
  ];

  return [
    `*${settings.firmName}*`,
    `${settings.godownAddress}`,
    panLine,
    `--------------------------------`,
    billTitle,
    `Bill No: ${order.invoiceNo}`,
    `Date: ${order.orderDate}`,
    `Customer: ${order.sellerName}`,
    `Delivery: ${deliveryLabel}`,
    `--------------------------------`,
    ...itemLines,
    `--------------------------------`,
    ...taxLines,
    `*Total Bill: ${formatNpr(order.totalAmount)}*`,
    `Nagad Paid: ${formatNpr(order.nagadPaid)}`,
    `Udhaar Added: ${formatNpr(order.udhaarAdded)}`,
    `*Updated Khata Due: ${formatNpr(currentKhata)}*`,
    `--------------------------------`,
    settings.invoiceFooter || 'Thank you for your business. Please verify item quantity at counter/dispatch.',
    `Business Desk: ${settings.adminWhatsapp}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildWhatsAppReminderText(
  seller: Seller,
  overdueDays: number,
  settings: BusinessSettings
): string {
  const agingNote =
    overdueDays > 0
      ? `Oldest unpaid bill is ${overdueDays} days old.`
      : 'Please review your active Khata account.';

  return [
    `Namaste ${seller.ownerName} ji (${seller.shopName}),`,
    ``,
    `Friendly Udhaar Khata reminder from *${settings.firmName}*.`,
    `Current Outstanding Balance: *${formatNpr(seller.currentUdhaar)}*`,
    `Credit Limit: ${formatNpr(seller.creditLimit)}`,
    agingNote,
    ``,
    `Please arrange Cash (Nagad) Jama at the counter or confirm collection timing.`,
    `Dhanyabad!`,
    `${settings.firmName} · ${settings.adminWhatsapp}`,
  ].join('\n');
}

export function buildWhatsAppJamaReceiptText(
  entry: LedgerEntry,
  seller: Seller,
  settings: BusinessSettings
): string {
  return [
    `*${settings.firmName} — CASH JAMA RECEIPT*`,
    `Receipt No: ${entry.referenceNo}`,
    `Date: ${entry.entryDate}`,
    `Party: ${seller.shopName} (${seller.ownerName})`,
    `--------------------------------`,
    `Cash Received (Jama): *${formatNpr(entry.amount)}*`,
    `Remaining Khata Udhaar: *${formatNpr(entry.balanceAfter)}*`,
    entry.note ? `Note: ${entry.note}` : null,
    `--------------------------------`,
    `Dhanyabad for timely settlement.`,
  ]
    .filter(Boolean)
    .join('\n');
}
