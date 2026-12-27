import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  History,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Unlock,
  Upload,
} from 'lucide-react';
import { useMandiStore } from '../context/MandiStoreContext';
import { ERP_DATABASE_TABLES } from '../utils/enterpriseLogic';

export const GovernanceBackupView: React.FC = () => {
  const {
    suppliers,
    shipments,
    stockBatches,
    spoilageLogs,
    mandiRates,
    sellers,
    orders,
    ledgerEntries,
    glAccounts,
    subledgers,
    vouchers,
    expenses,
    returnNotes,
    staffMembers,
    payrollEntries,
    auditLogs,
    fiscalYears,
    backupSnapshots,
    quotations,
    cheques,
    warehouses,
    stockTransfers,
    fixedAssets,
    createFiscalYear,
    toggleFiscalYearLock,
    exportFullDatabaseBackup,
    restoreDatabaseBackup,
  } = useMandiStore();

  const [backupNote, setBackupNote] = useState('');
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreFeedback, setRestoreFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Fiscal Year add form
  const [showFyForm, setShowFyForm] = useState(false);
  const [fyLabel, setFyLabel] = useState('');
  const [fyStart, setFyStart] = useState('');
  const [fyEnd, setFyEnd] = useState('');
  const [fyNotes, setFyNotes] = useState('');
  const [fyError, setFyError] = useState<string | null>(null);
  const [fySubmitting, setFySubmitting] = useState(false);

  // Audit log filter
  const [auditSearch, setAuditSearch] = useState('');
  const [auditModuleFilter, setAuditModuleFilter] = useState('all');

  const collectionCounts = useMemo<Record<string, number>>(() => {
    return {
      admins: 1,
      users: 1,
      businessSettings: 1,
      mandiRates: mandiRates.length,
      suppliers: suppliers.length,
      shipments: shipments.length,
      stockBatches: stockBatches.length,
      spoilageLogs: spoilageLogs.length,
      warehouses: warehouses.length,
      stockTransfers: stockTransfers.length,
      sellers: sellers.length,
      quotations: quotations.length,
      orders: orders.length,
      ledgerEntries: ledgerEntries.length,
      returnNotes: returnNotes.length,
      glAccounts: glAccounts.length,
      subledgers: subledgers.length,
      vouchers: vouchers.length,
      cheques: cheques.length,
      fixedAssets: fixedAssets.length,
      expenses: expenses.length,
      staffMembers: staffMembers.length,
      payrollEntries: payrollEntries.length,
      fiscalYears: fiscalYears.length,
      auditLogs: auditLogs.length,
      backupSnapshots: backupSnapshots.length,
    };
  }, [
    auditLogs.length,
    backupSnapshots.length,
    cheques.length,
    expenses.length,
    fiscalYears.length,
    fixedAssets.length,
    glAccounts.length,
    ledgerEntries.length,
    mandiRates.length,
    orders.length,
    payrollEntries.length,
    quotations.length,
    returnNotes.length,
    sellers.length,
    shipments.length,
    spoilageLogs.length,
    staffMembers.length,
    stockBatches.length,
    stockTransfers.length,
    subledgers.length,
    suppliers.length,
    vouchers.length,
    warehouses.length,
  ]);

  const totalLiveRecords = useMemo(
    () => Object.values(collectionCounts).reduce((sum, n) => sum + n, 0),
    [collectionCounts]
  );

  const lockedFyCount = useMemo(
    () => fiscalYears.filter((f) => f.status === 'locked').length,
    [fiscalYears]
  );

  const auditModules = useMemo(() => {
    const set = new Set<string>();
    for (const log of auditLogs) {
      if (log.module) set.add(log.module);
    }
    return Array.from(set).sort();
  }, [auditLogs]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (auditModuleFilter !== 'all' && log.module !== auditModuleFilter) return false;
      if (!q) return true;
      return (
        log.summary.toLowerCase().includes(q) ||
        log.module.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        (log.referenceNo || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditModuleFilter, auditSearch]);

  const groupedTables = useMemo(() => {
    const groups: Record<string, typeof ERP_DATABASE_TABLES> = {};
    for (const t of ERP_DATABASE_TABLES) {
      if (!groups[t.group]) groups[t.group] = [];
      groups[t.group].push(t);
    }
    return Object.entries(groups);
  }, []);

  const handleDownloadBackup = async () => {
    setBackingUp(true);
    setRestoreFeedback(null);
    try {
      await exportFullDatabaseBackup(backupNote);
      setBackupNote('');
    } finally {
      setBackingUp(false);
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoring(true);
    setRestoreFeedback(null);
    try {
      const text = await file.text();
      const res = await restoreDatabaseBackup(text);
      setRestoreFeedback({
        tone: 'success',
        text: `Verified checksum and restored ${res.restoredRecords} records from ${file.name}.`,
      });
    } catch (err) {
      setRestoreFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Backup restore failed.',
      });
    } finally {
      setRestoring(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddFiscalYear = async (e: React.FormEvent) => {
    e.preventDefault();
    setFyError(null);
    setFySubmitting(true);
    try {
      await createFiscalYear({
        label: fyLabel,
        startDate: fyStart,
        endDate: fyEnd,
        notes: fyNotes,
      });
      setShowFyForm(false);
      setFyLabel('');
      setFyStart('');
      setFyEnd('');
      setFyNotes('');
    } catch (err) {
      setFyError(err instanceof Error ? err.message : 'Failed to create fiscal year.');
    } finally {
      setFySubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Normalized ERP Tables
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#15803D]">
            {ERP_DATABASE_TABLES.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Strict schema-validated Firestore tables</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Total Live Records
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {totalLiveRecords.toLocaleString('en-IN')}
          </div>
          <div className="mt-1 text-xs text-slate-500">Synced across all 26 collections</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Fiscal Period Locks
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {lockedFyCount} / {fiscalYears.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Locked accounting years protected</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Audit &amp; Backups
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {auditLogs.length} / {backupSnapshots.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Append-only audit events · snapshots</div>
        </div>
      </div>

      {/* 1. Full Database Backup & Checksum-Verified Restore */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#15803D]" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Full Database Backup &amp; Checksum-Verified Restore
            </h2>
          </div>
          <span className="text-xs font-medium text-slate-500">
            FNV-1a tamper check · Schema v2
          </span>
        </div>

        <div className="grid grid-cols-1 gap-5 p-5 lg:grid-cols-2">
          {/* Export Backup */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
            <div className="text-sm font-bold text-slate-900">1-Click Full JSON Backup</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Downloads a complete snapshot of all {ERP_DATABASE_TABLES.length} ERP tables with an integrity checksum and logs a permanent entry in the Backup Snapshot Registry.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={backupNote}
                onChange={(e) => setBackupNote(e.target.value)}
                placeholder="Optional note (e.g. Month-end Chaitra backup)"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={backingUp}
                onClick={() => void handleDownloadBackup()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap min-h-[38px]"
              >
                <Download className="h-4 w-4" />
                <span>{backingUp ? 'Exporting...' : 'Download JSON Backup'}</span>
              </button>
            </div>
          </div>

          {/* Verified Restore */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
            <div className="text-sm font-bold text-slate-900">Restore Verified Backup File</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Upload any previously downloaded VyaparKhata JSON backup. The checksum is verified before any record is written to protect against corrupted or edited files.
            </p>
            <div className="flex items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleRestoreFile(e)}
                className="hidden"
                id="restore-backup-input"
              />
              <label
                htmlFor="restore-backup-input"
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 min-h-[38px]"
              >
                <Upload className="h-4 w-4 text-[#15803D]" />
                <span>{restoring ? 'Verifying & Restoring...' : 'Select Backup .JSON File'}</span>
              </label>
            </div>
            {restoreFeedback && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                  restoreFeedback.tone === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {restoreFeedback.text}
              </div>
            )}
          </div>
        </div>

        {/* Backup Snapshot History */}
        <div className="border-t border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Backup Code</th>
                <th className="px-4 py-2.5">Created By</th>
                <th className="px-4 py-2.5">Tables / Records</th>
                <th className="px-4 py-2.5">Checksum</th>
                <th className="px-4 py-2.5">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {backupSnapshots.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    No backup snapshots created yet. Click &ldquo;Download JSON Backup&rdquo; above to create your first verified snapshot.
                  </td>
                </tr>
              ) : (
                backupSnapshots.slice(0, 10).map((snap) => (
                  <tr key={snap.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-900">
                      <div>{snap.backupCode}</div>
                      {snap.createdAtIso && (
                        <div className="text-[10px] font-normal text-slate-500">
                          {snap.createdAtIso.replace('T', ' ').slice(0, 19)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{snap.createdByEmail}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-700">
                      {snap.totalTables} tables · {snap.totalRecords} records
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-[#15803D]">
                      {snap.checksum}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{snap.notes || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Fiscal Year Accounting Period Lock */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-[#15803D]" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Fiscal Years &amp; Period Lock Protection
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowFyForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[36px]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Fiscal Year</span>
          </button>
        </div>

        {showFyForm && (
          <form onSubmit={handleAddFiscalYear} className="border-b border-slate-200 bg-slate-50/70 p-4 space-y-3">
            {fyError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {fyError}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div>
                <label htmlFor="fy-label" className="block text-xs font-semibold text-slate-700">
                  Fiscal Year Label
                </label>
                <input
                  id="fy-label"
                  type="text"
                  required
                  value={fyLabel}
                  onChange={(e) => setFyLabel(e.target.value)}
                  placeholder="e.g. FY 2084/85 BS"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="fy-start" className="block text-xs font-semibold text-slate-700">
                  Start Date (AD)
                </label>
                <input
                  id="fy-start"
                  type="date"
                  required
                  value={fyStart}
                  onChange={(e) => setFyStart(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="fy-end" className="block text-xs font-semibold text-slate-700">
                  End Date (AD)
                </label>
                <input
                  id="fy-end"
                  type="date"
                  required
                  value={fyEnd}
                  onChange={(e) => setFyEnd(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="fy-notes" className="block text-xs font-semibold text-slate-700">
                  Notes
                </label>
                <input
                  id="fy-notes"
                  type="text"
                  value={fyNotes}
                  onChange={(e) => setFyNotes(e.target.value)}
                  placeholder="Shrawan 1 to Ashadh End"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowFyForm(false)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={fySubmitting}
                className="rounded-lg bg-[#15803D] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-60"
              >
                {fySubmitting ? 'Saving...' : 'Create Period'}
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Fiscal Period</th>
                <th className="px-4 py-3">Date Range (AD)</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Notes</th>
                <th className="px-4 py-3 text-right">Period Lock Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {fiscalYears.map((fy) => (
                <tr key={fy.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-bold text-slate-900">{fy.label}</td>
                  <td className="px-4 py-3 font-mono text-slate-700">
                    {fy.startDate} to {fy.endDate}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase ${
                        fy.status === 'locked'
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {fy.status === 'locked' ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                      <span>{fy.status}</span>
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{fy.notes || '—'}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void toggleFiscalYearLock(fy.id)}
                      className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                        fy.status === 'locked'
                          ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          : 'bg-amber-600 text-white hover:bg-amber-700'
                      }`}
                    >
                      {fy.status === 'locked' ? (
                        <>
                          <Unlock className="h-3 w-3" />
                          <span>Re-open Period</span>
                        </>
                      ) : (
                        <>
                          <Lock className="h-3 w-3" />
                          <span>Lock Period</span>
                        </>
                      )}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Immutable Activity Audit Trail */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#15803D]" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Immutable Activity Audit Trail
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Search logs..."
                className="w-44 rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
            <select
              aria-label="Filter audit logs by module"
              value={auditModuleFilter}
              onChange={(e) => setAuditModuleFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              <option value="all">All Modules</option>
              {auditModules.map((mod) => (
                <option key={mod} value={mod}>
                  {mod}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Module</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Reference</th>
                <th className="px-4 py-2.5">Activity Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAuditLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No audit trail entries match the current filter. Every lock, backup, quotation, cheque, godown, and asset change is recorded here permanently.
                  </td>
                </tr>
              ) : (
                filteredAuditLogs.slice(0, 50).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {log.createdAtIso ? log.createdAtIso.replace('T', ' ').slice(0, 19) : 'Live'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{log.actorEmail}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-800">{log.module}</td>
                    <td className="px-4 py-2.5">
                      <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-slate-700">
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{log.referenceNo || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-700">{log.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Live 26-Table Enterprise Database Health Registry */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-[#15803D]" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Complete 26-Table Cloud Firestore Schema Registry
            </h2>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>100% Rule-Hardened</span>
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 p-5 lg:grid-cols-2">
          {groupedTables.map(([groupName, tables]) => (
            <div key={groupName} className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="flex items-center justify-between bg-slate-50 px-4 py-2.5 border-b border-slate-200">
                <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  {groupName}
                </span>
                <span className="font-mono text-[11px] font-semibold text-slate-500">
                  {tables.length} tables
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {tables.map((t) => (
                  <div
                    key={t.collection}
                    className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-slate-900">{t.collection}</div>
                      <div className="text-[11px] text-slate-500 truncate">{t.label}</div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                          t.access === 'Append-only Audit'
                            ? 'bg-amber-50 text-amber-800'
                            : t.access === 'Admin-only'
                              ? 'bg-slate-100 text-slate-700'
                              : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {t.access}
                      </span>
                      <span className="w-10 text-right font-mono font-bold tabular-nums text-slate-900">
                        {collectionCounts[t.collection] ?? 0}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
