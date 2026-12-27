import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type { UserRole } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import { extractDisplayUsername, isBootstrappedAdminEmail } from '../utils/authLogic';

export const UserApprovalsView: React.FC = () => {
  const {
    mode,
    firebaseUser,
    userProfiles,
    sellers,
    approveUserAccount,
    rejectUserAccount,
    createDemoPendingUser,
  } = useMandiStore();

  const [roleSelections, setRoleSelections] = useState<Record<string, UserRole>>({});
  const [sellerSelections, setSellerSelections] = useState<Record<string, string>>({});
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Local test signup modal (visible in Local Workspace mode)
  const [showDemoSignup, setShowDemoSignup] = useState(false);
  const [demoName, setDemoName] = useState('');
  const [demoUsername, setDemoUsername] = useState('');
  const [demoPhone, setDemoPhone] = useState('');
  const [demoNote, setDemoNote] = useState('');

  const pendingUsers = useMemo(
    () => userProfiles.filter((u) => u.approvalStatus === 'pending'),
    [userProfiles]
  );
  const approvedUsers = useMemo(
    () => userProfiles.filter((u) => u.approvalStatus === 'approved'),
    [userProfiles]
  );
  const rejectedUsers = useMemo(
    () => userProfiles.filter((u) => u.approvalStatus === 'rejected'),
    [userProfiles]
  );
  const adminUsersCount = useMemo(
    () => approvedUsers.filter((u) => u.role === 'admin').length,
    [approvedUsers]
  );

  const handleApprove = async (uid: string, defaultRole: UserRole = 'seller') => {
    setErrorMsg(null);
    setBusyUid(uid);
    try {
      const assignedRole = roleSelections[uid] || defaultRole;
      const linkedSellerId = assignedRole === 'seller' ? sellerSelections[uid] || '' : '';
      await approveUserAccount(uid, assignedRole, linkedSellerId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleReject = async (uid: string) => {
    setErrorMsg(null);
    setBusyUid(uid);
    try {
      await rejectUserAccount(uid);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleCreateDemoSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await createDemoPendingUser({
        displayName: demoName,
        username: demoUsername,
        phone: demoPhone,
        requestedNote: demoNote,
      });
      setShowDemoSignup(false);
      setDemoName('');
      setDemoUsername('');
      setDemoPhone('');
      setDemoNote('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add signup request.');
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Pending Approval
          </div>
          <div
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              pendingUsers.length > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {pendingUsers.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Blocked until Admin approves</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Approved Users
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#15803D]">
            {approvedUsers.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Active ERP &amp; Buyer accounts</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Admin Accounts
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {adminUsersCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">Full ERP &amp; approval rights</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Declined / Suspended
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-700">
            {rejectedUsers.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Access revoked by Admin</div>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
        >
          {errorMsg}
        </div>
      )}

      {/* Pending Approval Queue */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-amber-600" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Pending New User Requests ({pendingUsers.length})
            </h2>
          </div>
          {mode === 'demo' && (
            <button
              type="button"
              onClick={() => setShowDemoSignup(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] min-h-[36px]"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Add Test Signup Request</span>
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Applicant</th>
                <th className="px-4 py-3">Contact &amp; Note</th>
                <th className="px-4 py-3">Assign Role</th>
                <th className="px-4 py-3">Link Buyer Party (Optional)</th>
                <th className="px-4 py-3 text-right">Admin Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pendingUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No pending signup requests right now. New users who register will appear here for your approval.
                  </td>
                </tr>
              ) : (
                pendingUsers.map((u) => {
                  const selectedRole = roleSelections[u.uid] || 'seller';
                  const selectedSeller = sellerSelections[u.uid] || '';
                  return (
                    <tr key={u.uid} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{u.displayName}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          @{u.username || extractDisplayUsername(u.email)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-slate-700">{u.phone || u.email}</div>
                        {u.requestedNote && (
                          <div className="text-[11px] text-slate-500">{u.requestedNote}</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <select
                          aria-label={`Assign role for ${u.displayName}`}
                          value={selectedRole}
                          onChange={(e) =>
                            setRoleSelections((prev) => ({
                              ...prev,
                              [u.uid]: e.target.value as UserRole,
                            }))
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                        >
                          <option value="seller">Buyer / Party Portal</option>
                          <option value="admin">Full ERP Admin</option>
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        {selectedRole === 'seller' ? (
                          <select
                            aria-label={`Link party for ${u.displayName}`}
                            value={selectedSeller}
                            onChange={(e) =>
                              setSellerSelections((prev) => ({ ...prev, [u.uid]: e.target.value }))
                            }
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                          >
                            <option value="">No party linked</option>
                            {sellers.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.shopName}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-[11px] text-slate-400">Full ERP access</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={busyUid === u.uid}
                            onClick={() => void handleApprove(u.uid, selectedRole)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#15803D] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyUid === u.uid}
                            onClick={() => void handleReject(u.uid)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* All Registered Users Directory */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#15803D]" />
            <h2 className="font-display text-base font-bold text-slate-900">
              All Registered Users &amp; Access Controls
            </h2>
          </div>
          <span className="text-xs font-medium text-slate-500">
            {userProfiles.length} total accounts
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">User &amp; Username</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Approved By</th>
                <th className="px-4 py-3 text-right">Manage Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {userProfiles.map((u) => {
                const isPrimaryAdmin =
                  isBootstrappedAdminEmail(u.email, true) || u.uid === firebaseUser?.uid;
                return (
                  <tr key={u.uid} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{u.displayName}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        @{u.username || extractDisplayUsername(u.email)} · {u.phone || u.email}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase ${
                          u.role === 'admin'
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {u.role === 'admin' ? <ShieldCheck className="h-3 w-3" /> : <UserCheck className="h-3 w-3" />}
                        <span>{u.role === 'admin' ? 'Admin' : 'Buyer Portal'}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase ${
                          u.approvalStatus === 'approved'
                            ? 'bg-emerald-50 text-emerald-700'
                            : u.approvalStatus === 'rejected'
                              ? 'bg-red-50 text-red-700'
                              : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {u.approvalStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{u.approvedBy || '—'}</td>
                    <td className="px-4 py-3 text-right">
                      {isPrimaryAdmin ? (
                        <span className="text-[11px] font-semibold text-slate-400">Primary Admin</span>
                      ) : (
                        <div className="flex items-center justify-end gap-1.5">
                          {u.approvalStatus !== 'approved' ? (
                            <button
                              type="button"
                              disabled={busyUid === u.uid}
                              onClick={() => void handleApprove(u.uid, u.role)}
                              className="rounded-md bg-[#15803D] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#166534]"
                            >
                              Approve
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyUid === u.uid}
                              onClick={() => void handleReject(u.uid)}
                              className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                            >
                              Revoke
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Firebase Email/Password Setup Info */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="font-display text-sm font-bold text-slate-900">
          Cloud Username &amp; Password Setup Note
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
          Ensure <strong>Email/Password</strong> sign-in is enabled once in{' '}
          <span className="font-mono text-slate-800">Firebase Console → Authentication → Sign-in method</span>.
          Username <span className="font-mono font-bold text-slate-900">admin</span> maps to{' '}
          <span className="font-mono text-slate-800">admin@vyaparkhata.local</span> and is automatically recognized as Primary Admin when claimed for the first time. All other new accounts remain locked until approved here.
        </p>
      </section>

      {/* Demo Signup Modal */}
      {showDemoSignup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="font-display text-base font-bold text-slate-900">
                Simulate New User Signup Request
              </h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowDemoSignup(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateDemoSignup} className="space-y-3.5 p-5">
              <div>
                <label htmlFor="demo-usr-name" className="block text-xs font-semibold text-slate-700">
                  Full Name
                </label>
                <input
                  id="demo-usr-name"
                  type="text"
                  required
                  value={demoName}
                  onChange={(e) => setDemoName(e.target.value)}
                  placeholder="e.g. Sita Sharma"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="demo-usr-id" className="block text-xs font-semibold text-slate-700">
                  Username
                </label>
                <input
                  id="demo-usr-id"
                  type="text"
                  required
                  value={demoUsername}
                  onChange={(e) => setDemoUsername(e.target.value)}
                  placeholder="e.g. sita_counter"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="demo-usr-phone" className="block text-xs font-semibold text-slate-700">
                  Phone
                </label>
                <input
                  id="demo-usr-phone"
                  type="tel"
                  value={demoPhone}
                  onChange={(e) => setDemoPhone(e.target.value)}
                  placeholder="9841000001"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="demo-usr-note" className="block text-xs font-semibold text-slate-700">
                  Note
                </label>
                <input
                  id="demo-usr-note"
                  type="text"
                  value={demoNote}
                  onChange={(e) => setDemoNote(e.target.value)}
                  placeholder="Stationery shop staff"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDemoSignup(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
                >
                  Create Pending Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
