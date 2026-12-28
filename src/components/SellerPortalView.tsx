import React, { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  LogOut,
  MessageCircle,
  Package,
  Receipt,
  ShoppingBag,
  X,
} from 'lucide-react';
import type { DeliveryMode, MandiRate, SellerTab } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import { formatNpr } from '../utils/mandiLogic';
import { buildWhatsAppUrl } from '../utils/whatsapp';
import { PWAInstallButton } from './PWAInstallButton';

export const SellerPortalView: React.FC = () => {
  const {
    role,
    sellers,
    activeSellerId,
    setActiveSellerId,
    setPortalView,
    mandiRates,
    orders,
    ledgerEntries,
    settings,
    placeSellerOrderRequest,
    updateOrderStatus,
    logout,
  } = useMandiStore();

  const [activeTab, setActiveTab] = useState<SellerTab>('rates');
  const [orderingGrade, setOrderingGrade] = useState<MandiRate | null>(null);
  const [boras, setBoras] = useState('15');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('godown_pickup');
  const [note, setNote] = useState('');
  const [orderError, setOrderError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const seller = sellers.find((s) => s.id === activeSellerId) || sellers[0];
  const myOrders = seller ? orders.filter((o) => o.sellerId === seller.id) : [];
  const myLedger = seller ? ledgerEntries.filter((e) => e.sellerId === seller.id) : [];

  const availableCredit = seller ? Math.max(0, seller.creditLimit - seller.currentUdhaar) : 0;
  const creditPct =
    seller && seller.creditLimit > 0
      ? Math.min(100, Math.round((seller.currentUdhaar / seller.creditLimit) * 100))
      : 0;

  const adminHelpHref = buildWhatsAppUrl(
    settings.adminWhatsapp,
    `Namaste ${settings.firmName}, this is ${seller?.shopName || 'Trade Customer'}. I have a product order / Khata inquiry.`
  );

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!seller || !orderingGrade) return;
    setOrderError('');
    const qty = Number(boras);
    if (!Number.isFinite(qty) || qty <= 0) {
      setOrderError('Enter at least 1 Bora to place a bulk order.');
      return;
    }
    if (qty > orderingGrade.availableBoras) {
      setOrderError(`Only ${orderingGrade.availableBoras} Bora currently available in godown.`);
      return;
    }
    setSubmitting(true);
    try {
      await placeSellerOrderRequest({
        sellerId: seller.id,
        gradeId: orderingGrade.gradeId,
        boras: qty,
        deliveryMode,
        note,
      });
      setOrderingGrade(null);
      setNote('');
      setActiveTab('orders');
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : 'Unable to submit order request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Compact Sticky Top Bar (safe-area aware on mobile) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs pt-safe">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            {role === 'admin' && (
              <button
                type="button"
                onClick={() => setPortalView('admin')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[36px]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Admin</span>
              </button>
            )}
            <div className="min-w-0">
              <div className="font-display text-sm font-bold text-[#0D241C] truncate">
                {settings.firmName}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                Buyer &amp; Trade Portal {seller ? `· ${seller.shopName}` : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton variant="topbar" />
            </div>
            <a
              href={adminHelpHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap min-h-[38px]"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">WhatsApp Godown</span>
              <span className="sm:hidden">Desk</span>
            </a>
            {role !== 'admin' && (
              <button
                type="button"
                onClick={() => void logout()}
                aria-label="Sign out"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content — Responsive Desktop Multi-Column + Mobile Single-Column */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-5 pb-24 sm:px-6 lg:pb-10">
        {/* Admin Preview Switcher + Desktop Tabs */}
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="hidden lg:inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
            {(
              [
                ['rates', 'Aaj Ko Bhau & Order'],
                ['orders', `My Orders (${myOrders.length})`],
                ['khata', 'My Khata Statement'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {role === 'admin' && sellers.length > 0 && (
            <div className="flex w-full min-w-0 items-center gap-2 text-xs sm:w-auto">
              <label htmlFor="seller-preview-select" className="font-medium text-slate-500 whitespace-nowrap shrink-0">
                Viewing as:
              </label>
              <select
                id="seller-preview-select"
                value={seller?.id || ''}
                onChange={(e) => setActiveSellerId(e.target.value)}
                className="min-w-0 flex-1 truncate rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 min-h-[38px] sm:flex-none sm:max-w-[280px]"
              >
                {sellers
                  .filter((s) => (s.partyType || 'customer') === 'customer')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.shopName} ({s.marketArea})
                    </option>
                  ))}
              </select>
            </div>
          )}
        </div>

        {/* Unlinked Cloud Seller Notice */}
        {!seller && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center">
            <h2 className="font-display text-base font-bold text-slate-900">
              Your Wholesale Account Is Pending Activation
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Contact {settings.firmName} on WhatsApp ({settings.adminWhatsapp}) so the Godown Admin can link your
              Pasal profile and credit limit.
            </p>
          </div>
        )}

        {/* TAB 1: Today's Mandi Rates & Quick Bulk Ordering */}
        {seller && activeTab === 'rates' && (
          <div className="space-y-6">
            {/* Compact Seller Khata Strip */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <div>
                  <div className="text-xs text-slate-500">My Current Udhaar</div>
                  <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {formatNpr(seller.currentUdhaar)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Available Credit Limit</div>
                  <div className="mt-1 font-mono text-xl font-bold text-[#15803D] tabular-nums">
                    {formatNpr(availableCredit)}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-1 flex flex-col justify-center">
                  <div className="flex justify-between text-[11px] font-mono text-slate-500">
                    <span>Limit Used {creditPct}%</span>
                    <span>{formatNpr(seller.creditLimit)}</span>
                  </div>
                  <div className="mt-1.5 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        creditPct >= 90 ? 'bg-red-600' : creditPct >= 70 ? 'bg-amber-500' : 'bg-[#15803D]'
                      }`}
                      style={{ width: `${creditPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Live Aaj Ko Bhau Cards */}
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900">
                Today&apos;s Product Catalog &amp; Rates (Aaj Ko Bhau)
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Live stock availability · Tap any stationery or wholesale item to submit an order request
              </p>

              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
                {mandiRates
                  .filter((r) => r.isActive)
                  .map((rate) => {
                    const outOfStock = rate.availableBoras <= 0;
                    return (
                      <div
                        key={rate.gradeId}
                        className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <h2 className="font-display text-base font-bold text-slate-900">
                              {rate.gradeName}
                            </h2>
                            <Package className="h-4 w-4 text-[#15803D] shrink-0" />
                          </div>
                          <p className="mt-1 text-xs text-slate-500">{rate.nepalLabel}</p>

                          <div className="mt-4 border-t border-slate-100 pt-4">
                            <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                              {formatNpr(rate.ratePerBora)}
                              <span className="ml-1 font-sans text-xs font-normal text-slate-500">/ Bora</span>
                            </div>
                            <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                              Rs. {rate.ratePerGoti} / Goti ·{' '}
                              <span className={outOfStock ? 'text-red-600 font-semibold' : 'text-emerald-700 font-semibold'}>
                                {outOfStock ? 'Out of Stock' : `${rate.availableBoras} Bora Ready`}
                              </span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={outOfStock}
                          onClick={() => {
                            setOrderingGrade(rate);
                            setBoras(String(Math.min(20, rate.availableBoras)));
                            setOrderError('');
                          }}
                          className="mt-5 w-full rounded-lg bg-[#15803D] py-2.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:bg-slate-200 disabled:text-slate-500 transition-colors min-h-[44px]"
                        >
                          {outOfStock ? 'Currently Sold Out' : 'Order Bulk Lot'}
                        </button>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: My Bulk Orders */}
        {seller && activeTab === 'orders' && (
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-4">
              <h1 className="font-display text-base font-bold text-slate-900">
                My Bulk Orders &amp; Dispatch Status
              </h1>
              <p className="text-xs text-slate-500">
                Orders requested via Seller Portal are billed by Godown Admin on Nagad or Udhaar Khata
              </p>
            </div>
            {myOrders.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-sm font-medium text-slate-700">No bulk orders placed yet</p>
                <button
                  type="button"
                  onClick={() => setActiveTab('rates')}
                  className="mt-3 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white"
                >
                  Browse Today&apos;s Rates
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {myOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <span className="font-mono text-xs text-slate-600">{ord.invoiceNo}</span>
                        <span>{ord.gradeName}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                        {ord.boras} Bora ({(ord.boras * ord.piecesPerBora).toLocaleString('en-IN')} Goti) ·{' '}
                        {ord.orderDate} ·{' '}
                        {ord.deliveryMode === 'godown_pickup' ? 'Godown Pickup' : 'Local Delivery'}
                      </div>
                      {ord.note && <div className="mt-1 text-xs text-slate-600">Note: {ord.note}</div>}
                    </div>

                    <div className="flex items-center justify-between gap-4 sm:justify-end">
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-sm font-bold text-slate-900">{formatNpr(ord.totalAmount)}</div>
                        <div
                          className={`text-[11px] font-sans font-semibold capitalize ${
                            ord.orderStatus === 'pending_approval'
                              ? 'text-amber-700'
                              : ord.orderStatus === 'delivered'
                                ? 'text-emerald-700'
                                : ord.orderStatus === 'cancelled'
                                  ? 'text-red-600'
                                  : 'text-slate-700'
                          }`}
                        >
                          {ord.orderStatus.replace('_', ' ')}
                        </div>
                      </div>
                      {ord.orderStatus === 'pending_approval' && (
                        <button
                          type="button"
                          onClick={() => void updateOrderStatus(ord.id, 'cancelled')}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 min-h-[38px]"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: My Khata Statement */}
        {seller && activeTab === 'khata' && (
          <div className="space-y-5">
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-slate-500">Total Outstanding Udhaar Khata</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {formatNpr(seller.currentUdhaar)}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Credit Limit {formatNpr(seller.creditLimit)} · Lifetime Purchases{' '}
                    {formatNpr(seller.totalPurchases)}
                  </div>
                </div>
                <a
                  href={adminHelpHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#15803D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] min-h-[42px]"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>Confirm Cash Jama on WhatsApp</span>
                </a>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-4">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Khata Entries (Bills &amp; Cash Jama Receipts)
                </h2>
              </div>
              {myLedger.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-slate-500">
                  No Khata debit or Jama entries recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {myLedger.map((entry) => {
                    const isJama = entry.entryType === 'cash_jama';
                    return (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-3 px-5 py-3.5 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-slate-900">
                            <span className="font-mono mr-2">{entry.referenceNo}</span>
                            {isJama ? 'Cash Jama Received' : 'Bulk Bill Udhaar'}
                          </div>
                          <div className="mt-0.5 text-slate-500">
                            {entry.entryDate} · {entry.note}
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className={`text-sm font-bold ${isJama ? 'text-emerald-700' : 'text-red-700'}`}>
                            {isJama ? '-' : '+'}
                            {formatNpr(entry.amount)}
                          </div>
                          <div className="text-slate-500">Bal {formatNpr(entry.balanceAfter)}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* Mobile Fixed Bottom Thumb-Zone Navigation (3 tabs, <= 60px) */}
      <nav
        aria-label="Seller mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-[60px] grid-cols-3 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <button
          type="button"
          onClick={() => setActiveTab('rates')}
          className={`flex flex-col items-center justify-center min-h-[48px] ${
            activeTab === 'rates' ? 'text-[#15803D]' : 'text-slate-500'
          }`}
        >
          <ShoppingBag className="h-5 w-5" />
          <span className="mt-0.5 text-[10px] font-semibold">Rates &amp; Order</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('orders')}
          className={`flex flex-col items-center justify-center min-h-[48px] ${
            activeTab === 'orders' ? 'text-[#15803D]' : 'text-slate-500'
          }`}
        >
          <Receipt className="h-5 w-5" />
          <span className="mt-0.5 text-[10px] font-semibold">My Orders</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('khata')}
          className={`flex flex-col items-center justify-center min-h-[48px] ${
            activeTab === 'khata' ? 'text-[#15803D]' : 'text-slate-500'
          }`}
        >
          <BookOpen className="h-5 w-5" />
          <span className="mt-0.5 text-[10px] font-semibold">My Khata</span>
        </button>
      </nav>

      {/* Bottom Sheet / Modal: Place Bulk Order Request */}
      {orderingGrade && seller && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-t-3xl border border-slate-200 bg-white sm:rounded-xl shadow-2xl">
            <div className="mx-auto my-2.5 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden" />
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Order {orderingGrade.gradeName}
                </h3>
                <p className="font-mono text-xs text-slate-500 tabular-nums">
                  {formatNpr(orderingGrade.ratePerBora)} / Bora · {orderingGrade.availableBoras} Bora in stock
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOrderingGrade(null)}
                aria-label="Close order sheet"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handlePlaceOrder} className="space-y-4 p-5">
              {orderError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {orderError}
                </div>
              )}

              <div>
                <label htmlFor="seller-boras" className="block text-xs font-semibold text-slate-700">
                  Quantity (Boras)
                </label>
                <input
                  id="seller-boras"
                  type="number"
                  min="1"
                  max={orderingGrade.availableBoras}
                  required
                  value={boras}
                  onChange={(e) => setBoras(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-mono text-base font-semibold tabular-nums"
                />
                <div className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                  {((Number(boras) || 0) * orderingGrade.piecesPerBora).toLocaleString('en-IN')} Goti total
                </div>
              </div>

              <div>
                <label htmlFor="seller-delivery" className="block text-xs font-semibold text-slate-700">
                  Pickup or Delivery
                </label>
                <select
                  id="seller-delivery"
                  value={deliveryMode}
                  onChange={(e) => setDeliveryMode(e.target.value as DeliveryMode)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
                >
                  <option value="godown_pickup">Godown Pickup (My Tempo / Van)</option>
                  <option value="local_delivery">Request Local Delivery</option>
                </select>
              </div>

              <div>
                <label htmlFor="seller-note" className="block text-xs font-semibold text-slate-700">
                  Pickup Timing / Nagad Note (Optional)
                </label>
                <input
                  id="seller-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. 8 AM tempo pickup, will pay Rs. 25,000 Nagad"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">Estimated Bulk Total</span>
                <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {formatNpr((Number(boras) || 0) * orderingGrade.ratePerBora)}
                </span>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#15803D] py-3 text-sm font-semibold text-white hover:bg-[#166534] disabled:opacity-60 min-h-[48px]"
              >
                {submitting ? 'Submitting Request...' : 'Submit Bulk Order Request'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
