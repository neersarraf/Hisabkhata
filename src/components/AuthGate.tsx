import React from 'react';
import { ArrowRight, BookOpen, ShieldCheck, Smartphone, Truck, Users } from 'lucide-react';
import { useMandiStore } from '../context/MandiStoreContext';
import { PWAInstallButton } from './PWAInstallButton';

export const AuthGate: React.FC = () => {
  const { signInWithGoogle, startDemoMode } = useMandiStore();

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
          <span className="font-display text-lg font-bold tracking-tight text-[#0D241C] whitespace-nowrap shrink-0">
            VyaparKhata Cloud
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Purchase &amp; Stock
            </a>
            <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              GL Accounting
            </a>
            <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Khata Ledger
            </a>
            <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Buyer Portal
            </a>
          </nav>
          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton variant="topbar" />
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              Sign in with Google
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-6 py-12 lg:py-16">
        <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
          <div className="flex flex-col justify-center lg:col-span-7">
            <p className="text-xs font-semibold text-[#15803D]">
              Nepal Multi-Business Trading &amp; Shop ERP · PC, Mobile PWA &amp; Android APK
            </p>
            <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl lg:text-5xl">
              Manage wholesale trading, stationery shop entries, stock, and Udhaar Khata in one ERP.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600">
              Built for multi-line Nepal businesses — run wholesale imports, stationery shop billing, FIFO stock
              batches, double-entry GL &amp; Subledgers, and one-tap WhatsApp bills from one cloud workspace.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#15803D] px-5 py-3 text-sm font-semibold text-white hover:bg-[#166534] transition-colors whitespace-nowrap min-h-[48px]"
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Sign in with Google (Live Cloud DB)</span>
              </button>
              <button
                type="button"
                onClick={() => startDemoMode('admin')}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap min-h-[48px]"
              >
                <span>Open Interactive Admin Demo</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
            </div>

            <div className="mt-4">
              <button
                type="button"
                onClick={() => startDemoMode('seller')}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#15803D] hover:underline"
              >
                <Smartphone className="h-4 w-4" />
                <span>Or preview the mobile Buyer &amp; Party Portal directly</span>
              </button>
            </div>
          </div>

          <div
            id="capabilities"
            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5"
          >
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Complete Multi-Business ERP Suite
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Everything tested on AI Studio cloud today, ready for your custom domain &amp; Android APK tomorrow.
              </p>

              <div className="mt-6 divide-y divide-slate-100">
                <div className="flex items-start gap-3.5 py-3.5">
                  <Truck className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Purchase, Landed Costing &amp; Multi-Item Stock</h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                      Track stationery shop supplies, local stock, and import truckloads with Bhada, Bhansar, and FIFO batches.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3.5 py-3.5">
                  <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">GL, Subledgers &amp; Udhaar Khata Ledger</h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                      Chart of Accounts, party subledgers, balanced vouchers, Trial Balance, P&amp;L, and one-tap WhatsApp bills.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3.5 py-3.5">
                  <Users className="mt-0.5 h-5 w-5 shrink-0 text-[#15803D]" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Buyer &amp; Wholesale Ordering Portal</h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                      Trade customers check live catalog rates, submit bulk orders, and track their own Khata statements.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 border-t border-slate-100 pt-4 text-xs text-slate-500 flex items-center justify-between">
              <span>Firebase Firestore Enterprise</span>
              <span>PWA + Android TWA Ready</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
