import React, { useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { usePlatformTenant } from '../context/PlatformTenantContext';

export const MasterAdminAuthGate: React.FC = () => {
  const {
    masterAuthReady,
    signInMasterPassword,
    signInMasterGoogle,
    claimMasterAdminAccount,
    startMasterLocalMode,
    navigateTo,
  } = usePlatformTenant();

  const [tab, setTab] = useState<'login' | 'claim'>('login');
  const [identifier, setIdentifier] = useState('masteradmin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('Master Administrator');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handlePasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!identifier.trim() || !password) {
      setErrorMsg('Enter Master Admin username/email and password.');
      return;
    }
    setSubmitting(true);
    try {
      await signInMasterPassword(identifier.trim(), password);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Master Admin sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaimMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await claimMasterAdminAccount(password, displayName.trim());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not initialize Master Admin account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      await signInMasterGoogle();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Master sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col lg:flex-row">
      {/* Left Executive Control Plane Brand Panel */}
      <aside className="hidden lg:flex lg:w-[44%] xl:w-[42%] flex-col justify-between p-12 border-r border-slate-800/80 bg-slate-950 relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, rgba(16, 185, 129, 0.22), transparent 50%), radial-gradient(circle at 80% 80%, rgba(56, 189, 248, 0.14), transparent 45%)',
          }}
        />
        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-10">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-400">
                VyaparKhata Platform
              </p>
              <h1 className="text-xl font-bold tracking-tight text-white">
                Master Admin Control Plane
              </h1>
            </div>
          </div>

          <h2 className="text-3xl font-bold tracking-tight text-white leading-tight mb-4">
            Provision client companies, logos, licenses &amp; corporate admins from one command center.
          </h2>
          <p className="text-sm text-slate-400 leading-relaxed max-w-md mb-10">
            This administrative portal is completely isolated from client ERP workspaces. Every client
            company receives its own branding, license policy, seat quota, and data boundary.
          </p>

          <div className="space-y-4 max-w-md">
            <div className="flex items-start gap-3.5 p-4 rounded-xl bg-slate-900/70 border border-slate-800">
              <Building2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-white">Client Branding &amp; Company Registry</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Configure legal name, company logo, PAN/VAT number, address, and invoice headers.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5 p-4 rounded-xl bg-slate-900/70 border border-slate-800">
              <KeyRound className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-white">License Keys &amp; Read-Only Governance</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Issue keys, set user seat limits, renew expiry dates, or suspend access into Read-Only mode.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5 p-4 rounded-xl bg-slate-900/70 border border-slate-800">
              <UserCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-white">Corporate Admin Provisioning</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  Create client admin credentials directly and share a one-click onboarding handover card.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-500 border-t border-slate-800/80 pt-6">
          <span>Route: /admin/login</span>
          <span>Multi-Tenant SaaS Registry</span>
        </div>
      </aside>

      {/* Right Authentication Area */}
      <main className="flex-1 flex flex-col items-center justify-center p-5 sm:p-8 bg-slate-900/40">
        <div className="w-full max-w-md">
          <div className="mb-5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => navigateTo('client_erp')}
              className="inline-flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              Return to Client ERP
            </button>
            <span className="text-[11px] font-mono text-emerald-400">/admin/login</span>
          </div>

          <div className="rounded-2xl bg-white text-slate-900 shadow-2xl border border-slate-200 overflow-hidden">
            {/* Header */}
            <div className="px-6 pt-6 pb-5 border-b border-slate-100 bg-slate-50/70">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-slate-900 text-emerald-400 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 leading-tight">
                    Master Admin Login
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Platform owner access only — restricted control plane
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-1.5 p-1 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setErrorMsg('');
                  }}
                  className={`py-2 px-3 rounded-md text-xs font-semibold transition-all whitespace-nowrap ${
                    tab === 'login'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Master Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('claim');
                    setErrorMsg('');
                  }}
                  className={`py-2 px-3 rounded-md text-xs font-semibold transition-all whitespace-nowrap ${
                    tab === 'claim'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  First-Time Setup
                </button>
              </div>
            </div>

            <div className="p-6 space-y-5">
              {errorMsg && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
                  {errorMsg}
                </div>
              )}

              {tab === 'login' ? (
                <form onSubmit={handlePasswordSignIn} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Master Admin ID or Email
                    </label>
                    <input
                      type="text"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="masteradmin or admin"
                      autoComplete="username"
                      className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter Master password"
                        autoComplete="current-password"
                        className="w-full h-11 pl-3.5 pr-10 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !masterAuthReady}
                    className="w-full h-11 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Lock className="w-4 h-4 text-emerald-400" />
                    {submitting ? 'Verifying Master Access...' : 'Sign In to Master Console'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleClaimMaster} className="space-y-4">
                  <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-3">
                    First-time cloud initialization creates the primary{' '}
                    <span className="font-mono font-semibold text-slate-900">masteradmin</span> login
                    in Firebase Authentication.
                  </p>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Master Admin Display Name
                    </label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Set Password (min 6 chars)
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password"
                      className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Confirm Password
                    </label>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                      className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || !masterAuthReady}
                    className="w-full h-11 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    {submitting ? 'Creating Master Account...' : 'Initialize Master Admin Account'}
                  </button>
                </form>
              )}

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
                  <span className="bg-white px-2.5 text-slate-400 font-semibold">or</span>
                </div>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={submitting || !masterAuthReady}
                  className="w-full h-10 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  Sign in with Google (Owner Account)
                </button>

                <button
                  type="button"
                  onClick={startMasterLocalMode}
                  className="w-full h-10 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100/70 text-emerald-800 text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Open Master Console (Local Preview)
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
