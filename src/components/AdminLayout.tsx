import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Building2,
  CreditCard,
  FileCheck2,
  FileSpreadsheet,
  FolderTree,
  HardDrive,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  Receipt,
  RotateCcw,
  Settings,
  ShieldCheck,
  Smartphone,
  Truck,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import type { AdminTab } from '../types';
import { useMandiStore } from '../context/MandiStoreContext';
import { getCompanyInitials } from '../utils/tenantLogic';
import { PWAInstallButton } from './PWAInstallButton';

interface AdminLayoutProps {
  activeTab: AdminTab;
  onSelectTab: (tab: AdminTab) => void;
  onQuickAction?: () => void;
  quickActionLabel?: string;
  children: React.ReactNode;
}

interface NavItem {
  id: AdminTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: 'Daily Operations',
    items: [
      { id: 'overview', label: 'Business Overview', shortLabel: 'Overview', icon: LayoutDashboard },
      { id: 'quotations', label: 'Quotations & POs', shortLabel: 'Quotes', icon: FileCheck2 },
      { id: 'billing', label: 'Sales & VAT Billing', shortLabel: 'Billing', icon: Receipt },
      { id: 'procurement', label: 'Purchase & Inward', shortLabel: 'Purchase', icon: Truck },
      { id: 'godown', label: 'Catalog & Stock', shortLabel: 'Stock', icon: Package },
      { id: 'warehouses', label: 'Godowns & Transfers', shortLabel: 'Godowns', icon: Warehouse },
      { id: 'expenses', label: 'Expenses & Rojmel', shortLabel: 'Rojmel', icon: Wallet },
      { id: 'returns', label: 'Returns & Notes', shortLabel: 'Returns', icon: RotateCcw },
      { id: 'khata', label: 'Khata Ledger', shortLabel: 'Khata', icon: BookOpen },
    ],
  },
  {
    heading: 'Accounting & ERP',
    items: [
      { id: 'gl', label: 'Chart of Accounts (GL)', shortLabel: 'GL', icon: Landmark },
      { id: 'subledgers', label: 'Subledgers', shortLabel: 'Subledger', icon: FolderTree },
      { id: 'vouchers', label: 'Vouchers & Day Book', shortLabel: 'Vouchers', icon: FileSpreadsheet },
      { id: 'cheques', label: 'Cheques & PDC', shortLabel: 'Cheques', icon: CreditCard },
      { id: 'assets', label: 'Fixed Assets', shortLabel: 'Assets', icon: HardDrive },
      { id: 'reports', label: 'Financial & Tax Reports', shortLabel: 'Reports', icon: BarChart3 },
    ],
  },
  {
    heading: 'Team, Parties & System',
    items: [
      { id: 'payroll', label: 'Staff & Payroll', shortLabel: 'Payroll', icon: UserCheck },
      { id: 'sellers', label: 'Parties & Customers', shortLabel: 'Parties', icon: Users },
      { id: 'users', label: 'Users & Approvals', shortLabel: 'Users', icon: UserCog },
      { id: 'governance', label: 'Audit, Backup & Lock', shortLabel: 'Safety', icon: ShieldCheck },
      { id: 'settings', label: 'Domain & APK Setup', shortLabel: 'Setup', icon: Settings },
    ],
  },
];

const ALL_NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

const MOBILE_BOTTOM_ITEMS: NavItem[] = [
  ALL_NAV_ITEMS.find((i) => i.id === 'overview')!,
  ALL_NAV_ITEMS.find((i) => i.id === 'billing')!,
  ALL_NAV_ITEMS.find((i) => i.id === 'expenses')!,
  ALL_NAV_ITEMS.find((i) => i.id === 'khata')!,
  ALL_NAV_ITEMS.find((i) => i.id === 'reports')!,
];

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  activeTab,
  onSelectTab,
  onQuickAction,
  quickActionLabel,
  children,
}) => {
  const {
    settings,
    mode,
    firebaseUser,
    currentUserProfile,
    setPortalView,
    logout,
    orders,
    userProfiles,
    activeBusinessUnit,
    setActiveBusinessUnit,
    businessUnits,
    licenseAccess,
    isReadOnlyMode,
  } = useMandiStore();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const pendingOrdersCount = orders.filter((o) => o.orderStatus === 'pending_approval').length;
  const pendingUsersCount = userProfiles.filter((u) => u.approvalStatus === 'pending').length;
  const activeItem = ALL_NAV_ITEMS.find((item) => item.id === activeTab) || ALL_NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#F8FAFC] lg:flex">
      {/* Desktop Executive Sidebar (256px) */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col bg-[#0D241C] text-slate-100 border-r border-emerald-950/60 print:hidden">
        <div className="flex h-16 items-center gap-3 px-4 border-b border-white/10">
          {settings.logoDataUrl ? (
            <img
              src={settings.logoDataUrl}
              alt={settings.firmName}
              className="h-9 w-9 rounded-lg object-contain bg-white p-0.5 shrink-0"
            />
          ) : (
            <div className="h-9 w-9 rounded-lg bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 font-bold text-xs flex items-center justify-center shrink-0">
              {getCompanyInitials(settings.firmName)}
            </div>
          )}
          <div className="min-w-0">
            <div className="font-display text-sm font-bold tracking-tight text-white truncate">
              {settings.firmName || 'VyaparKhata ERP'}
            </div>
            <div className="text-[11px] text-emerald-200/75 truncate">
              {settings.panVatNo ? `PAN/VAT: ${settings.panVatNo}` : 'VyaparKhata Cloud ERP'}
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Admin navigation">
          {NAV_GROUPS.map((group) => (
            <div key={group.heading}>
              <div className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-widest text-emerald-300/60">
                {group.heading}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectTab(item.id)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap min-h-[38px] ${
                        isActive
                          ? 'bg-[#15803D] text-white font-semibold'
                          : 'text-emerald-100/80 hover:bg-white/8 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.id === 'billing' && pendingOrdersCount > 0 && (
                        <span className="ml-2 font-mono text-xs font-semibold tabular-nums text-amber-300">
                          {pendingOrdersCount}
                        </span>
                      )}
                      {item.id === 'users' && pendingUsersCount > 0 && (
                        <span className="ml-2 font-mono text-xs font-semibold tabular-nums text-amber-300">
                          {pendingUsersCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="space-y-2.5 border-t border-white/10 p-4">
          <button
            type="button"
            onClick={() => setPortalView('seller')}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-emerald-50 hover:bg-white/12 transition-colors whitespace-nowrap min-h-[40px]"
          >
            <Smartphone className="h-4 w-4 shrink-0" />
            <span>Switch to Buyer Portal</span>
          </button>

          <PWAInstallButton variant="sidebar" />

          <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs text-emerald-200/70">
            <span className="truncate pr-2">
              {mode === 'cloud'
                ? currentUserProfile?.username || firebaseUser?.email || 'Cloud Admin'
                : currentUserProfile?.username || 'Local Workspace'}
            </span>
            <button
              type="button"
              onClick={() => void logout()}
              aria-label="Sign out"
              className="rounded-md p-1.5 text-emerald-200 hover:bg-white/10 hover:text-white transition-colors"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Read-Only Mode or Expiring License Governance Banner */}
        {isReadOnlyMode && (
          <div
            role="alert"
            className="bg-rose-700 text-white px-4 py-2.5 text-xs font-semibold flex items-center justify-center gap-2 print:hidden"
          >
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>
              {licenseAccess.bannerMessage ||
                'Read-Only Mode — License expired or suspended. Financial reports & exports remain accessible; new entries are locked.'}
            </span>
          </div>
        )}
        {!isReadOnlyMode && licenseAccess.mode === 'expiring_soon' && licenseAccess.bannerMessage && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs font-medium flex items-center justify-center gap-2 print:hidden">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
            <span>{licenseAccess.bannerMessage}</span>
          </div>
        )}

        {/* Desktop & Mobile Compact Top Bar (safe-area aware) */}
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs pt-safe print:hidden">
          <div className="flex h-[54px] lg:h-16 items-center justify-between gap-4 px-4 lg:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open menu"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="hidden sm:inline text-slate-400 whitespace-nowrap truncate max-w-[160px]">
                  {settings.firmName || 'ERP Admin'}
                </span>
                <span className="hidden sm:inline text-slate-300" aria-hidden="true">/</span>
                <h1 className="font-display text-base font-bold text-slate-900 truncate">
                  {activeItem.label}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setPortalView('seller')}
                className="hidden sm:inline-flex lg:hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap min-h-[40px]"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>Buyer View</span>
              </button>

              <div className="hidden md:block lg:hidden">
                <PWAInstallButton variant="topbar" />
              </div>

              {onQuickAction && quickActionLabel && (
                <button
                  type="button"
                  disabled={isReadOnlyMode}
                  onClick={onQuickAction}
                  title={isReadOnlyMode ? 'Disabled in Read-Only Mode' : quickActionLabel}
                  className="rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
                >
                  {isReadOnlyMode ? 'Read-Only' : quickActionLabel}
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Global Business Unit Scope Strip */}
        <div className="border-b border-slate-200 bg-white px-4 py-2 lg:px-8 print:hidden">
          <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 max-w-full items-center gap-2 text-xs text-slate-600">
              <Building2 className="h-3.5 w-3.5 text-[#15803D] shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline font-semibold text-slate-800 whitespace-nowrap">
                Karobar Unit:
              </span>
              <div
                role="tablist"
                aria-label="Karobar business unit scope"
                className="flex max-w-full flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeBusinessUnit === 'all'}
                  onClick={() => setActiveBusinessUnit('all')}
                  className={`rounded-md px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeBusinessUnit === 'all'
                      ? 'bg-[#0D241C] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All Karobar
                </button>
                {businessUnits.map((unit) => (
                  <button
                    key={unit.id}
                    type="button"
                    role="tab"
                    aria-selected={activeBusinessUnit === unit.id}
                    onClick={() => setActiveBusinessUnit(unit.id)}
                    className={`rounded-md px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                      activeBusinessUnit === unit.id
                        ? 'bg-[#15803D] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {unit.name}
                  </button>
                ))}
              </div>
            </div>
            <div className="hidden sm:flex items-center gap-3 text-[11px] font-medium text-slate-500">
              <span>FY {settings.fiscalYearLabel || '2082/83 BS'}</span>
              <span>·</span>
              <span>VAT {settings.defaultVatRate ?? 13}% Optional</span>
              <span>·</span>
              <span>Auto GL Posting On</span>
            </div>
          </div>
        </div>

        {/* Scrollable Workspace */}
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-5 pb-24 lg:px-8 lg:py-7 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (Thumb-Zone Ergonomics, safe-area aware) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid min-h-[60px] grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur-md pt-1 pb-safe lg:hidden"
      >
        {MOBILE_BOTTOM_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex flex-col items-center justify-center min-h-[48px] transition-colors ${
                isActive ? 'text-[#15803D]' : 'text-slate-500'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="mt-0.5 text-[10px] font-semibold tracking-tight whitespace-nowrap">
                {item.shortLabel}
              </span>
              {item.id === 'billing' && pendingOrdersCount > 0 && (
                <span className="absolute top-1.5 right-3 font-mono text-[10px] font-bold text-amber-600">
                  {pendingOrdersCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Mobile Slide-Over Menu (All 11 ERP & Mandi Views) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-[#0D241C] text-white shadow-2xl pt-safe pb-safe">
            <div className="flex h-14 items-center justify-between border-b border-white/10 px-4 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                {settings.logoDataUrl ? (
                  <img
                    src={settings.logoDataUrl}
                    alt={settings.firmName}
                    className="h-8 w-8 rounded-lg object-contain bg-white p-0.5 shrink-0"
                  />
                ) : (
                  <div className="h-8 w-8 rounded-lg bg-emerald-500/20 text-emerald-200 font-bold text-[11px] flex items-center justify-center shrink-0">
                    {getCompanyInitials(settings.firmName)}
                  </div>
                )}
                <span className="font-display text-sm font-bold truncate">
                  {settings.firmName || 'VyaparKhata ERP'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-emerald-100 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-3">
              {NAV_GROUPS.map((group) => (
                <div key={group.heading}>
                  <div className="mb-1 px-3 text-[10px] font-bold uppercase tracking-widest text-emerald-300/60">
                    {group.heading}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onSelectTab(item.id);
                            setMobileMenuOpen(false);
                          }}
                          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium min-h-[42px] ${
                            isActive ? 'bg-[#15803D] text-white' : 'text-emerald-100 hover:bg-white/10'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <div className="space-y-2 border-t border-white/10 p-4">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setPortalView('seller');
                }}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/10 py-2.5 text-xs font-semibold text-white min-h-[44px]"
              >
                <Smartphone className="h-4 w-4" />
                <span>Switch to Buyer Portal</span>
              </button>
              <PWAInstallButton variant="sidebar" />
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void logout();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-medium text-emerald-200 hover:bg-white/10 min-h-[44px]"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
