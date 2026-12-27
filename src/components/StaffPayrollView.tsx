import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, CheckCircle2, Plus, UserCheck, UserX, X } from 'lucide-react';
import type { StaffMember } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import { formatNpr, getTodayIso } from '../utils/mandiLogic';
import { calculatePayrollNetPayable, getBusinessUnitLabel } from '../utils/karobarLogic';

interface StaffPayrollViewProps {
  openAddStaffSignal?: number;
}

export const StaffPayrollView: React.FC<StaffPayrollViewProps> = ({ openAddStaffSignal = 0 }) => {
  const {
    staffMembers,
    payrollEntries,
    activeBusinessUnit,
    businessUnits,
    addStaffMember,
    toggleStaffStatus,
    recordPayrollPayment,
  } = useMandiStore();

  const [subTab, setSubTab] = useState<'roster' | 'payroll'>('roster');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getTodayIso().slice(0, 7));
  const [showAddModal, setShowAddModal] = useState(false);
  const [payingStaff, setPayingStaff] = useState<StaffMember | null>(null);

  // Add Staff Form
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState('Shop Counter & Billing');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffUnitId, setStaffUnitId] = useState<string>(
    activeBusinessUnit !== 'all' ? activeBusinessUnit : 'stationery'
  );
  const [staffSalary, setStaffSalary] = useState('22000');
  const [staffJoinDate, setStaffJoinDate] = useState(getTodayIso());
  const [staffAddress, setStaffAddress] = useState('');
  const [staffError, setStaffError] = useState('');
  const [submittingStaff, setSubmittingStaff] = useState(false);

  // Disburse Payroll Form
  const [payMonthKey, setPayMonthKey] = useState<string>(() => getTodayIso().slice(0, 7));
  const [workingDays, setWorkingDays] = useState('26');
  const [presentDays, setPresentDays] = useState('26');
  const [bonusAdded, setBonusAdded] = useState('0');
  const [advanceDeducted, setAdvanceDeducted] = useState('0');
  const [payMode, setPayMode] = useState<'cash' | 'bank'>('bank');
  const [paidDate, setPaidDate] = useState(getTodayIso());
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState('');
  const [submittingPay, setSubmittingPay] = useState(false);

  useEffect(() => {
    if (openAddStaffSignal > 0) {
      if (activeBusinessUnit !== 'all') setStaffUnitId(activeBusinessUnit);
      setShowAddModal(true);
    }
  }, [openAddStaffSignal, activeBusinessUnit]);

  const scopedStaff = useMemo(() => {
    return staffMembers.filter(
      (s) =>
        activeBusinessUnit === 'all' ||
        s.businessUnitId === activeBusinessUnit ||
        s.businessUnitId === 'shared'
    );
  }, [staffMembers, activeBusinessUnit]);

  const scopedPayroll = useMemo(() => {
    return payrollEntries.filter((p) => {
      if (
        activeBusinessUnit !== 'all' &&
        p.businessUnitId !== activeBusinessUnit &&
        p.businessUnitId !== 'shared'
      ) {
        return false;
      }
      if (selectedMonth && p.monthKey !== selectedMonth) return false;
      return true;
    });
  }, [payrollEntries, activeBusinessUnit, selectedMonth]);

  const activeStaff = scopedStaff.filter((s) => s.status === 'active');
  const paidStaffIdsThisMonth = new Set(scopedPayroll.map((p) => p.staffId));
  const monthlyCommitment = activeStaff.reduce((s, st) => s + st.monthlySalary, 0);
  const disbursedThisMonth = scopedPayroll.reduce((s, p) => s + p.netPayable, 0);
  const pendingCount = activeStaff.filter((s) => !paidStaffIdsThisMonth.has(s.id)).length;

  const payrollPreview = useMemo(() => {
    if (!payingStaff) return null;
    return calculatePayrollNetPayable(
      payingStaff.monthlySalary,
      Number(workingDays) || 26,
      Number(presentDays) || 0,
      Number(bonusAdded) || 0,
      Number(advanceDeducted) || 0
    );
  }, [payingStaff, workingDays, presentDays, bonusAdded, advanceDeducted]);

  const openPayModalFor = (member: StaffMember) => {
    setPayingStaff(member);
    setPayMonthKey(selectedMonth || getTodayIso().slice(0, 7));
    setWorkingDays('26');
    setPresentDays('26');
    setBonusAdded('0');
    setAdvanceDeducted('0');
    setPayMode('bank');
    setPaidDate(getTodayIso());
    setPayNote('');
    setPayError('');
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError('');
    if (!staffName.trim() || !staffRole.trim() || staffPhone.trim().length < 6) {
      setStaffError('Please enter Staff Name, Role, and valid Phone number.');
      return;
    }
    const salary = Number(staffSalary);
    if (!Number.isFinite(salary) || salary < 1) {
      setStaffError('Monthly salary must be greater than zero.');
      return;
    }
    setSubmittingStaff(true);
    try {
      await addStaffMember({
        name: staffName.trim(),
        role: staffRole.trim(),
        phone: staffPhone.trim(),
        businessUnitId: staffUnitId,
        monthlySalary: salary,
        joinDate: staffJoinDate,
        address: staffAddress.trim() || undefined,
      });
      setStaffName('');
      setStaffPhone('');
      setStaffAddress('');
      setShowAddModal(false);
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Unable to add staff member.');
    } finally {
      setSubmittingStaff(false);
    }
  };

  const handleRecordPayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingStaff) return;
    setPayError('');
    setSubmittingPay(true);
    try {
      await recordPayrollPayment({
        staffId: payingStaff.id,
        monthKey: payMonthKey,
        workingDays: Number(workingDays) || 26,
        presentDays: Number(presentDays) || 0,
        bonusAdded: Number(bonusAdded) || 0,
        advanceDeducted: Number(advanceDeducted) || 0,
        paymentMode: payMode,
        paidDate,
        note: payNote.trim() || undefined,
      });
      setPayingStaff(null);
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Unable to disburse salary.');
    } finally {
      setSubmittingPay(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">Active Staff Roster</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {activeStaff.length}
            </div>
            <div className="mt-1 text-xs text-slate-500">{scopedStaff.length} total registered</div>
          </div>

          <div className="p-5 sm:border-l sm:border-slate-200 lg:border-l-0">
            <div className="text-xs font-medium text-slate-500">Monthly Salary Commitment</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {formatNpr(monthlyCommitment)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Auto-posts to GL 5060 Staff Salaries</div>
          </div>

          <div className="p-5 sm:border-t sm:border-slate-200 lg:border-t-0">
            <div className="text-xs font-medium text-slate-500">Disbursed ({selectedMonth || 'All'})</div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-[#15803D] tabular-nums">
              {formatNpr(disbursedThisMonth)}
            </div>
            <div className="mt-1 text-xs text-slate-500">{scopedPayroll.length} salary slips posted</div>
          </div>

          <div className="p-5 sm:border-l sm:border-t sm:border-slate-200 lg:border-l-0 lg:border-t-0">
            <div className="text-xs font-medium text-slate-500">Pending Staff ({selectedMonth || 'All'})</div>
            <div
              className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
                pendingCount > 0 ? 'text-amber-700' : 'text-[#15803D]'
              }`}
            >
              {pendingCount}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {pendingCount === 0 ? 'All active staff paid' : 'Awaiting attendance & salary run'}
            </div>
          </div>
        </div>
      </section>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
            <button
              type="button"
              onClick={() => setSubTab('roster')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap min-h-[34px] ${
                subTab === 'roster' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Staff Roster ({scopedStaff.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('payroll')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap min-h-[34px] ${
                subTab === 'payroll' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Attendance &amp; Salary Runs ({scopedPayroll.length})
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <label htmlFor="payroll-month-filter" className="font-semibold text-slate-600">
              Month:
            </label>
            <input
              id="payroll-month-filter"
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 min-h-[36px]"
            />
            {selectedMonth && (
              <button
                type="button"
                onClick={() => setSelectedMonth('')}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900 underline"
              >
                Show All
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (activeBusinessUnit !== 'all') setStaffUnitId(activeBusinessUnit);
            setShowAddModal(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] min-h-[38px]"
        >
          <Plus className="h-4 w-4" />
          <span>Add Staff Member</span>
        </button>
      </div>

      {/* Staff Roster Table */}
      {subTab === 'roster' ? (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Staff Name &amp; Role</th>
                  <th className="px-4 py-3">Assigned Unit</th>
                  <th className="px-4 py-3">Phone &amp; Join Date</th>
                  <th className="px-4 py-3 text-right">Monthly Salary</th>
                  <th className="px-4 py-3 text-right">Month Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {scopedStaff.map((member) => {
                  const isPaidThisMonth = paidStaffIdsThisMonth.has(member.id);
                  const isActive = member.status === 'active';
                  return (
                    <tr key={member.id} className={!isActive ? 'opacity-55' : 'hover:bg-slate-50/70'}>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{member.name}</div>
                        <div className="text-[11px] text-slate-500">{member.role}</div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-700">
                        {getBusinessUnitLabel(member.businessUnitId, businessUnits)}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600">
                        <div>{member.phone}</div>
                        <div className="text-[11px] text-slate-500">Joined {member.joinDate}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {formatNpr(member.monthlySalary)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {!isActive ? (
                          <span className="font-semibold text-slate-400">Inactive</span>
                        ) : isPaidThisMonth ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#15803D]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Paid ({selectedMonth || 'Latest'})
                          </span>
                        ) : (
                          <span className="font-semibold text-amber-700">Pending</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {isActive && (
                            <button
                              type="button"
                              onClick={() => openPayModalFor(member)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#0D241C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D] whitespace-nowrap"
                            >
                              <Banknote className="h-3.5 w-3.5" />
                              <span>Pay Salary</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void toggleStaffStatus(member.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            {isActive ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                            <span>{isActive ? 'Deactivate' : 'Activate'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {scopedStaff.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                      No staff members added for this unit yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Payroll History Table */
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Month &amp; Paid Date</th>
                  <th className="px-4 py-3">Staff Member</th>
                  <th className="px-4 py-3 text-right">Attendance</th>
                  <th className="px-4 py-3 text-right">Pro-Rata / Bonus / Adv</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3 text-right">Net Paid (Rs.)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {scopedPayroll.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono whitespace-nowrap">
                      <div className="font-bold text-slate-900">{p.monthKey}</div>
                      <div className="text-[11px] text-slate-500">Paid {p.paidDate}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{p.staffName}</div>
                      <div className="text-[11px] text-slate-500">
                        {getBusinessUnitLabel(p.businessUnitId, businessUnits)}
                        {p.note ? ` · ${p.note}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {p.presentDays} / {p.workingDays} days
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      Base {formatNpr(p.monthlySalary)}
                      {p.bonusAdded > 0 ? ` · +${formatNpr(p.bonusAdded)}` : ''}
                      {p.advanceDeducted > 0 ? ` · -${formatNpr(p.advanceDeducted)}` : ''}
                    </td>
                    <td className="px-4 py-3 capitalize font-medium text-slate-700 whitespace-nowrap">
                      {p.paymentMode === 'cash' ? 'Nagad (1001)' : 'Bank (1010)'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-sm font-bold text-[#15803D] tabular-nums whitespace-nowrap">
                      {formatNpr(p.netPayable)}
                    </td>
                  </tr>
                ))}
                {scopedPayroll.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                      No payroll disbursements recorded for this month filter. Switch to <strong>Staff Roster</strong> and click <strong>Pay Salary</strong>.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Add Staff Member */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="font-display text-base font-bold text-slate-900">Add Staff Member</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close add staff modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleAddStaff} className="space-y-4 p-5">
              {staffError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {staffError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="stf-name" className="block text-xs font-semibold text-slate-700">
                    Full Name
                  </label>
                  <input
                    id="stf-name"
                    type="text"
                    required
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    placeholder="e.g. Bikash Tamang"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="stf-role" className="block text-xs font-semibold text-slate-700">
                    Role / Designation
                  </label>
                  <input
                    id="stf-role"
                    type="text"
                    required
                    value={staffRole}
                    onChange={(e) => setStaffRole(e.target.value)}
                    placeholder="e.g. Stationery Counter / Godown Incharge"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="stf-phone" className="block text-xs font-semibold text-slate-700">
                    Phone Number
                  </label>
                  <input
                    id="stf-phone"
                    type="text"
                    required
                    value={staffPhone}
                    onChange={(e) => setStaffPhone(e.target.value)}
                    placeholder="9841234567"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="stf-unit" className="block text-xs font-semibold text-slate-700">
                    Assigned Karobar Unit
                  </label>
                  <select
                    id="stf-unit"
                    value={staffUnitId}
                    onChange={(e) => setStaffUnitId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {businessUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                    <option value="shared">Shared (All Shops)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="stf-salary" className="block text-xs font-semibold text-slate-700">
                    Monthly Salary (NPR)
                  </label>
                  <input
                    id="stf-salary"
                    type="number"
                    min="1"
                    required
                    value={staffSalary}
                    onChange={(e) => setStaffSalary(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="stf-join" className="block text-xs font-semibold text-slate-700">
                    Joining Date
                  </label>
                  <input
                    id="stf-join"
                    type="date"
                    required
                    value={staffJoinDate}
                    onChange={(e) => setStaffJoinDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="stf-addr" className="block text-xs font-semibold text-slate-700">
                  Address (Optional)
                </label>
                <input
                  id="stf-addr"
                  type="text"
                  value={staffAddress}
                  onChange={(e) => setStaffAddress(e.target.value)}
                  placeholder="e.g. Koteshwor, Kathmandu"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingStaff}
                  className="rounded-lg bg-[#15803D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                >
                  {submittingStaff ? 'Saving...' : 'Save Staff Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Record Attendance & Disburse Monthly Salary */}
      {payingStaff && payrollPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Attendance &amp; Salary Payout — {payingStaff.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Base Salary {formatNpr(payingStaff.monthlySalary)} · Auto-posts GL 5060 Salary Voucher
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingStaff(null)}
                aria-label="Close salary modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleRecordPayroll} className="space-y-4 p-5">
              {payError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {payError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="pay-month" className="block text-xs font-semibold text-slate-700">
                    Salary Month
                  </label>
                  <input
                    id="pay-month"
                    type="month"
                    required
                    value={payMonthKey}
                    onChange={(e) => setPayMonthKey(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="pay-date" className="block text-xs font-semibold text-slate-700">
                    Disbursement Date
                  </label>
                  <input
                    id="pay-date"
                    type="date"
                    required
                    value={paidDate}
                    onChange={(e) => setPaidDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label htmlFor="pay-workdays" className="block text-xs font-semibold text-slate-700">
                    Working Days
                  </label>
                  <input
                    id="pay-workdays"
                    type="number"
                    min="1"
                    max="31"
                    required
                    value={workingDays}
                    onChange={(e) => setWorkingDays(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="pay-present" className="block text-xs font-semibold text-slate-700">
                    Present Days
                  </label>
                  <input
                    id="pay-present"
                    type="number"
                    min="0"
                    max={Number(workingDays) || 31}
                    required
                    value={presentDays}
                    onChange={(e) => setPresentDays(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="pay-bonus" className="block text-xs font-semibold text-slate-700">
                    Bonus / OT (Rs.)
                  </label>
                  <input
                    id="pay-bonus"
                    type="number"
                    min="0"
                    value={bonusAdded}
                    onChange={(e) => setBonusAdded(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="pay-adv" className="block text-xs font-semibold text-slate-700">
                    Advance Ded. (Rs.)
                  </label>
                  <input
                    id="pay-adv"
                    type="number"
                    min="0"
                    value={advanceDeducted}
                    onChange={(e) => setAdvanceDeducted(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="pay-mode" className="block text-xs font-semibold text-slate-700">
                    Payment Account
                  </label>
                  <select
                    id="pay-mode"
                    value={payMode}
                    onChange={(e) => setPayMode(e.target.value as 'cash' | 'bank')}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="bank">Bank Transfer (GL 1010)</option>
                    <option value="cash">Counter Cash / Nagad (GL 1001)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pay-note" className="block text-xs font-semibold text-slate-700">
                    Note (Optional)
                  </label>
                  <input
                    id="pay-note"
                    type="text"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    placeholder="e.g. Full attendance bonus"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Pro-Rata Salary Preview */}
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 text-xs space-y-1.5">
                <div className="flex justify-between text-slate-600">
                  <span>Pro-Rata Salary ({presentDays}/{workingDays} days)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatNpr(payrollPreview.proRataSalary)}
                  </span>
                </div>
                {Number(bonusAdded) > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Bonus / Overtime</span>
                    <span className="font-mono tabular-nums">+{formatNpr(Number(bonusAdded))}</span>
                  </div>
                )}
                {Number(advanceDeducted) > 0 && (
                  <div className="flex justify-between text-red-700">
                    <span>Advance Deducted</span>
                    <span className="font-mono tabular-nums">-{formatNpr(Number(advanceDeducted))}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-emerald-200 pt-2 text-sm font-bold text-[#0D241C]">
                  <span>Net Salary Payable</span>
                  <span className="font-mono tabular-nums">{formatNpr(payrollPreview.netPayable)}</span>
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setPayingStaff(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingPay || payrollPreview.netPayable <= 0}
                  className="rounded-lg bg-[#15803D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
                >
                  {submittingPay ? 'Disbursing...' : 'Disburse Salary & Post GL Voucher'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
