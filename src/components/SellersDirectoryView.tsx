import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, Phone, Plus, Search, Store, X } from 'lucide-react';
import type { PartyType } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import { formatNpr } from '../utils/mandiLogic';

interface SellersDirectoryViewProps {
  openCreateSignal?: number;
  onInspectSubledger?: (subledgerId: string) => void;
}

const PARTY_LABELS: Record<PartyType, string> = {
  customer: 'Customer (Bulk Buyer)',
  supplier: 'Import Supplier',
  transporter: 'Transporter / Logistics',
  agent: 'Bhansar / Clearing Agent',
};

export const SellersDirectoryView: React.FC<SellersDirectoryViewProps> = ({
  openCreateSignal = 0,
  onInspectSubledger,
}) => {
  const { sellers, subledgers, addSeller, toggleSellerStatus, setActiveSellerId, setPortalView } =
    useMandiStore();
  const [partyFilter, setPartyFilter] = useState<'all' | PartyType>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [showModal, setShowModal] = useState(false);

  // Create form state
  const [partyType, setPartyType] = useState<PartyType>('customer');
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [panVatNo, setPanVatNo] = useState('');
  const [marketArea, setMarketArea] = useState('');
  const [creditLimit, setCreditLimit] = useState('150000');
  const [paymentTermsDays, setPaymentTermsDays] = useState('7');
  const [openingUdhaar, setOpeningUdhaar] = useState('0');
  const [autoCreateSubledger, setAutoCreateSubledger] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (openCreateSignal > 0) {
      setShowModal(true);
    }
  }, [openCreateSignal]);

  const subledgerById = useMemo(() => {
    const map = new Map<string, (typeof subledgers)[number]>();
    for (const s of subledgers) {
      map.set(s.id, s);
    }
    return map;
  }, [subledgers]);

  const counts = useMemo(() => {
    const customer = sellers.filter((s) => (s.partyType || 'customer') === 'customer').length;
    const supplier = sellers.filter((s) => s.partyType === 'supplier').length;
    const other = sellers.filter((s) => s.partyType === 'transporter' || s.partyType === 'agent').length;
    return { all: sellers.length, customer, supplier, other };
  }, [sellers]);

  const filteredParties = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return sellers.filter((s) => {
      const pType = s.partyType || 'customer';
      if (partyFilter !== 'all' && pType !== partyFilter) return false;
      if (!q) return true;
      return (
        s.shopName.toLowerCase().includes(q) ||
        s.ownerName.toLowerCase().includes(q) ||
        s.marketArea.toLowerCase().includes(q) ||
        s.whatsappPhone.toLowerCase().includes(q) ||
        (s.panVatNo || '').toLowerCase().includes(q)
      );
    });
  }, [partyFilter, searchTerm, sellers]);

  const handleCreateParty = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!shopName.trim() || !ownerName.trim() || whatsappPhone.trim().length < 8 || !marketArea.trim()) {
      setError('Please complete Firm/Shop Name, Contact Person, WhatsApp Phone, and Market/City.');
      return;
    }
    setSubmitting(true);
    try {
      await addSeller({
        partyType,
        shopName,
        ownerName,
        whatsappPhone,
        panVatNo,
        marketArea,
        creditLimit: Number(creditLimit) || 0,
        paymentTermsDays: Number(paymentTermsDays) || 7,
        openingUdhaar: Number(openingUdhaar) || 0,
        autoCreateSubledger,
      });
      setShopName('');
      setOwnerName('');
      setWhatsappPhone('');
      setPanVatNo('');
      setMarketArea('');
      setOpeningUdhaar('0');
      setShowModal(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register party.');
    } finally {
      setSubmitting(false);
    }
  };

  const targetControlGlLabel =
    partyType === 'customer'
      ? 'GL 1100 · Sundry Debtors (Dr)'
      : partyType === 'transporter'
        ? 'GL 2100 · Truck Bhada Payable (Cr)'
        : 'GL 2001 · Sundry Creditors (Cr)';

  return (
    <div className="space-y-6">
      {/* Header + Filter Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            Parties & Customers Master ({sellers.length})
          </h2>
          <p className="text-xs text-slate-500">
            Unified master directory for bulk market buyers, import suppliers, transporters & Bhansar agents — auto-linked to accounting subledgers
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowModal(true)}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap min-h-[40px]"
        >
          <Plus className="h-4 w-4" />
          <span>Add Party / Customer</span>
        </button>
      </div>

      {/* Segmented Party Type Tabs + Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all' as const, label: `All Parties (${counts.all})` },
            { id: 'customer' as const, label: `Customers (${counts.customer})` },
            { id: 'supplier' as const, label: `Suppliers (${counts.supplier})` },
            { id: 'transporter' as const, label: 'Transporters' },
            { id: 'agent' as const, label: 'Bhansar Agents' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPartyFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                partyFilter === tab.id
                  ? 'bg-[#0D241C] text-white'
                  : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search firm, owner, PAN..."
            aria-label="Search parties and customers"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs sm:w-56"
          />
        </div>
      </div>

      {/* Party Cards Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filteredParties.map((s) => {
          const pType: PartyType = s.partyType || 'customer';
          const linkedSub = s.subledgerId ? subledgerById.get(s.subledgerId) : undefined;
          return (
            <div
              key={s.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#15803D]">
                      {PARTY_LABELS[pType]}
                    </div>
                    <h3 className="mt-0.5 font-display text-sm font-bold text-slate-900 truncate">
                      {s.shopName}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {s.ownerName} · {s.marketArea}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-semibold capitalize shrink-0 ${
                      s.status === 'active' ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {s.status}
                  </span>
                </div>

                <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5" /> WhatsApp
                    </span>
                    <span className="font-mono font-medium text-slate-800">{s.whatsappPhone}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">PAN / VAT No.</span>
                    <span className="font-mono text-slate-800">{s.panVatNo || 'Not provided'}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Payment Terms</span>
                    <span className="font-mono text-slate-800">
                      Net {s.paymentTermsDays ?? 7} days
                    </span>
                  </div>
                  {linkedSub && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Subledger</span>
                      <span className="font-mono font-semibold text-slate-800">
                        {linkedSub.code} (GL {linkedSub.glAccountCode})
                      </span>
                    </div>
                  )}
                  {pType === 'customer' && (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">Credit Limit</span>
                        <span className="font-mono text-slate-800 tabular-nums">
                          {formatNpr(s.creditLimit)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">Current Udhaar</span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          {formatNpr(s.currentUdhaar)}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <div className="flex items-center gap-3">
                  {linkedSub && onInspectSubledger && (
                    <button
                      type="button"
                      onClick={() => onInspectSubledger(linkedSub.id)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D] hover:underline"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      <span>Subledger</span>
                    </button>
                  )}
                  {pType === 'customer' && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSellerId(s.id);
                        setPortalView('seller');
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:underline"
                    >
                      <Store className="h-3.5 w-3.5" />
                      <span>Portal</span>
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void toggleSellerStatus(s.id)}
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {s.status === 'active' ? 'Put on Hold' : 'Activate'}
                </button>
              </div>
            </div>
          );
        })}
        {filteredParties.length === 0 && (
          <div className="col-span-full rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            No parties match the selected filter.
          </div>
        )}
      </div>

      {/* Add Party / Customer Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Create Party / Customer Account
                </h3>
                <p className="text-xs text-slate-500">
                  Register a wholesale customer, import supplier, transporter, or Bhansar agent
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label="Close register party modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateParty} className="space-y-4 p-5">
              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div>
                <label htmlFor="pty-type" className="block text-xs font-semibold text-slate-700">
                  Party Role / Category
                </label>
                <select
                  id="pty-type"
                  value={partyType}
                  onChange={(e) => setPartyType(e.target.value as PartyType)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="customer">Customer / Trade Buyer (Sundry Debtor)</option>
                  <option value="supplier">Supplier / Distributor (Sundry Creditor)</option>
                  <option value="transporter">Transporter / Logistics Syndicate (Bhada Payable)</option>
                  <option value="agent">Border Bhansar / Clearing Agent</option>
                </select>
              </div>

              <div>
                <label htmlFor="sel-shop" className="block text-xs font-semibold text-slate-700">
                  Firm / Pasal / Company Name
                </label>
                <input
                  id="sel-shop"
                  type="text"
                  required
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="e.g. New Road Book & Stationery Mart / Chabahil Traders"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="sel-owner" className="block text-xs font-semibold text-slate-700">
                    Proprietor / Contact Person
                  </label>
                  <input
                    id="sel-owner"
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="e.g. Santosh Karki"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sel-phone" className="block text-xs font-semibold text-slate-700">
                    WhatsApp Phone
                  </label>
                  <input
                    id="sel-phone"
                    type="text"
                    required
                    value={whatsappPhone}
                    onChange={(e) => setWhatsappPhone(e.target.value)}
                    placeholder="98510XXXXX"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="sel-area" className="block text-xs font-semibold text-slate-700">
                    Market / Mandi / City
                  </label>
                  <input
                    id="sel-area"
                    type="text"
                    required
                    value={marketArea}
                    onChange={(e) => setMarketArea(e.target.value)}
                    placeholder="e.g. Kalimati / Pokhara / Siliguri"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sel-pan" className="block text-xs font-semibold text-slate-700">
                    PAN / VAT / GST No. (Optional)
                  </label>
                  <input
                    id="sel-pan"
                    type="text"
                    value={panVatNo}
                    onChange={(e) => setPanVatNo(e.target.value)}
                    placeholder="e.g. 609812345"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label htmlFor="sel-limit" className="block text-xs font-semibold text-slate-700">
                    Credit Limit (Rs.)
                  </label>
                  <input
                    id="sel-limit"
                    type="number"
                    min="0"
                    value={creditLimit}
                    onChange={(e) => setCreditLimit(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="sel-terms" className="block text-xs font-semibold text-slate-700">
                    Terms (Days)
                  </label>
                  <input
                    id="sel-terms"
                    type="number"
                    min="0"
                    value={paymentTermsDays}
                    onChange={(e) => setPaymentTermsDays(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="sel-opening" className="block text-xs font-semibold text-slate-700">
                    Opening Bal (Rs.)
                  </label>
                  <input
                    id="sel-opening"
                    type="number"
                    min="0"
                    value={openingUdhaar}
                    onChange={(e) => setOpeningUdhaar(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCreateSubledger}
                  onChange={(e) => setAutoCreateSubledger(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#15803D]"
                />
                <span>
                  <strong className="font-semibold text-slate-900">
                    Auto-create linked Accounting Subledger
                  </strong>
                  <span className="block text-slate-500">
                    Automatically registers a dedicated subledger under {targetControlGlLabel}.
                  </span>
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                >
                  {submitting ? 'Saving...' : 'Create Party Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
