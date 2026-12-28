import React from 'react';
import { Clock, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useMandiStore } from '../context/MandiStoreContext';
import { extractDisplayUsername } from '../utils/authLogic';

export const PendingApprovalScreen: React.FC = () => {
  const {
    approvalStatus,
    currentUserProfile,
    firebaseUser,
    refreshApprovalStatus,
    logout,
  } = useMandiStore();

  const isRejected = approvalStatus === 'rejected';
  const username =
    currentUserProfile?.username || extractDisplayUsername(firebaseUser?.email);
  const displayName =
    currentUserProfile?.displayName || firebaseUser?.displayName || username;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4 pt-safe pb-safe">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-xs text-center">
        <div
          className={`mx-auto flex h-12 w-12 items-center justify-center rounded-xl ${
            isRejected ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'
          }`}
        >
          {isRejected ? <ShieldAlert className="h-6 w-6" /> : <Clock className="h-6 w-6" />}
        </div>

        <h1 className="mt-4 font-display text-xl font-bold text-slate-900">
          {isRejected ? 'Account Access Declined' : 'Waiting for Admin Approval'}
        </h1>

        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {isRejected
            ? 'Your access request was declined or suspended by the Admin. Please contact the Admin to re-enable your account.'
            : 'Your account has been created successfully. Only the Admin can approve new users — this screen will unlock automatically as soon as your account is approved.'}
        </p>

        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Name</span>
            <span className="font-semibold text-slate-900">{displayName}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Username / Login</span>
            <span className="font-mono font-semibold text-slate-900">{username}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Status</span>
            <span
              className={`rounded-md px-2 py-0.5 text-[11px] font-bold uppercase ${
                isRejected ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
              }`}
            >
              {approvalStatus}
            </span>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
          <button
            type="button"
            onClick={() => void refreshApprovalStatus()}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#15803D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] min-h-[42px]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Check Approval Status</span>
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[42px]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
};
