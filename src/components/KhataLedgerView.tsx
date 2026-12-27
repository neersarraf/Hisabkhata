import React, { useState } from 'react';
import { Banknote, BookOpen, MessageCircle, Search, X } from 'lucide-react';
import type { LedgerEntry, Seller } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import { computeKhataAging, formatNpr, getSellerDueDays } from '../utils/mandiLogic';
import {
  buildWhatsAppJamaReceiptText,
  buildWhatsAppReminderText,
  buildWhatsAppUrl,
} from '../utils/whatsapp';

export const KhataLedgerView: React.FC = () => {
  const { sellers, ledgerEntries, settings, recordCashJama } = useMandiStore();
  const [filter, setFilter] = useState<'all' | 'due' | 'overdue' | 'settled'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSellerId, setSelectedSellerId] = useState<string | null>(null);

  // Cash Jama Modal State
  const [jamaSeller, setJamaSeller] = useState<Seller | null>(null);
  const [jamaAmount, setJamaAmount] = useState('');
  const [jamaNote, setJamaNote] = useState('Cash Vasuli received at godown');
  const [jamaError, setJamaError] = useState('');
  const [recentJamaReceipt, setRecentJamaReceipt] = useState<{
    entry: LedgerEntry;
    seller: Seller;
  } | null>(null);

  const customerSellers = sellers.filter((s) => (s.partyType || 'customer') === 'customer');
  const aging = computeKhataAging(customerSellers);

  const filteredSellers = customerSellers.filter((s) => {
    const dueDays = getSellerDueDays(s);
    if (filter === 'due' && s.currentUdhaar <= 0) return false;
    if (filter === 'overdue' && (s.currentUdhaar <= 0 || dueDays < 15)) return false;
    if (filter === 'settled' && s.currentUdhaar > 0) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        s.shopName.toLowerCase().includes(q) ||
        s.ownerName.toLowerCase().includes(q) ||
        s.marketArea.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const visibleLedger = selectedSellerId
    ? ledgerEntries.filter((e) => e.sellerId === selectedSellerId)
    : ledgerEntries;

  const selectedSeller = selectedSellerId ? sellers.find((s) => s.id === selectedSellerId) : null;

  const handleSubmitJama = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jamaSeller) return;
    setJamaError('');
    const amt = Number(jamaAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setJamaError('Enter a valid Cash (Nagad) Jama amount greater than zero.');
      return;
    }
    const entry = await recordCashJama(jamaSeller.id, amt, jamaNote);
    const updatedSeller: Seller = {
      ...jamaSeller,
      currentUdhaar: Math.max(0, jamaSeller.currentUdhaar - Math.round(amt)),
    };
    setJamaSeller(null);
    setJamaAmount('');
    setRecentJamaReceipt({ entry, seller: updatedSeller });
  };

  return (
    <div className="space-y-6">
      {/* Aging Summary Strip */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-2 divide-y divide-slate-200 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Total Market Udhaar</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {formatNpr(aging.totalUdhaar)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Cash &amp; Khata mode active</div>
          </div>
          <div className="p-5 border-l border-slate-200 lg:border-l-0">
            <div className="text-xs font-medium text-slate-500">0–7 Days Active</div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
              {formatNpr(aging.bucket0To7)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Normal weekly mandi cycle</div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">8–15 Days Follow-Up</div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-amber-700 tabular-nums">
              {formatNpr(aging.bucket8To15)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Send WhatsApp reminder</div>
          </div>
          <div className="p-5 border-l border-slate-200 lg:border-l-0">
            <div className="text-xs font-medium text-slate-500">15+ Days Overdue</div>
            <div className="mt-1.5 font-mono text-xl font-semibold text-red-700 tabular-nums">
              {formatNpr(aging.bucket15Plus)}
            </div>
            <div className="mt-1 text-xs text-red-700">
              {aging.overdueSellerCount} parties overdue
            </div>
          </div>
        </div>
      </section>

      {/* Instant WhatsApp Jama Receipt Banner */}
      {recentJamaReceipt && (
        <div className="flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-emerald-950">
            <strong>Cash Jama Recorded ({recentJamaReceipt.entry.referenceNo}):</strong>{' '}
            {formatNpr(recentJamaReceipt.entry.amount)} from {recentJamaReceipt.seller.shopName}. Remaining Khata:{' '}
            <strong className="font-mono">{formatNpr(recentJamaReceipt.entry.balanceAfter)}</strong>.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={buildWhatsAppUrl(
                recentJamaReceipt.seller.whatsappPhone,
                buildWhatsAppJamaReceiptText(
                  recentJamaReceipt.entry,
                  recentJamaReceipt.seller,
                  settings
                )
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>Send WhatsApp Receipt</span>
            </a>
            <button
              type="button"
              onClick={() => setRecentJamaReceipt(null)}
              aria-label="Dismiss Jama receipt banner"
              className="rounded-lg p-1.5 text-emerald-800 hover:bg-emerald-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          {(
            [
              ['all', 'All Khatas'],
              ['due', 'Has Udhaar'],
              ['overdue', 'Overdue 15d+'],
              ['settled', 'Settled'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setFilter(val)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap min-h-[34px] ${
                filter === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by buyer or mandi..."
            aria-label="Search Khata accounts"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 min-h-[40px]"
          />
        </div>
      </div>

      {/* Buyer Khata Accounts Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-5 py-3">Buyer Shop &amp; WhatsApp</th>
                <th className="px-4 py-3">Credit Utilization</th>
                <th className="px-4 py-3 text-right">Current Udhaar</th>
                <th className="px-5 py-3 text-right">Collection Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSellers.map((s) => {
                const dueDays = getSellerDueDays(s);
                const utilPct = s.creditLimit > 0 ? Math.min(100, Math.round((s.currentUdhaar / s.creditLimit) * 100)) : 0;
                const reminderHref = buildWhatsAppUrl(
                  s.whatsappPhone,
                  buildWhatsAppReminderText(s, dueDays, settings)
                );

                return (
                  <tr key={s.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="px-5 py-3.5">
                      <button
                        type="button"
                        onClick={() => setSelectedSellerId(selectedSellerId === s.id ? null : s.id)}
                        className="text-left group"
                      >
                        <div className="font-semibold text-slate-900 group-hover:text-[#15803D]">
                          {s.shopName}
                        </div>
                        <div className="text-xs text-slate-500">
                          {s.ownerName} · {s.whatsappPhone} · {s.marketArea}
                        </div>
                      </button>
                    </td>
                    <td className="px-4 py-3.5 w-52">
                      <div className="flex justify-between font-mono text-[11px] text-slate-600 tabular-nums">
                        <span>{utilPct}% of limit</span>
                        <span>{formatNpr(s.creditLimit)}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            utilPct >= 90 ? 'bg-red-600' : utilPct >= 70 ? 'bg-amber-500' : 'bg-[#15803D]'
                          }`}
                          style={{ width: `${utilPct}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                      <div className="text-sm font-bold text-slate-900">{formatNpr(s.currentUdhaar)}</div>
                      <div
                        className={`text-[11px] ${
                          s.currentUdhaar === 0
                            ? 'text-emerald-700'
                            : dueDays >= 15
                              ? 'text-red-700 font-semibold'
                              : 'text-slate-500'
                        }`}
                      >
                        {s.currentUdhaar === 0 ? 'Clear' : `${dueDays}d outstanding`}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setJamaSeller(s);
                            setJamaAmount(s.currentUdhaar > 0 ? String(Math.min(50000, s.currentUdhaar)) : '');
                            setJamaError('');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] whitespace-nowrap min-h-[34px]"
                        >
                          <Banknote className="h-3.5 w-3.5" />
                          <span>Record Jama</span>
                        </button>
                        {s.currentUdhaar > 0 && (
                          <a
                            href={reminderHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[34px]"
                          >
                            <MessageCircle className="h-3.5 w-3.5 text-[#15803D]" />
                            <span>Remind</span>
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ledger Statement History */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#15803D]" />
            <h2 className="font-display text-sm font-bold text-slate-900">
              {selectedSeller ? `Khata Statement — ${selectedSeller.shopName}` : 'Recent Khata Ledger Transactions'}
            </h2>
          </div>
          {selectedSeller && (
            <button
              type="button"
              onClick={() => setSelectedSellerId(null)}
              className="text-xs font-semibold text-[#15803D] hover:underline"
            >
              Show All Parties
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-5 py-3">Date &amp; Ref</th>
                <th className="px-4 py-3">Party &amp; Note</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-5 py-3 text-right">Balance After</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleLedger.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-500">
                    No ledger entries recorded yet.
                  </td>
                </tr>
              ) : (
                visibleLedger.map((entry) => {
                  const isJama = entry.entryType === 'cash_jama';
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3 font-mono text-xs text-slate-600 tabular-nums">
                        <div className="font-semibold text-slate-900">{entry.referenceNo}</div>
                        <div>{entry.entryDate}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{entry.sellerName}</div>
                        <div className="text-xs text-slate-500">{entry.note || 'Khata posting'}</div>
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold">
                        <span className={isJama ? 'text-emerald-700' : 'text-red-700'}>
                          {isJama ? 'Cash Jama (Credit)' : 'Udhaar Bill (Debit)'}
                        </span>
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums ${
                          isJama ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {isJama ? '-' : '+'}
                        {formatNpr(entry.amount)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums">
                        {formatNpr(entry.balanceAfter)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Record Cash Jama Modal */}
      {jamaSeller && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="font-display text-base font-bold text-slate-900">
                Record Cash Jama (Vasuli)
              </h3>
              <button
                type="button"
                onClick={() => setJamaSeller(null)}
                aria-label="Close Cash Jama modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitJama} className="space-y-4 p-5">
              {jamaError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {jamaError}
                </div>
              )}
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs">
                <div className="font-semibold text-slate-900">{jamaSeller.shopName}</div>
                <div className="mt-0.5 text-slate-600">
                  Current Udhaar Due:{' '}
                  <strong className="font-mono text-slate-900">{formatNpr(jamaSeller.currentUdhaar)}</strong>
                </div>
              </div>
              <div>
                <label htmlFor="jama-amount" className="block text-xs font-semibold text-slate-700">
                  Cash Received (Rs.)
                </label>
                <input
                  id="jama-amount"
                  type="number"
                  min="1"
                  required
                  value={jamaAmount}
                  onChange={(e) => setJamaAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
                {jamaSeller.currentUdhaar > 0 && (
                  <button
                    type="button"
                    onClick={() => setJamaAmount(String(jamaSeller.currentUdhaar))}
                    className="mt-1.5 text-xs font-semibold text-[#15803D] hover:underline"
                  >
                    Fill full due ({formatNpr(jamaSeller.currentUdhaar)})
                  </button>
                )}
              </div>
              <div>
                <label htmlFor="jama-note" className="block text-xs font-semibold text-slate-700">
                  Receipt Note
                </label>
                <input
                  id="jama-note"
                  type="text"
                  value={jamaNote}
                  onChange={(e) => setJamaNote(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setJamaSeller(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
                >
                  Save Cash Jama
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
