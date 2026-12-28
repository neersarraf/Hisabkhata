import React, { useMemo, useState } from 'react';
import {
  Building2,
  CalendarClock,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  usePlatformTenant,
  type CreateClientCompanyPayload,
} from '../context/PlatformTenantContext';
import type { ClientCompany, LicensePlanTier, LicenseRecord } from '../types';
import {
  buildRouteUrl,
  compressLogoFileToDataUrl,
  evaluateLicenseAccess,
  extendExpiryDate,
  generateLicenseKey,
  getCompanyInitials,
} from '../utils/tenantLogic';
import { getTodayIso } from '../utils/mandiLogic';

type MasterTab = 'overview' | 'companies' | 'licenses' | 'admins';

interface HandoverInfo {
  companyName: string;
  licenseKey: string;
  planTier: LicensePlanTier;
  maxUsers: number;
  expiryDate: string;
  corporateAdminUsername?: string;
  corporateAdminPassword?: string;
}

const PLAN_DEFAULTS: Record<LicensePlanTier, { label: string; seats: number }> = {
  starter: { label: 'Starter', seats: 5 },
  business: { label: 'Business', seats: 15 },
  enterprise: { label: 'Enterprise', seats: 50 },
};

export const MasterAdminConsole: React.FC = () => {
  const {
    masterSessionMode,
    masterUser,
    companies,
    licenses,
    platformUsers,
    localAccounts,
    loadingPlatform,
    navigateTo,
    signOutMaster,
    createClientCompany,
    updateClientCompany,
    toggleCompanyStatus,
    renewLicense,
    updateLicensePolicy,
    toggleLicenseStatus,
    regenerateLicenseKey,
    provisionCompanyUser,
  } = usePlatformTenant();

  const [activeTab, setActiveTab] = useState<MasterTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expiring' | 'readonly'>('all');
  const [bannerNotice, setBannerNotice] = useState<{ text: string; tone: 'success' | 'warning' } | null>(null);

  // Modals
  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<ClientCompany | null>(null);
  const [handoverModal, setHandoverModal] = useState<HandoverInfo | null>(null);
  const [copiedHandover, setCopiedHandover] = useState(false);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  // Renew / Policy modal
  const [licenseModalTarget, setLicenseModalTarget] = useState<LicenseRecord | null>(null);
  const [customExpiryDate, setCustomExpiryDate] = useState('');
  const [editPlanTier, setEditPlanTier] = useState<LicensePlanTier>('business');
  const [editMaxUsers, setEditMaxUsers] = useState(15);

  // Regenerate key confirmation modal (no window.confirm)
  const [regenConfirmTarget, setRegenConfirmTarget] = useState<LicenseRecord | null>(null);

  // Provision Corporate Admin modal
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [adminCompanyId, setAdminCompanyId] = useState('');
  const [adminDisplayName, setAdminDisplayName] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminRole, setAdminRole] = useState<'corporate_admin' | 'staff'>('corporate_admin');

  // Company Create/Edit Form State
  const [formName, setFormName] = useState('');
  const [formTagline, setFormTagline] = useState('');
  const [formLogoDataUrl, setFormLogoDataUrl] = useState('');
  const [formPanVat, setFormPanVat] = useState('');
  const [formRegNo, setFormRegNo] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formFiscalYear, setFormFiscalYear] = useState('2082/83');
  const [formVatRate, setFormVatRate] = useState(13);
  const [formInvoiceFooter, setFormInvoiceFooter] = useState('Thank you for your business.');
  const [formLicenseKey, setFormLicenseKey] = useState(() => generateLicenseKey());
  const [formPlanTier, setFormPlanTier] = useState<LicensePlanTier>('business');
  const [formMaxUsers, setFormMaxUsers] = useState(15);
  const [formExpiryDate, setFormExpiryDate] = useState(() => extendExpiryDate(getTodayIso(), getTodayIso(), 365));
  const [formNotes, setFormNotes] = useState('');
  const [includeCorpAdmin, setIncludeCorpAdmin] = useState(true);
  const [formCorpName, setFormCorpName] = useState('');
  const [formCorpUsername, setFormCorpUsername] = useState('');
  const [formCorpPassword, setFormCorpPassword] = useState('');
  const [formCorpPhone, setFormCorpPhone] = useState('');
  const [formError, setFormError] = useState('');
  const [formSubmitting, setFormSubmitting] = useState(false);

  const showNotice = (text: string, tone: 'success' | 'warning' = 'success') => {
    setBannerNotice({ text, tone });
    window.setTimeout(() => {
      setBannerNotice((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  };

  const todayIso = getTodayIso();

  const licenseById = useMemo(() => {
    const map = new Map<string, LicenseRecord>();
    for (const l of licenses) map.set(l.id, l);
    return map;
  }, [licenses]);

  const companyById = useMemo(() => {
    const map = new Map<string, ClientCompany>();
    for (const c of companies) map.set(c.id, c);
    return map;
  }, [companies]);

  // Unified user list across cloud users & local provisioned accounts
  const allCompanyUsers = useMemo(() => {
    if (masterSessionMode === 'cloud') {
      return platformUsers;
    }
    return localAccounts.map((a) => ({
      uid: a.uid,
      username: a.username,
      displayName: a.displayName,
      email: a.email,
      phone: a.phone || '',
      role: a.role,
      companyId: a.companyId,
      companyName: a.companyName,
      approvalStatus: 'approved' as const,
      approvedAt: a.createdAtIso,
    }));
  }, [localAccounts, masterSessionMode, platformUsers]);

  const userCountByCompany = useMemo(() => {
    const counts = new Map<string, number>();
    for (const u of allCompanyUsers) {
      if (u.companyId && u.approvalStatus === 'approved' && u.role !== 'master_admin') {
        counts.set(u.companyId, (counts.get(u.companyId) || 0) + 1);
      }
    }
    return counts;
  }, [allCompanyUsers]);

  const kpis = useMemo(() => {
    let activeCount = 0;
    let expiringSoonCount = 0;
    let readOnlyCount = 0;
    for (const comp of companies) {
      const lic = licenseById.get(comp.licenseId) || licenses.find((l) => l.companyId === comp.id) || null;
      const access = evaluateLicenseAccess(comp, lic, todayIso);
      if (access.mode === 'read_only') readOnlyCount++;
      else if (access.mode === 'expiring_soon') {
        activeCount++;
        expiringSoonCount++;
      } else {
        activeCount++;
      }
    }
    return {
      totalCompanies: companies.length,
      activeLicenses: activeCount,
      expiringSoon: expiringSoonCount,
      readOnlyOrSuspended: readOnlyCount,
      totalUsers: allCompanyUsers.filter((u) => u.role !== 'master_admin').length,
    };
  }, [allCompanyUsers, companies, licenseById, licenses, todayIso]);

  const filteredCompanies = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return companies.filter((c) => {
      const lic = licenseById.get(c.licenseId) || licenses.find((l) => l.companyId === c.id) || null;
      const access = evaluateLicenseAccess(c, lic, todayIso);
      if (statusFilter === 'active' && access.mode === 'read_only') return false;
      if (statusFilter === 'expiring' && access.mode !== 'expiring_soon') return false;
      if (statusFilter === 'readonly' && access.mode !== 'read_only') return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.panVatNo || '').toLowerCase().includes(q) ||
        c.licenseKey.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q)
      );
    });
  }, [companies, licenseById, licenses, searchQuery, statusFilter, todayIso]);

  const filteredLicenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return licenses.filter((l) => {
      const comp = companyById.get(l.companyId) || null;
      const access = evaluateLicenseAccess(comp, l, todayIso);
      if (statusFilter === 'active' && access.mode === 'read_only') return false;
      if (statusFilter === 'expiring' && access.mode !== 'expiring_soon') return false;
      if (statusFilter === 'readonly' && access.mode !== 'read_only') return false;
      if (!q) return true;
      return (
        l.companyName.toLowerCase().includes(q) ||
        l.licenseKey.toLowerCase().includes(q) ||
        l.planTier.toLowerCase().includes(q)
      );
    });
  }, [companyById, licenses, searchQuery, statusFilter, todayIso]);

  const openCreateCompanyModal = () => {
    setEditingCompany(null);
    setFormName('');
    setFormTagline('');
    setFormLogoDataUrl('');
    setFormPanVat('');
    setFormRegNo('');
    setFormAddress('');
    setFormPhone('');
    setFormEmail('');
    setFormFiscalYear('2082/83');
    setFormVatRate(13);
    setFormInvoiceFooter('Thank you for your business.');
    setFormLicenseKey(generateLicenseKey());
    setFormPlanTier('business');
    setFormMaxUsers(15);
    setFormExpiryDate(extendExpiryDate(todayIso, todayIso, 365));
    setFormNotes('');
    setIncludeCorpAdmin(true);
    setFormCorpName('');
    setFormCorpUsername('');
    setFormCorpPassword('');
    setFormCorpPhone('');
    setFormError('');
    setCompanyModalOpen(true);
  };

  const openEditCompanyModal = (comp: ClientCompany) => {
    setEditingCompany(comp);
    setFormName(comp.name);
    setFormTagline(comp.tagline || '');
    setFormLogoDataUrl(comp.logoDataUrl || '');
    setFormPanVat(comp.panVatNo || '');
    setFormRegNo(comp.registrationNo || '');
    setFormAddress(comp.address);
    setFormPhone(comp.phone);
    setFormEmail(comp.email || '');
    setFormFiscalYear(comp.fiscalYearLabel || '2082/83');
    setFormVatRate(comp.defaultVatRate ?? 13);
    setFormInvoiceFooter(comp.invoiceFooter || 'Thank you for your business.');
    setIncludeCorpAdmin(false);
    setFormError('');
    setCompanyModalOpen(true);
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    try {
      const dataUrl = await compressLogoFileToDataUrl(file);
      setFormLogoDataUrl(dataUrl);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not process logo image.');
    }
  };

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFormSubmitting(true);
    try {
      if (editingCompany) {
        await updateClientCompany({
          companyId: editingCompany.id,
          name: formName.trim(),
          tagline: formTagline.trim(),
          logoDataUrl: formLogoDataUrl,
          panVatNo: formPanVat.trim(),
          registrationNo: formRegNo.trim(),
          address: formAddress.trim(),
          phone: formPhone.trim(),
          email: formEmail.trim(),
          invoiceFooter: formInvoiceFooter.trim(),
          defaultVatRate: Number(formVatRate) || 13,
          fiscalYearLabel: formFiscalYear.trim() || '2082/83',
          status: editingCompany.status,
        });
        setCompanyModalOpen(false);
        showNotice(`Updated ${formName.trim()} details and branding.`);
      } else {
        const payload: CreateClientCompanyPayload = {
          name: formName.trim(),
          tagline: formTagline.trim(),
          logoDataUrl: formLogoDataUrl,
          panVatNo: formPanVat.trim(),
          registrationNo: formRegNo.trim(),
          address: formAddress.trim(),
          phone: formPhone.trim(),
          email: formEmail.trim(),
          invoiceFooter: formInvoiceFooter.trim(),
          defaultVatRate: Number(formVatRate) || 13,
          fiscalYearLabel: formFiscalYear.trim() || '2082/83',
          licenseKey: formLicenseKey.trim(),
          planTier: formPlanTier,
          maxUsers: Math.max(1, Math.round(Number(formMaxUsers) || 5)),
          expiryDate: formExpiryDate,
          notes: formNotes.trim(),
        };
        if (includeCorpAdmin) {
          if (!formCorpName.trim() || !formCorpUsername.trim() || formCorpPassword.length < 6) {
            throw new Error(
              'Corporate Admin full name, username, and password (min 6 chars) are required — or uncheck Corporate Admin creation.'
            );
          }
          payload.corporateAdminName = formCorpName.trim();
          payload.corporateAdminUsername = formCorpUsername.trim();
          payload.corporateAdminPassword = formCorpPassword;
          payload.corporateAdminPhone = formCorpPhone.trim() || formPhone.trim();
        }
        const created = await createClientCompany(payload);
        setCompanyModalOpen(false);
        setHandoverModal({
          companyName: created.company.name,
          licenseKey: created.license.licenseKey,
          planTier: created.license.planTier,
          maxUsers: created.license.maxUsers,
          expiryDate: created.license.expiryDate,
          corporateAdminUsername: created.corporateAdminUsername,
          corporateAdminPassword: includeCorpAdmin ? formCorpPassword : undefined,
        });
        showNotice(`Client company "${created.company.name}" provisioned with license ${created.license.licenseKey}.`);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save client company.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const openLicenseEditor = (lic: LicenseRecord) => {
    setLicenseModalTarget(lic);
    setCustomExpiryDate(lic.expiryDate);
    setEditPlanTier(lic.planTier);
    setEditMaxUsers(lic.maxUsers);
  };

  const handleSaveLicenseChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!licenseModalTarget) return;
    setFormSubmitting(true);
    try {
      await updateLicensePolicy(licenseModalTarget.id, editPlanTier, Math.max(1, Number(editMaxUsers) || 5));
      if (customExpiryDate && customExpiryDate !== licenseModalTarget.expiryDate) {
        await renewLicense(licenseModalTarget.id, customExpiryDate);
      }
      setLicenseModalTarget(null);
      showNotice(`License updated for ${licenseModalTarget.companyName}.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'License update failed.', 'warning');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleQuickRenew = async (lic: LicenseRecord, days: number) => {
    try {
      await renewLicense(lic.id, days);
      showNotice(`Extended ${lic.companyName} license by +${days} days.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Renewal failed.', 'warning');
    }
  };

  const handleConfirmRegenerateKey = async () => {
    if (!regenConfirmTarget) return;
    try {
      const nextKey = await regenerateLicenseKey(regenConfirmTarget.id);
      showNotice(`Generated new key ${nextKey} for ${regenConfirmTarget.companyName}.`);
      setRegenConfirmTarget(null);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Key regeneration failed.', 'warning');
    }
  };

  const openProvisionAdminModal = (preselectedCompanyId?: string) => {
    const cid = preselectedCompanyId || companies[0]?.id || '';
    setAdminCompanyId(cid);
    setAdminDisplayName('');
    setAdminUsername('');
    setAdminPassword('');
    setAdminPhone('');
    setAdminRole('corporate_admin');
    setFormError('');
    setAdminModalOpen(true);
  };

  const handleProvisionAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const targetCompany = companyById.get(adminCompanyId);
    if (!targetCompany) {
      setFormError('Select a client company first.');
      return;
    }
    setFormSubmitting(true);
    try {
      const created = await provisionCompanyUser({
        companyId: targetCompany.id,
        companyName: targetCompany.name,
        displayName: adminDisplayName.trim(),
        identifier: adminUsername.trim(),
        password: adminPassword,
        phone: adminPhone.trim(),
        role: adminRole,
        createdByRole: 'master_admin',
      });
      const lic = licenseById.get(targetCompany.licenseId) || licenses.find((l) => l.companyId === targetCompany.id);
      setAdminModalOpen(false);
      setHandoverModal({
        companyName: targetCompany.name,
        licenseKey: lic?.licenseKey || targetCompany.licenseKey,
        planTier: lic?.planTier || 'business',
        maxUsers: lic?.maxUsers || 15,
        expiryDate: lic?.expiryDate || '',
        corporateAdminUsername: created.username,
        corporateAdminPassword: adminPassword,
      });
      showNotice(`Provisioned ${adminRole === 'corporate_admin' ? 'Corporate Admin' : 'Staff'} @${created.username} for ${targetCompany.name}.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create corporate admin.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const copyText = async (text: string, keyId?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      if (keyId) {
        setCopiedKeyId(keyId);
        window.setTimeout(() => setCopiedKeyId((curr) => (curr === keyId ? null : curr)), 2000);
      } else {
        setCopiedHandover(true);
        window.setTimeout(() => setCopiedHandover(false), 2200);
      }
    } catch {
      showNotice('Copy failed — please select and copy manually.', 'warning');
    }
  };

  const clientErpUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${buildRouteUrl('client_erp', window.location.pathname)}`
      : '/';

  const buildHandoverCopyText = (h: HandoverInfo) =>
    [
      `VyaparKhata ERP — Client Onboarding Details`,
      `Company: ${h.companyName}`,
      `ERP Login URL: ${clientErpUrl}`,
      `License Key: ${h.licenseKey}`,
      `Plan: ${PLAN_DEFAULTS[h.planTier].label} (Max ${h.maxUsers} users)`,
      h.expiryDate ? `Valid Until: ${h.expiryDate}` : '',
      h.corporateAdminUsername ? `Corporate Admin Username: ${h.corporateAdminUsername}` : '',
      h.corporateAdminPassword ? `Temporary Password: ${h.corporateAdminPassword}` : '',
      ``,
      `First-Time Setup: Open the ERP URL, activate with the License Key above, then sign in with your Corporate Admin Username & Password.`,
    ]
      .filter(Boolean)
      .join('\n');

  const navItems: { id: MasterTab; label: string; icon: React.ReactNode; count?: number }[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    {
      id: 'companies',
      label: 'Client Companies',
      icon: <Building2 className="w-4 h-4" />,
      count: companies.length,
    },
    {
      id: 'licenses',
      label: 'Licenses & Keys',
      icon: <KeyRound className="w-4 h-4" />,
      count: licenses.length,
    },
    {
      id: 'admins',
      label: 'Corporate Admins',
      icon: <Users className="w-4 h-4" />,
      count: allCompanyUsers.filter((u) => u.role !== 'master_admin').length,
    },
  ];

  const renderStatusText = (comp: ClientCompany | null, lic: LicenseRecord | null) => {
    const access = evaluateLicenseAccess(comp, lic, todayIso);
    if (access.mode === 'read_only') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
          <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
          {access.statusLabel}
        </span>
      );
    }
    if (access.mode === 'expiring_soon') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
          {access.statusLabel}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
        Active
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Obsidian Slate Sidebar */}
      <aside className="hidden lg:flex lg:w-64 xl:w-68 flex-col bg-slate-950 text-slate-200 border-r border-slate-800 shrink-0">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-800/90">
          <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-white truncate">Master Console</p>
            <p className="text-[11px] text-slate-400 truncate">
              {masterSessionMode === 'cloud' ? 'Cloud Registry' : 'Local Preview'}
            </p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  {item.label}
                </span>
                {typeof item.count === 'number' && (
                  <span className="text-xs font-mono tabular-nums text-slate-400">{item.count}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/90 space-y-2.5">
          <div className="text-xs text-slate-400 truncate">
            Signed in: <span className="text-slate-200 font-medium">{masterUser?.email || 'Master Owner'}</span>
          </div>
          <button
            type="button"
            onClick={() => navigateTo('client_erp')}
            className="w-full h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Client ERP
          </button>
          <button
            type="button"
            onClick={() => void signOutMaster()}
            className="w-full h-9 px-3 rounded-lg hover:bg-rose-500/15 text-xs font-medium text-slate-400 hover:text-rose-300 flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out Master
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileNavOpen(false)} />
          <div className="relative z-10 w-72 max-w-[85vw] bg-slate-950 text-slate-200 flex flex-col h-full shadow-2xl">
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <span className="font-bold text-white text-sm">Master Console</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-sm font-medium ${
                    activeTab === item.id
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'text-slate-300 hover:bg-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    {item.label}
                  </span>
                  {typeof item.count === 'number' && (
                    <span className="text-xs font-mono tabular-nums text-slate-400">{item.count}</span>
                  )}
                </button>
              ))}
            </nav>
            <div className="p-4 border-t border-slate-800 space-y-2">
              <button
                type="button"
                onClick={() => navigateTo('client_erp')}
                className="w-full h-10 rounded-lg bg-slate-900 border border-slate-700 text-xs font-medium text-white flex items-center justify-center gap-2"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Client ERP
              </button>
              <button
                type="button"
                onClick={() => void signOutMaster()}
                className="w-full h-10 rounded-lg text-xs font-medium text-rose-300 hover:bg-rose-500/15 flex items-center justify-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out Master
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {activeTab === 'overview' && 'Platform Overview'}
                {activeTab === 'companies' && 'Client Companies & Branding'}
                {activeTab === 'licenses' && 'Licenses & Access Control'}
                {activeTab === 'admins' && 'Corporate Admins & Users'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openProvisionAdminModal()}
              className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Corporate Admin
            </button>
            <button
              type="button"
              onClick={openCreateCompanyModal}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 text-emerald-400" />
              New Client Company
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-6">
          {bannerNotice && (
            <div
              className={`px-4 py-3 rounded-lg border text-xs font-medium flex items-center justify-between gap-3 ${
                bannerNotice.tone === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <span>{bannerNotice.text}</span>
              <button
                type="button"
                aria-label="Dismiss notice"
                onClick={() => setBannerNotice(null)}
                className="text-current opacity-70 hover:opacity-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* KPI Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">Total Client Companies</p>
              <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                {kpis.totalCompanies}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Isolated tenant workspaces</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">Active Licenses</p>
              <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-1.5">
                {kpis.activeLicenses}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Full read &amp; write enabled</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">Expiring Within 15d</p>
              <p className="text-2xl font-bold text-amber-600 tabular-nums mt-1.5">
                {kpis.expiringSoon}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Renewal follow-up needed</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">Read-Only / Suspended</p>
              <p className="text-2xl font-bold text-rose-700 tabular-nums mt-1.5">
                {kpis.readOnlyOrSuspended}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">Reports viewable, writes blocked</p>
            </div>
          </section>

          {/* Search & Filter Toolbar (Companies & Licenses) */}
          {(activeTab === 'companies' || activeTab === 'licenses' || activeTab === 'overview') && (
            <section className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search company, PAN/VAT, or license key..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto">
                {(
                  [
                    ['all', 'All'],
                    ['active', 'Active'],
                    ['expiring', 'Expiring Soon'],
                    ['readonly', 'Read-Only'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === key
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* OVERVIEW OR COMPANIES TABLE */}
          {(activeTab === 'overview' || activeTab === 'companies') && (
            <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Client Companies Directory</h2>
                  <p className="text-xs text-slate-500">
                    Manage company logos, PAN/VAT branding, license status, and Corporate Admin onboarding
                  </p>
                </div>
                {loadingPlatform && <span className="text-xs text-slate-400">Syncing...</span>}
              </div>

              {filteredCompanies.length === 0 ? (
                <div className="p-10 text-center">
                  <Building2 className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-700">No client companies found</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Click &ldquo;New Client Company&rdquo; to onboard your first client with a license key.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="py-3 px-3">Company &amp; Branding</th>
                        <th className="py-3 px-3">License Key</th>
                        <th className="py-3 px-3">Plan &amp; Seats</th>
                        <th className="py-3 px-3">Expiry</th>
                        <th className="py-3 px-3">Status</th>
                        <th className="py-3 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredCompanies.map((comp) => {
                        const lic =
                          licenseById.get(comp.licenseId) ||
                          licenses.find((l) => l.companyId === comp.id) ||
                          null;
                        const usedSeats = userCountByCompany.get(comp.id) || 0;
                        const maxSeats = lic?.maxUsers ?? 10;
                        return (
                          <tr key={comp.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3 px-3 max-w-[260px]">
                              <div className="flex items-center gap-2.5 min-w-0">
                                {comp.logoDataUrl ? (
                                  <img
                                    src={comp.logoDataUrl}
                                    alt={comp.name}
                                    className="w-9 h-9 rounded-lg object-contain border border-slate-200 bg-white p-0.5 shrink-0"
                                  />
                                ) : (
                                  <div className="w-9 h-9 rounded-lg bg-slate-900 text-emerald-400 font-bold text-xs flex items-center justify-center shrink-0">
                                    {getCompanyInitials(comp.name)}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900 truncate" title={comp.name}>{comp.name}</p>
                                  <p className="text-[11px] text-slate-500 truncate" title={comp.address}>
                                    {comp.panVatNo ? `PAN: ${comp.panVatNo} · ` : ''}
                                    {comp.address}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-1">
                                <span className="font-mono text-[11px] font-semibold text-slate-800 whitespace-nowrap">
                                  {lic?.licenseKey || comp.licenseKey}
                                </span>
                                <button
                                  type="button"
                                  aria-label="Copy license key"
                                  onClick={() => void copyText(lic?.licenseKey || comp.licenseKey, comp.id)}
                                  className="p-1 rounded hover:bg-slate-200/70 text-slate-500 shrink-0"
                                  title="Copy license key"
                                >
                                  {copiedKeyId === comp.id ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <p className="font-semibold text-slate-800 capitalize">
                                {lic?.planTier || 'business'}
                              </p>
                              <p className="text-[11px] text-slate-500 tabular-nums">
                                {usedSeats} / {maxSeats} seats
                              </p>
                            </td>
                            <td className="py-3 px-3 font-mono text-[11px] tabular-nums text-slate-700 whitespace-nowrap">
                              {lic?.expiryDate || '—'}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              {renderStatusText(comp, lic)}
                            </td>
                            <td className="py-3 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditCompanyModal(comp)}
                                  className="px-2 py-1 rounded-md border border-slate-200 hover:bg-slate-100 text-[11px] text-slate-700 font-medium inline-flex items-center gap-1"
                                  title="Edit company details & logo"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setHandoverModal({
                                      companyName: comp.name,
                                      licenseKey: lic?.licenseKey || comp.licenseKey,
                                      planTier: lic?.planTier || 'business',
                                      maxUsers: lic?.maxUsers || 15,
                                      expiryDate: lic?.expiryDate || '',
                                    })
                                  }
                                  className="px-2 py-1 rounded-md border border-slate-200 hover:bg-slate-100 text-[11px] text-slate-700 font-medium"
                                  title="Onboarding handover card"
                                >
                                  Handover
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openProvisionAdminModal(comp.id)}
                                  className="px-2 py-1 rounded-md border border-slate-200 hover:bg-slate-100 text-[11px] text-slate-700 font-medium inline-flex items-center gap-1"
                                  title="Create Corporate Admin"
                                >
                                  <UserPlus className="w-3 h-3" />
                                  Admin
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void toggleCompanyStatus(comp.id).then(() =>
                                      showNotice(
                                        comp.status === 'active'
                                          ? `${comp.name} suspended (client placed in Read-Only Mode).`
                                          : `${comp.name} reactivated.`
                                      )
                                    )
                                  }
                                  className={`px-2 py-1 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 ${
                                    comp.status === 'active'
                                      ? 'border-rose-200 text-rose-700 hover:bg-rose-50'
                                      : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                  }`}
                                >
                                  {comp.status === 'active' ? (
                                    <>
                                      <PauseCircle className="w-3 h-3" />
                                      Suspend
                                    </>
                                  ) : (
                                    <>
                                      <PlayCircle className="w-3 h-3" />
                                      Activate
                                    </>
                                  )}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* LICENSES & KEYS TAB */}
          {activeTab === 'licenses' && (
            <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
                <h2 className="text-sm font-bold text-slate-900">License Keys &amp; Renewal Control</h2>
                <p className="text-xs text-slate-500">
                  Extend expiry dates, adjust max user seats, regenerate compromised keys, or enforce Read-Only mode
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Company</th>
                      <th className="py-3 px-4">License Key</th>
                      <th className="py-3 px-4">Plan / Seats</th>
                      <th className="py-3 px-4">Issued → Expiry</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Lifecycle Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredLicenses.map((lic) => {
                      const comp = companyById.get(lic.companyId) || null;
                      return (
                        <tr key={lic.id} className="hover:bg-slate-50/70">
                          <td className="py-3.5 px-4 font-semibold text-slate-900">{lic.companyName}</td>
                          <td className="py-3.5 px-4 font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {lic.licenseKey}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span className="capitalize font-medium text-slate-800">{lic.planTier}</span>
                            <span className="text-slate-400 mx-1.5">·</span>
                            <span className="tabular-nums text-slate-600">{lic.maxUsers} max users</span>
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {lic.issuedDate} → <strong className="text-slate-900">{lic.expiryDate}</strong>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">{renderStatusText(comp, lic)}</td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleQuickRenew(lic, 90)}
                                className="px-2.5 py-1.5 rounded-md border border-emerald-200 text-emerald-700 hover:bg-emerald-50 font-semibold"
                              >
                                +90d
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleQuickRenew(lic, 365)}
                                className="px-2.5 py-1.5 rounded-md border border-emerald-200 text-emerald-700 hover:bg-emerald-50 font-semibold"
                              >
                                +1 Yr
                              </button>
                              <button
                                type="button"
                                onClick={() => openLicenseEditor(lic)}
                                className="px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 font-medium inline-flex items-center gap-1"
                              >
                                <CalendarClock className="w-3.5 h-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setRegenConfirmTarget(lic)}
                                className="px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 font-medium inline-flex items-center gap-1"
                                title="Regenerate license key"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                Rotate
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void toggleLicenseStatus(lic.id).then(() =>
                                    showNotice(
                                      lic.status === 'active'
                                        ? `License suspended for ${lic.companyName} (Read-Only Mode active).`
                                        : `License reactivated for ${lic.companyName}.`
                                    )
                                  )
                                }
                                className={`px-2.5 py-1.5 rounded-md border font-medium ${
                                  lic.status === 'active'
                                    ? 'border-rose-200 text-rose-700 hover:bg-rose-50'
                                    : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                }`}
                              >
                                {lic.status === 'active' ? 'Suspend' : 'Activate'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* CORPORATE ADMINS TAB */}
          {activeTab === 'admins' && (
            <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Corporate Admins &amp; Company Users</h2>
                  <p className="text-xs text-slate-500">
                    Provision dedicated Corporate Admin credentials for any client company
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openProvisionAdminModal()}
                  className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5 text-emerald-400" />
                  Create Corporate Admin
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Name</th>
                      <th className="py-3 px-4">Username / Login</th>
                      <th className="py-3 px-4">Client Company</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {allCompanyUsers.filter((u) => u.role !== 'master_admin').length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-slate-500">
                          No corporate admins provisioned yet. Create one using the button above.
                        </td>
                      </tr>
                    ) : (
                      allCompanyUsers
                        .filter((u) => u.role !== 'master_admin')
                        .map((u) => (
                          <tr key={u.uid} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4 font-semibold text-slate-900">{u.displayName}</td>
                            <td className="py-3 px-4 font-mono text-slate-700">
                              @{u.username || u.email.split('@')[0]}
                            </td>
                            <td className="py-3 px-4 text-slate-700">
                              {u.companyName || companyById.get(u.companyId || '')?.name || 'Default Tenant'}
                            </td>
                            <td className="py-3 px-4 capitalize font-medium text-slate-800">
                              {u.role.replace('_', ' ')}
                            </td>
                            <td className="py-3 px-4 capitalize text-emerald-700 font-semibold">
                              {u.approvalStatus}
                            </td>
                          </tr>
                        ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </main>
      </div>

      {/* ADD / EDIT CLIENT COMPANY MODAL */}
      {companyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl my-auto max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingCompany ? `Edit Client: ${editingCompany.name}` : 'Onboard New Client Company'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure company logo, legal details, license key, and Corporate Admin login
                </p>
              </div>
              <button
                type="button"
                aria-label="Close company modal"
                onClick={() => setCompanyModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCompany} className="flex-1 overflow-y-auto p-6 space-y-5">
              {formError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
                  {formError}
                </div>
              )}

              {/* Logo Upload */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-xl border border-slate-200 bg-slate-50/70">
                <div className="w-16 h-16 rounded-xl border border-slate-200 bg-white flex items-center justify-center overflow-hidden shrink-0">
                  {formLogoDataUrl ? (
                    <img src={formLogoDataUrl} alt="Company Logo" className="w-full h-full object-contain p-1" />
                  ) : (
                    <span className="text-sm font-bold text-slate-400">
                      {getCompanyInitials(formName || 'VK')}
                    </span>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-slate-800">Company Logo</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    PNG, JPG, or WebP. Automatically compressed and displayed on Client Login, Sidebar &amp; Reports.
                  </p>
                  <div className="mt-2.5 flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Upload Logo
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleLogoFileChange}
                        className="hidden"
                      />
                    </label>
                    {formLogoDataUrl && (
                      <button
                        type="button"
                        onClick={() => setFormLogoDataUrl('')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Company Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Company Legal Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g. Everest Agro Traders Pvt. Ltd."
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tagline / Business Subtitle
                  </label>
                  <input
                    type="text"
                    value={formTagline}
                    onChange={(e) => setFormTagline(e.target.value)}
                    placeholder="e.g. Wholesale Trading & Distribution"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">PAN / VAT No.</label>
                  <input
                    type="text"
                    value={formPanVat}
                    onChange={(e) => setFormPanVat(e.target.value)}
                    placeholder="e.g. 609841223"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Registration No.</label>
                  <input
                    type="text"
                    value={formRegNo}
                    onChange={(e) => setFormRegNo(e.target.value)}
                    placeholder="e.g. OCR-2082-114"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Address *</label>
                  <input
                    type="text"
                    required
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.target.value)}
                    placeholder="e.g. Adarshnagar, Birgunj, Nepal"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phone / WhatsApp *</label>
                  <input
                    type="text"
                    required
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="9845001122"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Company Email</label>
                  <input
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="accounts@company.com.np"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Fiscal Year</label>
                  <input
                    type="text"
                    value={formFiscalYear}
                    onChange={(e) => setFormFiscalYear(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Default VAT (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={formVatRate}
                    onChange={(e) => setFormVatRate(Number(e.target.value))}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Invoice &amp; Report Footer</label>
                  <input
                    type="text"
                    value={formInvoiceFooter}
                    onChange={(e) => setFormInvoiceFooter(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              {/* License Configuration (Create Only) */}
              {!editingCompany && (
                <div className="pt-4 border-t border-slate-200 space-y-4">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    License Key &amp; Plan Policy
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        License Key *
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          required
                          value={formLicenseKey}
                          onChange={(e) => setFormLicenseKey(e.target.value.toUpperCase())}
                          className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                        <button
                          type="button"
                          onClick={() => setFormLicenseKey(generateLicenseKey())}
                          className="h-10 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Generate
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Plan Tier</label>
                      <select
                        value={formPlanTier}
                        onChange={(e) => {
                          const next = e.target.value as LicensePlanTier;
                          setFormPlanTier(next);
                          setFormMaxUsers(PLAN_DEFAULTS[next].seats);
                        }}
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      >
                        <option value="starter">Starter (5 seats default)</option>
                        <option value="business">Business (15 seats default)</option>
                        <option value="enterprise">Enterprise (50 seats default)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Max User Seats *</label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        required
                        value={formMaxUsers}
                        onChange={(e) => setFormMaxUsers(Number(e.target.value))}
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        License Expiry Date *
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="date"
                          required
                          value={formExpiryDate}
                          onChange={(e) => setFormExpiryDate(e.target.value)}
                          className="h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                        {[
                          [30, '+30 Days'],
                          [90, '+90 Days'],
                          [365, '+1 Year'],
                        ].map(([days, lbl]) => (
                          <button
                            key={lbl}
                            type="button"
                            onClick={() => setFormExpiryDate(extendExpiryDate(todayIso, todayIso, days as number))}
                            className="h-9 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 whitespace-nowrap"
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Optional Immediate Corporate Admin Provisioning */}
              {!editingCompany && (
                <div className="pt-4 border-t border-slate-200 space-y-3">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeCorpAdmin}
                      onChange={(e) => setIncludeCorpAdmin(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <span className="text-xs font-bold text-slate-800">
                      Create Corporate Admin Login immediately for this company
                    </span>
                  </label>
                  {includeCorpAdmin && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 p-4 rounded-xl bg-slate-50 border border-slate-200">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Corporate Admin Name *
                        </label>
                        <input
                          type="text"
                          value={formCorpName}
                          onChange={(e) => setFormCorpName(e.target.value)}
                          placeholder="e.g. Rajesh Gupta"
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Login Username *
                        </label>
                        <input
                          type="text"
                          value={formCorpUsername}
                          onChange={(e) => setFormCorpUsername(e.target.value)}
                          placeholder="e.g. everest_admin"
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Password (min 6 chars) *
                        </label>
                        <input
                          type="password"
                          value={formCorpPassword}
                          onChange={(e) => setFormCorpPassword(e.target.value)}
                          placeholder="Set login password"
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
                        <input
                          type="text"
                          value={formCorpPhone}
                          onChange={(e) => setFormCorpPhone(e.target.value)}
                          placeholder="Optional phone"
                          className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setCompanyModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="h-10 px-5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
                >
                  {formSubmitting
                    ? 'Saving...'
                    : editingCompany
                      ? 'Save Company Changes'
                      : 'Create Company & Issue License'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT LICENSE POLICY & RENEWAL MODAL */}
      {licenseModalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Edit License Policy</h3>
                <p className="text-xs text-slate-500">{licenseModalTarget.companyName}</p>
              </div>
              <button
                type="button"
                aria-label="Close license modal"
                onClick={() => setLicenseModalTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveLicenseChanges} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Plan Tier</label>
                <select
                  value={editPlanTier}
                  onChange={(e) => setEditPlanTier(e.target.value as LicensePlanTier)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="starter">Starter</option>
                  <option value="business">Business</option>
                  <option value="enterprise">Enterprise</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Max User Seats</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={editMaxUsers}
                  onChange={(e) => setEditMaxUsers(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Expiry Date</label>
                <input
                  type="date"
                  value={customExpiryDate}
                  onChange={(e) => setCustomExpiryDate(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setLicenseModalTarget(null)}
                  className="h-9 px-3.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                >
                  {formSubmitting ? 'Updating...' : 'Save License'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* REGENERATE KEY CONFIRMATION MODAL */}
      {regenConfirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Rotate License Key?</h3>
                <p className="text-xs text-slate-600 mt-1">
                  This will invalidate <span className="font-mono font-semibold">{regenConfirmTarget.licenseKey}</span>{' '}
                  for <strong>{regenConfirmTarget.companyName}</strong> and issue a fresh key. Share the new key with the client.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRegenConfirmTarget(null)}
                className="h-9 px-3.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRegenerateKey()}
                className="h-9 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
              >
                Rotate Key Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PROVISION CORPORATE ADMIN MODAL */}
      {adminModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Provision Company Account</h3>
                <p className="text-xs text-slate-500">Create a Corporate Admin or Staff login for a client</p>
              </div>
              <button
                type="button"
                aria-label="Close account modal"
                onClick={() => setAdminModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleProvisionAdmin} className="p-5 space-y-3.5">
              {formError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
                  {formError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Client Company *</label>
                <select
                  required
                  value={adminCompanyId}
                  onChange={(e) => setAdminCompanyId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="">Select company...</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Role *</label>
                <select
                  value={adminRole}
                  onChange={(e) => setAdminRole(e.target.value as 'corporate_admin' | 'staff')}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="corporate_admin">Corporate Admin (Full Company Control)</option>
                  <option value="staff">Company Staff (Operations &amp; Billing)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={adminDisplayName}
                  onChange={(e) => setAdminDisplayName(e.target.value)}
                  placeholder="e.g. Suman Karki"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Login Username *</label>
                <input
                  type="text"
                  required
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="e.g. suman_admin"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Password *</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
                <input
                  type="text"
                  value={adminPhone}
                  onChange={(e) => setAdminPhone(e.target.value)}
                  placeholder="98XXXXXXXX"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdminModalOpen(false)}
                  className="h-9 px-3.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                >
                  {formSubmitting ? 'Creating...' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CLIENT ONBOARDING HANDOVER CARD MODAL */}
      {handoverModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">
                  Client Onboarding Handover
                </p>
                <h3 className="text-base font-bold">{handoverModal.companyName}</h3>
              </div>
              <button
                type="button"
                aria-label="Close handover modal"
                onClick={() => setHandoverModal(null)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Client ERP URL</span>
                  <span className="font-mono text-slate-900 truncate max-w-[220px]">{clientErpUrl}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">License Key</span>
                  <span className="font-mono font-bold text-emerald-700">{handoverModal.licenseKey}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Plan &amp; Seats</span>
                  <span className="font-semibold text-slate-900">
                    {PLAN_DEFAULTS[handoverModal.planTier].label} ({handoverModal.maxUsers} users)
                  </span>
                </div>
                {handoverModal.expiryDate && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Valid Until</span>
                    <span className="font-mono text-slate-900">{handoverModal.expiryDate}</span>
                  </div>
                )}
                {handoverModal.corporateAdminUsername && (
                  <div className="pt-2 border-t border-slate-200 flex justify-between gap-3">
                    <span className="text-slate-500">Admin Username</span>
                    <span className="font-mono font-bold text-slate-900">
                      {handoverModal.corporateAdminUsername}
                    </span>
                  </div>
                )}
                {handoverModal.corporateAdminPassword && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Initial Password</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {handoverModal.corporateAdminPassword}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setHandoverModal(null)}
                  className="h-9 px-3.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => void copyText(buildHandoverCopyText(handoverModal))}
                  className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {copiedHandover ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedHandover ? 'Copied!' : 'Copy Handover Card'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
