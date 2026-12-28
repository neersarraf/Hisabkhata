import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Download,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  Smartphone,
  Truck,
  UserPlus,
  Users,
} from 'lucide-react';
import { useMandiStore } from '../context/MandiStoreContext';
import { buildApkDownloadLinks } from '../utils/updateLogic';
import { PWAInstallButton } from './PWAInstallButton';

export const AuthGate: React.FC = () => {
  const { settings, signInWithGoogle, signInWithPassword, registerNewUser, startDemoMode } = useMandiStore();
  const apkLinks = buildApkDownloadLinks(settings.githubRepo, settings.customDomain);

  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [showPassword, setShowPassword] = useState(false);

  // Login form state
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register form state
  const [regName, setRegName] = useState('');
  const [regIdentifier, setRegIdentifier] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [regNote, setRegNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isClaimingAdminUsername = regIdentifier.trim().toLowerCase() === 'admin';

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      await signInWithPassword(loginIdentifier, loginPassword);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      await registerNewUser({
        displayName: regName,
        identifier: regIdentifier,
        password: regPassword,
        confirmPassword: regConfirm,
        phone: regPhone,
        requestedNote: regNote,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Account creation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="border-b border-slate-200 bg-white pt-safe">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 py-3.5">
          <span className="font-display text-lg font-bold tracking-tight text-[#0D241C] whitespace-nowrap shrink-0">
            VyaparKhata Cloud
          </span>
          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton variant="topbar" />
            <button
              type="button"
              onClick={() => {
                setAuthTab(authTab === 'login' ? 'register' : 'login');
                setErrorMsg(null);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
            >
              {authTab === 'login' ? 'Create New User' : 'Back to Sign In'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 sm:px-6 py-5 pb-10 pb-safe lg:py-12">
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-10">
          {/* Left on desktop, below Login Card on mobile */}
          <div className="order-2 flex flex-col justify-center lg:order-1 lg:col-span-6 lg:pt-4">
            <p className="text-xs font-semibold text-[#15803D]">
              Nepal Multi-Business Trading &amp; Shop ERP · 26 Cloud Tables
            </p>
            <h1 className="mt-2.5 font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              Wholesale trading, stationery shop billing, and Udhaar Khata in one secured ERP.
            </h1>
            <p className="mt-4 max-w-xl text-sm sm:text-base leading-relaxed text-slate-600">
              Sign in with your Username &amp; Password or create a new user account. Every newly registered user waits for Admin approval before accessing business data.
            </p>

            <div className="mt-6 space-y-3 border-t border-slate-200 pt-5">
              <div className="flex items-start gap-3">
                <Truck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                <p className="text-xs leading-relaxed text-slate-600">
                  <strong className="text-slate-900">Purchases, Stock &amp; Multi-Godowns:</strong> Bhansar landed cost, FIFO stock batches, quotations, and inter-godown transfers.
                </p>
              </div>
              <div className="flex items-start gap-3">
                <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                <p className="text-xs leading-relaxed text-slate-600">
                  <strong className="text-slate-900">Complete Accounting &amp; Data Safety:</strong> GL, Subledgers, Rojmel, Cheques/PDC, Fixed Assets, Audit Trail, Period Locks &amp; Verified Backups.
                </p>
              </div>
              <div className="flex items-start gap-3">
                <Users className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                <p className="text-xs leading-relaxed text-slate-600">
                  <strong className="text-slate-900">Admin-Approved Access Control:</strong> Only the Admin can approve new users, assign roles, or revoke access at any time.
                </p>
              </div>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => startDemoMode('admin')}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors min-h-[42px]"
              >
                <span>Open Local Workspace</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </button>
              <button
                type="button"
                onClick={() => startDemoMode('seller')}
                className="inline-flex items-center gap-1.5 px-2 py-2 text-xs font-semibold text-[#15803D] hover:underline"
              >
                <Smartphone className="h-4 w-4" />
                <span>Buyer Portal Preview</span>
              </button>
              <a
                href={apkLinks.directApkUrl}
                download="VyaparKhata.apk"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-[#15803D] hover:bg-emerald-100 transition-colors min-h-[42px]"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>Download Android APK</span>
              </a>
            </div>
          </div>

          {/* Right on desktop, First above-the-fold on mobile */}
          <div className="order-1 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs lg:order-2 lg:col-span-6">
            {/* Mode Switcher Tabs */}
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'login'}
                onClick={() => {
                  setAuthTab('login');
                  setErrorMsg(null);
                }}
                className={`inline-flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-bold transition-colors min-h-[40px] ${
                  authTab === 'login'
                    ? 'bg-[#0D241C] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'register'}
                onClick={() => {
                  setAuthTab('register');
                  setErrorMsg(null);
                }}
                className={`inline-flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-bold transition-colors min-h-[40px] ${
                  authTab === 'register'
                    ? 'bg-[#15803D] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Create New User</span>
              </button>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs leading-relaxed text-red-700"
              >
                {errorMsg}
              </div>
            )}

            {authTab === 'login' ? (
              <form onSubmit={handleLoginSubmit} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="auth-login-id" className="block text-xs font-semibold text-slate-700">
                    Username or Email
                  </label>
                  <input
                    id="auth-login-id"
                    type="text"
                    required
                    autoComplete="username"
                    value={loginIdentifier}
                    onChange={(e) => setLoginIdentifier(e.target.value)}
                    placeholder="e.g. admin or staff_name"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#15803D] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="auth-login-password" className="block text-xs font-semibold text-slate-700">
                    Password
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="auth-login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:border-[#15803D] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-2.5 rounded p-1 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#15803D] px-5 py-3 text-sm font-semibold text-white hover:bg-[#166534] transition-colors disabled:opacity-60 min-h-[46px]"
                >
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>{busy ? 'Signing in...' : 'Sign In to Cloud ERP'}</span>
                </button>

                <div className="relative my-4 flex items-center">
                  <div className="flex-1 border-t border-slate-200" />
                  <span className="px-3 text-[11px] font-medium text-slate-400">or optional Google login</span>
                  <div className="flex-1 border-t border-slate-200" />
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void signInWithGoogle()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors min-h-[42px]"
                >
                  <span>Continue with Google Account</span>
                </button>

                <p className="pt-1 text-center text-[11px] text-slate-500">
                  First time logging in as <span className="font-mono font-semibold text-slate-700">admin</span>? Switch to{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('register');
                      setRegIdentifier('admin');
                      setRegName('Primary Admin');
                      setErrorMsg(null);
                    }}
                    className="font-semibold text-[#15803D] hover:underline"
                  >
                    Create New User
                  </button>{' '}
                  to set up your admin password once.
                </p>
              </form>
            ) : (
              <form onSubmit={handleRegisterSubmit} className="mt-5 space-y-3.5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="auth-reg-name" className="block text-xs font-semibold text-slate-700">
                      Full Name
                    </label>
                    <input
                      id="auth-reg-name"
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="e.g. Ram Bahadur"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-reg-id" className="block text-xs font-semibold text-slate-700">
                      Username or Email
                    </label>
                    <input
                      id="auth-reg-id"
                      type="text"
                      required
                      autoComplete="username"
                      value={regIdentifier}
                      onChange={(e) => setRegIdentifier(e.target.value)}
                      placeholder="e.g. ram_counter or admin"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                    />
                  </div>
                </div>

                {isClaimingAdminUsername ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800">
                    Username <span className="font-mono font-bold">admin</span> activates the Primary Admin account (one-time setup; once created, nobody else can register it).
                  </div>
                ) : (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
                    New user accounts are locked in <strong>Pending Approval</strong> until the Admin approves them.
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="auth-reg-phone" className="block text-xs font-semibold text-slate-700">
                      Mobile Number (Optional)
                    </label>
                    <input
                      id="auth-reg-phone"
                      type="tel"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="98XXXXXXXX"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-reg-note" className="block text-xs font-semibold text-slate-700">
                      Shop / Role Note
                    </label>
                    <input
                      id="auth-reg-note"
                      type="text"
                      value={regNote}
                      onChange={(e) => setRegNote(e.target.value)}
                      placeholder="e.g. Stationery counter staff"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="auth-reg-password" className="block text-xs font-semibold text-slate-700">
                      Password
                    </label>
                    <input
                      id="auth-reg-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-reg-confirm" className="block text-xs font-semibold text-slate-700">
                      Confirm Password
                    </label>
                    <input
                      id="auth-reg-confirm"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={regConfirm}
                      onChange={(e) => setRegConfirm(e.target.value)}
                      placeholder="Re-enter password"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#15803D] px-5 py-3 text-sm font-semibold text-white hover:bg-[#166534] transition-colors disabled:opacity-60 min-h-[46px]"
                >
                  <UserPlus className="h-4 w-4 shrink-0" />
                  <span>
                    {busy
                      ? 'Creating account...'
                      : isClaimingAdminUsername
                        ? 'Set Up Primary Admin Account'
                        : 'Create Account & Request Approval'}
                  </span>
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
