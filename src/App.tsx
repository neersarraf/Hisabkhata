import React, { useState } from 'react';
import type { AdminTab } from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PlatformTenantProvider, usePlatformTenant } from './context/PlatformTenantContext';
import { MandiStoreProvider, useMandiStore } from './context/MandiStoreContext';
import { AuthGate } from './components/AuthGate';
import { MasterAdminAuthGate } from './components/MasterAdminAuthGate';
import { MasterAdminConsole } from './components/MasterAdminConsole';
import { AdminLayout } from './components/AdminLayout';
import { AdminOverview } from './components/AdminOverview';
import { ProcurementView } from './components/ProcurementView';
import { GodownStockView } from './components/GodownStockView';
import { OrdersBillingView } from './components/OrdersBillingView';
import { KhataLedgerView } from './components/KhataLedgerView';
import { SellersDirectoryView } from './components/SellersDirectoryView';
import { ChartOfAccountsView } from './components/ChartOfAccountsView';
import { SubledgersView } from './components/SubledgersView';
import { VouchersDayBookView } from './components/VouchersDayBookView';
import { FinancialReportsView } from './components/FinancialReportsView';
import { ExpensesRojmelView } from './components/ExpensesRojmelView';
import { ReturnsNotesView } from './components/ReturnsNotesView';
import { StaffPayrollView } from './components/StaffPayrollView';
import { QuotationsPOView } from './components/QuotationsPOView';
import { ChequesPDCView } from './components/ChequesPDCView';
import { WarehousesTransfersView } from './components/WarehousesTransfersView';
import { FixedAssetsView } from './components/FixedAssetsView';
import { GovernanceBackupView } from './components/GovernanceBackupView';
import { UserApprovalsView } from './components/UserApprovalsView';
import { PendingApprovalScreen } from './components/PendingApprovalScreen';
import { SettingsHandoverView } from './components/SettingsHandoverView';
import { SellerPortalView } from './components/SellerPortalView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { UpdateNotificationBanner } from './components/UpdateNotificationBanner';
import { useAppUpdater } from './hooks/useAppUpdater';

const WorkspaceShell: React.FC = () => {
  const { mode, authReady, loadingData, approvalStatus, portalView, toast, settings } = useMandiStore();
  const updater = useAppUpdater(settings.githubRepo);
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
  const [newBillSignal, setNewBillSignal] = useState(0);
  const [newShipmentSignal, setNewShipmentSignal] = useState(0);
  const [newItemSignal, setNewItemSignal] = useState(0);
  const [newGlSignal, setNewGlSignal] = useState(0);
  const [newSubledgerSignal, setNewSubledgerSignal] = useState(0);
  const [newVoucherSignal, setNewVoucherSignal] = useState(0);
  const [newPartySignal, setNewPartySignal] = useState(0);
  const [newExpenseSignal, setNewExpenseSignal] = useState(0);
  const [newReturnSignal, setNewReturnSignal] = useState(0);
  const [newStaffSignal, setNewStaffSignal] = useState(0);
  const [newQuotationSignal, setNewQuotationSignal] = useState(0);
  const [newChequeSignal, setNewChequeSignal] = useState(0);
  const [newWarehouseSignal, setNewWarehouseSignal] = useState(0);
  const [newAssetSignal, setNewAssetSignal] = useState(0);
  const [focusedSubledgerId, setFocusedSubledgerId] = useState<string | undefined>(undefined);

  const triggerNewBill = () => {
    setAdminTab('billing');
    setNewBillSignal((n) => n + 1);
  };

  const triggerNewShipment = () => {
    setAdminTab('procurement');
    setNewShipmentSignal((n) => n + 1);
  };

  const handleInspectSubledger = (subledgerId: string) => {
    setFocusedSubledgerId(subledgerId);
    setAdminTab('subledgers');
  };

  if (!authReady && mode === 'cloud') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6">
        <div className="text-sm font-medium text-slate-600">Connecting to VyaparKhata Cloud...</div>
      </div>
    );
  }

  if (mode === 'gate') {
    return (
      <>
        <AuthGate />
        <ToastBanner toast={toast} />
        <UpdateNotificationBanner updater={updater} />
      </>
    );
  }

  if (mode === 'cloud' && !loadingData && approvalStatus !== 'approved') {
    return (
      <>
        <PendingApprovalScreen />
        <ToastBanner toast={toast} />
        <UpdateNotificationBanner updater={updater} />
      </>
    );
  }

  if (portalView === 'seller') {
    return (
      <>
        <SellerPortalView />
        <ToastBanner toast={toast} />
        <UpdateNotificationBanner updater={updater} />
        <OfflineIndicator />
      </>
    );
  }

  const quickActionMap: Partial<Record<AdminTab, { label: string; handler: () => void }>> = {
    overview: { label: 'New Sales Bill', handler: triggerNewBill },
    quotations: { label: 'New Quote / PO', handler: () => setNewQuotationSignal((n) => n + 1) },
    procurement: { label: 'Log Purchase', handler: triggerNewShipment },
    godown: { label: 'Add Item', handler: () => setNewItemSignal((n) => n + 1) },
    warehouses: { label: 'Add Godown', handler: () => setNewWarehouseSignal((n) => n + 1) },
    billing: { label: 'New Sales Bill', handler: triggerNewBill },
    expenses: { label: 'Add Expense', handler: () => setNewExpenseSignal((n) => n + 1) },
    returns: { label: 'New Return Note', handler: () => setNewReturnSignal((n) => n + 1) },
    payroll: { label: 'Add Staff', handler: () => setNewStaffSignal((n) => n + 1) },
    gl: { label: 'New GL Account', handler: () => setNewGlSignal((n) => n + 1) },
    subledgers: { label: 'New Subledger', handler: () => setNewSubledgerSignal((n) => n + 1) },
    vouchers: { label: 'New Voucher', handler: () => setNewVoucherSignal((n) => n + 1) },
    cheques: { label: 'Record Cheque', handler: () => setNewChequeSignal((n) => n + 1) },
    assets: { label: 'Register Asset', handler: () => setNewAssetSignal((n) => n + 1) },
    sellers: { label: 'Add Party', handler: () => setNewPartySignal((n) => n + 1) },
  };
  const activeQuick = quickActionMap[adminTab];

  return (
    <>
      <AdminLayout
        activeTab={adminTab}
        onSelectTab={(tab) => {
          if (tab !== 'subledgers') setFocusedSubledgerId(undefined);
          setAdminTab(tab);
        }}
        onQuickAction={activeQuick?.handler}
        quickActionLabel={activeQuick?.label}
      >
        {loadingData ? (
          <div className="space-y-4">
            <div className="h-28 rounded-xl border border-slate-200 bg-white animate-pulse" />
            <div className="h-64 rounded-xl border border-slate-200 bg-white animate-pulse" />
          </div>
        ) : (
          <>
            {adminTab === 'overview' && (
              <AdminOverview
                onNavigate={setAdminTab}
                onOpenNewBill={triggerNewBill}
                onOpenNewShipment={triggerNewShipment}
              />
            )}
            {adminTab === 'quotations' && (
              <QuotationsPOView openCreateSignal={newQuotationSignal} />
            )}
            {adminTab === 'procurement' && (
              <ProcurementView openNewModalSignal={newShipmentSignal} />
            )}
            {adminTab === 'godown' && <GodownStockView openAddItemSignal={newItemSignal} />}
            {adminTab === 'warehouses' && (
              <WarehousesTransfersView openCreateSignal={newWarehouseSignal} />
            )}
            {adminTab === 'billing' && (
              <OrdersBillingView openNewBillSignal={newBillSignal} />
            )}
            {adminTab === 'expenses' && (
              <ExpensesRojmelView openAddExpenseSignal={newExpenseSignal} />
            )}
            {adminTab === 'returns' && (
              <ReturnsNotesView openNewReturnSignal={newReturnSignal} />
            )}
            {adminTab === 'payroll' && (
              <StaffPayrollView openAddStaffSignal={newStaffSignal} />
            )}
            {adminTab === 'khata' && <KhataLedgerView />}
            {adminTab === 'gl' && <ChartOfAccountsView openCreateSignal={newGlSignal} />}
            {adminTab === 'subledgers' && (
              <SubledgersView
                openCreateSignal={newSubledgerSignal}
                initialSelectedSubledgerId={focusedSubledgerId}
              />
            )}
            {adminTab === 'vouchers' && (
              <VouchersDayBookView openNewVoucherSignal={newVoucherSignal} />
            )}
            {adminTab === 'cheques' && <ChequesPDCView openCreateSignal={newChequeSignal} />}
            {adminTab === 'assets' && <FixedAssetsView openCreateSignal={newAssetSignal} />}
            {adminTab === 'reports' && <FinancialReportsView />}
            {adminTab === 'sellers' && (
              <SellersDirectoryView
                openCreateSignal={newPartySignal}
                onInspectSubledger={handleInspectSubledger}
              />
            )}
            {adminTab === 'users' && <UserApprovalsView />}
            {adminTab === 'governance' && <GovernanceBackupView />}
            {adminTab === 'settings' && <SettingsHandoverView updater={updater} />}
          </>
        )}
      </AdminLayout>

      <ToastBanner toast={toast} />
      <UpdateNotificationBanner updater={updater} />
      <OfflineIndicator />
    </>
  );
};

const ToastBanner: React.FC<{
  toast: { id: string; text: string; tone: 'success' | 'info' | 'warning' } | null;
}> = ({ toast }) => {
  if (!toast) return null;
  const toneClass =
    toast.tone === 'warning'
      ? 'bg-amber-700 text-white'
      : toast.tone === 'info'
        ? 'bg-slate-800 text-white'
        : 'bg-[#0D241C] text-white';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-20 left-4 right-4 z-50 rounded-lg px-4 py-2.5 text-xs font-semibold shadow-lg sm:left-auto sm:right-5 sm:max-w-sm lg:bottom-5 ${toneClass}`}
    >
      {toast.text}
    </div>
  );
};

const PlatformRouter: React.FC = () => {
  const { route, isMasterAuthenticated } = usePlatformTenant();

  if (route === 'master_login') {
    return isMasterAuthenticated ? <MasterAdminConsole /> : <MasterAdminAuthGate />;
  }
  if (route === 'master_console') {
    return isMasterAuthenticated ? <MasterAdminConsole /> : <MasterAdminAuthGate />;
  }

  return (
    <MandiStoreProvider>
      <WorkspaceShell />
    </MandiStoreProvider>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <PlatformTenantProvider>
        <PlatformRouter />
      </PlatformTenantProvider>
    </ErrorBoundary>
  );
}
