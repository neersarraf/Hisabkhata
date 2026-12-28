import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, getProvisionerAuth, googleProvider } from '../firebase';
import { createEmptyWorkspaceDataset } from '../data/seedData';
import type {
  ActivatedDeviceCompany,
  BusinessUnit,
  ClientCompany,
  CompanyStatus,
  LicenseAccessState,
  LicenseLookupRecord,
  LicensePlanTier,
  LicenseRecord,
  LicenseStatus,
  UserProfile,
  UserRole,
} from '../types';
import {
  BOOTSTRAPPED_USERNAME_ADMIN_EMAIL,
  extractDisplayUsername,
  hashLocalPassword,
  isBootstrappedAdminEmail,
  mapFirebaseAuthError,
  normalizeLoginIdentifier,
} from '../utils/authLogic';
import { DEFAULT_BUSINESS_UNITS } from '../utils/karobarLogic';
import { generateDocId, getTodayIso } from '../utils/mandiLogic';
import {
  buildRouteUrl,
  createInitialDemoPlatformRegistry,
  evaluateLicenseAccess,
  extendExpiryDate,
  generateLicenseKey,
  normalizeLicenseKey,
  resolveAppRoute,
  stripLicenseKeyForId,
  validateClientCompanyInput,
  type AppRouteView,
  type DemoPlatformRegistry,
  type LocalProvisionedAccount,
} from '../utils/tenantLogic';

const ACTIVATED_COMPANY_STORAGE_KEY = 'vyaparkhata_activated_company_v1';
const DEMO_PLATFORM_STORAGE_KEY = 'vyaparkhata_demo_platform_registry_v1';

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function loadActivatedCompany(): ActivatedDeviceCompany | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ACTIVATED_COMPANY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActivatedDeviceCompany;
    if (parsed && parsed.companyId && parsed.licenseKey) {
      return parsed;
    }
  } catch {
    // ignore corrupted cache
  }
  return null;
}

function loadDemoRegistry(): DemoPlatformRegistry {
  const fallback = createInitialDemoPlatformRegistry(getTodayIso());
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(DEMO_PLATFORM_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<DemoPlatformRegistry>;
    if (Array.isArray(parsed.companies) && Array.isArray(parsed.licenses)) {
      return {
        companies: parsed.companies,
        licenses: parsed.licenses,
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      };
    }
  } catch {
    // ignore corrupted storage
  }
  return fallback;
}

export interface CreateClientCompanyPayload {
  name: string;
  tagline?: string;
  logoDataUrl?: string;
  panVatNo?: string;
  registrationNo?: string;
  address: string;
  phone: string;
  email?: string;
  invoiceFooter?: string;
  defaultVatRate?: number;
  fiscalYearLabel?: string;
  businessUnits?: BusinessUnit[];
  licenseKey: string;
  planTier: LicensePlanTier;
  maxUsers: number;
  expiryDate: string;
  notes?: string;
  // Optional immediate Corporate Admin creation
  corporateAdminName?: string;
  corporateAdminUsername?: string;
  corporateAdminPassword?: string;
  corporateAdminPhone?: string;
}

export interface UpdateClientCompanyPayload {
  companyId: string;
  name: string;
  tagline?: string;
  logoDataUrl?: string;
  panVatNo?: string;
  registrationNo?: string;
  address: string;
  phone: string;
  email?: string;
  invoiceFooter?: string;
  defaultVatRate?: number;
  fiscalYearLabel?: string;
  status: CompanyStatus;
}

export interface ProvisionCompanyUserPayload {
  companyId: string;
  companyName: string;
  displayName: string;
  identifier: string;
  password: string;
  phone?: string;
  role: 'corporate_admin' | 'staff' | 'seller';
  createdByRole: 'master_admin' | 'corporate_admin';
}

interface PlatformTenantContextValue {
  route: AppRouteView;
  navigateTo: (target: AppRouteView) => void;
  // Master Admin session
  masterSessionMode: 'none' | 'cloud' | 'local';
  masterAuthReady: boolean;
  masterUser: User | null;
  isMasterAuthenticated: boolean;
  signInMasterPassword: (identifier: string, password: string) => Promise<void>;
  signInMasterGoogle: () => Promise<void>;
  claimMasterAdminAccount: (password: string, displayName?: string) => Promise<void>;
  startMasterLocalMode: () => void;
  signOutMaster: () => Promise<void>;
  // Registry data
  companies: ClientCompany[];
  licenses: LicenseRecord[];
  platformUsers: UserProfile[];
  localAccounts: LocalProvisionedAccount[];
  loadingPlatform: boolean;
  // Master Admin actions
  createClientCompany: (payload: CreateClientCompanyPayload) => Promise<{
    company: ClientCompany;
    license: LicenseRecord;
    corporateAdminUsername?: string;
  }>;
  updateClientCompany: (payload: UpdateClientCompanyPayload) => Promise<void>;
  toggleCompanyStatus: (companyId: string) => Promise<void>;
  renewLicense: (licenseId: string, addDaysOrDate: number | string) => Promise<void>;
  updateLicensePolicy: (licenseId: string, planTier: LicensePlanTier, maxUsers: number) => Promise<void>;
  toggleLicenseStatus: (licenseId: string) => Promise<void>;
  regenerateLicenseKey: (licenseId: string) => Promise<string>;
  provisionCompanyUser: (payload: ProvisionCompanyUserPayload) => Promise<{ uid: string; username: string }>;
  // Corporate Client device activation & live tenant resolution
  activatedDeviceCompany: ActivatedDeviceCompany | null;
  activateLicenseKey: (rawKey: string) => Promise<ActivatedDeviceCompany>;
  clearActivatedCompany: () => void;
  activeTenantCompanyId: string; // 'default' or ClientCompany.id
  setActiveTenantCompanyId: (companyId: string) => void;
  activeCompany: ClientCompany | null;
  activeLicense: LicenseRecord | null;
  licenseAccess: LicenseAccessState;
  verifyLocalProvisionedLogin: (
    identifier: string,
    password: string,
    expectedCompanyId?: string
  ) => Promise<LocalProvisionedAccount | null>;
}

const PlatformTenantContext = createContext<PlatformTenantContextValue | null>(null);

export const PlatformTenantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [route, setRoute] = useState<AppRouteView>(() =>
    typeof window !== 'undefined'
      ? resolveAppRoute(window.location.pathname, window.location.hash)
      : 'client_erp'
  );

  const [masterAuthReady, setMasterAuthReady] = useState(false);
  const [masterUser, setMasterUser] = useState<User | null>(null);
  const [isCloudMaster, setIsCloudMaster] = useState(false);
  const [masterSessionMode, setMasterSessionMode] = useState<'none' | 'cloud' | 'local'>('none');
  const [loadingPlatform, setLoadingPlatform] = useState(false);

  const [demoRegistry, setDemoRegistry] = useState<DemoPlatformRegistry>(() => loadDemoRegistry());
  const [cloudCompanies, setCloudCompanies] = useState<ClientCompany[]>([]);
  const [cloudLicenses, setCloudLicenses] = useState<LicenseRecord[]>([]);
  const [cloudUsers, setCloudUsers] = useState<UserProfile[]>([]);

  const [activatedDeviceCompany, setActivatedDeviceCompany] = useState<ActivatedDeviceCompany | null>(
    () => loadActivatedCompany()
  );
  const [activeTenantCompanyId, setActiveTenantCompanyId] = useState<string>(
    () => loadActivatedCompany()?.companyId || 'default'
  );
  const [liveClientCompany, setLiveClientCompany] = useState<ClientCompany | null>(null);
  const [liveClientLicense, setLiveClientLicense] = useState<LicenseRecord | null>(null);

  // Persist demo registry
  useEffect(() => {
    try {
      window.localStorage.setItem(DEMO_PLATFORM_STORAGE_KEY, JSON.stringify(demoRegistry));
    } catch {
      // ignore storage quota
    }
  }, [demoRegistry]);

  // Listen for browser back/forward navigation
  useEffect(() => {
    const syncRoute = () => {
      setRoute(resolveAppRoute(window.location.pathname, window.location.hash));
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const navigateTo = useCallback((target: AppRouteView) => {
    const nextUrl = buildRouteUrl(target, window.location.pathname);
    try {
      window.history.pushState({}, '', nextUrl);
    } catch {
      // fallback if restricted iframe
    }
    setRoute(target);
  }, []);

  // Watch Firebase Auth for Master Admin privileges
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setMasterUser(user);
      if (!user) {
        setIsCloudMaster(false);
        setMasterSessionMode((prev) => (prev === 'local' ? 'local' : 'none'));
        setMasterAuthReady(true);
        return;
      }

      let master = isBootstrappedAdminEmail(user.email, user.emailVerified);
      if (!master) {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', user.uid));
          if (adminSnap.exists()) {
            master = true;
          }
        } catch {
          master = false;
        }
      }
      setIsCloudMaster(master);
      if (master) {
        setMasterSessionMode('cloud');
      } else {
        setMasterSessionMode((prev) => (prev === 'local' ? 'local' : 'none'));
      }
      setMasterAuthReady(true);
    });
    return unsub;
  }, []);

  // Subscribe to platform collections when Master Admin is signed into Cloud
  useEffect(() => {
    if (!masterAuthReady || !isCloudMaster || !masterUser) return;
    setLoadingPlatform(true);
    const unsubs: (() => void)[] = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'companies'), limit(200)),
        (snap) => {
          setCloudCompanies(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<ClientCompany, 'id'>) }))
              .sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''))
          );
          setLoadingPlatform(false);
        },
        () => setLoadingPlatform(false)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'licenses'), limit(200)),
        (snap) => {
          setCloudLicenses(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LicenseRecord, 'id'>) }))
          );
        },
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'users'), limit(300)),
        (snap) => {
          setCloudUsers(
            snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<UserProfile, 'uid'>) }))
          );
        },
        () => {}
      )
    );

    return () => unsubs.forEach((u) => u());
  }, [isCloudMaster, masterAuthReady, masterUser]);

  // Subscribe to the active client company & its license in Cloud mode when a tenant company is active
  useEffect(() => {
    if (!activeTenantCompanyId || activeTenantCompanyId === 'default') {
      setLiveClientCompany(null);
      setLiveClientLicense(null);
      return;
    }

    if (!masterUser) {
      // Offline / local tenant resolution from demo registry
      const localCmp = demoRegistry.companies.find((c) => c.id === activeTenantCompanyId) || null;
      const localLic = demoRegistry.licenses.find((l) => l.companyId === activeTenantCompanyId) || null;
      setLiveClientCompany(localCmp);
      setLiveClientLicense(localLic);
      return;
    }

    const unsubs: (() => void)[] = [];
    let licenseUnsub: (() => void) | null = null;

    unsubs.push(
      onSnapshot(
        doc(db, 'companies', activeTenantCompanyId),
        (snap) => {
          if (!snap.exists()) {
            // Fallback to local registry if previewing local tenant
            const localCmp = demoRegistry.companies.find((c) => c.id === activeTenantCompanyId) || null;
            const localLic = demoRegistry.licenses.find((l) => l.companyId === activeTenantCompanyId) || null;
            setLiveClientCompany(localCmp);
            setLiveClientLicense(localLic);
            return;
          }
          const cmp = { id: snap.id, ...(snap.data() as Omit<ClientCompany, 'id'>) };
          setLiveClientCompany(cmp);
          if (cmp.licenseId) {
            if (licenseUnsub) licenseUnsub();
            licenseUnsub = onSnapshot(
              doc(db, 'licenses', cmp.licenseId),
              (lSnap) => {
                if (lSnap.exists()) {
                  setLiveClientLicense({
                    id: lSnap.id,
                    ...(lSnap.data() as Omit<LicenseRecord, 'id'>),
                  });
                }
              },
              () => {}
            );
          }
        },
        () => {
          const localCmp = demoRegistry.companies.find((c) => c.id === activeTenantCompanyId) || null;
          const localLic = demoRegistry.licenses.find((l) => l.companyId === activeTenantCompanyId) || null;
          setLiveClientCompany(localCmp);
          setLiveClientLicense(localLic);
        }
      )
    );

    return () => {
      unsubs.forEach((u) => u());
      if (licenseUnsub) licenseUnsub();
    };
  }, [activeTenantCompanyId, demoRegistry.companies, demoRegistry.licenses, masterUser]);

  const isMasterAuthenticated = masterSessionMode === 'cloud' || masterSessionMode === 'local';

  const companies = masterSessionMode === 'cloud' ? cloudCompanies : demoRegistry.companies;
  const licenses = masterSessionMode === 'cloud' ? cloudLicenses : demoRegistry.licenses;
  const platformUsers: UserProfile[] = useMemo(() => {
    if (masterSessionMode === 'cloud') return cloudUsers;
    return demoRegistry.accounts.map((a) => ({
      uid: a.uid,
      username: a.username,
      displayName: a.displayName,
      email: a.email,
      phone: a.phone,
      role: a.role,
      approvalStatus: a.approvalStatus,
      companyId: a.companyId,
      companyName: a.companyName,
    }));
  }, [cloudUsers, demoRegistry.accounts, masterSessionMode]);

  const activeCompany = useMemo(() => {
    if (!activeTenantCompanyId || activeTenantCompanyId === 'default') return null;
    return (
      liveClientCompany ||
      cloudCompanies.find((c) => c.id === activeTenantCompanyId) ||
      demoRegistry.companies.find((c) => c.id === activeTenantCompanyId) ||
      null
    );
  }, [activeTenantCompanyId, cloudCompanies, demoRegistry.companies, liveClientCompany]);

  const activeLicense = useMemo(() => {
    if (!activeTenantCompanyId || activeTenantCompanyId === 'default') return null;
    return (
      liveClientLicense ||
      cloudLicenses.find((l) => l.companyId === activeTenantCompanyId) ||
      demoRegistry.licenses.find((l) => l.companyId === activeTenantCompanyId) ||
      null
    );
  }, [activeTenantCompanyId, cloudLicenses, demoRegistry.licenses, liveClientLicense]);

  const licenseAccess = useMemo<LicenseAccessState>(() => {
    return evaluateLicenseAccess(activeCompany, activeLicense, getTodayIso());
  }, [activeCompany, activeLicense]);

  // --- MASTER ADMIN AUTH HANDLERS ---

  const signInMasterPassword = useCallback(
    async (identifier: string, password: string) => {
      const normalized = normalizeLoginIdentifier(identifier);
      if (!normalized.ok) {
        throw new Error(normalized.error || 'Enter Master Admin username or email.');
      }
      if (!password || password.length < 6) {
        throw new Error('Password must be at least 6 characters.');
      }
      try {
        const cred = await signInWithEmailAndPassword(auth, normalized.email, password);
        let isMaster = isBootstrappedAdminEmail(cred.user.email, cred.user.emailVerified);
        if (!isMaster) {
          const adminSnap = await getDoc(doc(db, 'admins', cred.user.uid));
          isMaster = adminSnap.exists();
        }
        if (!isMaster) {
          await signOut(auth);
          throw new Error(
            'Access denied. This portal is restricted strictly to the Master Admin account. Corporate Admins must sign in at the main ERP portal.'
          );
        }
        setIsCloudMaster(true);
        setMasterSessionMode('cloud');
        navigateTo('master_console');
      } catch (err) {
        throw new Error(mapFirebaseAuthError(err));
      }
    },
    [navigateTo]
  );

  const claimMasterAdminAccount = useCallback(
    async (password: string, displayName = 'Master Admin') => {
      if (!password || password.length < 6) {
        throw new Error('Master Admin password must be at least 6 characters.');
      }
      try {
        const cred = await createUserWithEmailAndPassword(
          auth,
          BOOTSTRAPPED_USERNAME_ADMIN_EMAIL,
          password
        );
        await updateProfile(cred.user, { displayName });
        await setDoc(
          doc(db, 'admins', cred.user.uid),
          {
            uid: cred.user.uid,
            email: BOOTSTRAPPED_USERNAME_ADMIN_EMAIL,
            createdAt: serverTimestamp(),
          },
          { merge: true }
        );
        await setDoc(
          doc(db, 'users', cred.user.uid),
          {
            uid: cred.user.uid,
            username: 'admin',
            displayName,
            email: BOOTSTRAPPED_USERNAME_ADMIN_EMAIL,
            role: 'master_admin',
            approvalStatus: 'approved',
            approvedBy: 'Master Bootstrap',
            approvedAt: new Date().toISOString(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        setIsCloudMaster(true);
        setMasterSessionMode('cloud');
        navigateTo('master_console');
      } catch (err) {
        throw new Error(mapFirebaseAuthError(err));
      }
    },
    [navigateTo]
  );

  const signInMasterGoogle = useCallback(async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      let isMaster = isBootstrappedAdminEmail(cred.user.email, cred.user.emailVerified);
      if (!isMaster) {
        const adminSnap = await getDoc(doc(db, 'admins', cred.user.uid));
        isMaster = adminSnap.exists();
      }
      if (!isMaster) {
        await signOut(auth);
        throw new Error(
          'This Google account is not authorized as Master Admin. Please sign in with the platform owner account.'
        );
      }
      setIsCloudMaster(true);
      setMasterSessionMode('cloud');
      navigateTo('master_console');
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  }, [navigateTo]);

  const startMasterLocalMode = useCallback(() => {
    setMasterSessionMode('local');
    navigateTo('master_console');
  }, [navigateTo]);

  const signOutMaster = useCallback(async () => {
    if (masterSessionMode === 'cloud') {
      await signOut(auth);
    }
    setIsCloudMaster(false);
    setMasterSessionMode('none');
    navigateTo('master_login');
  }, [masterSessionMode, navigateTo]);

  // --- PROVISION CORPORATE ADMIN / STAFF USER ---

  const provisionCompanyUser = useCallback(
    async (payload: ProvisionCompanyUserPayload): Promise<{ uid: string; username: string }> => {
      const normalized = normalizeLoginIdentifier(payload.identifier);
      if (!normalized.ok) {
        throw new Error(normalized.error || 'Invalid username or email.');
      }
      if (!payload.displayName.trim() || payload.displayName.trim().length < 2) {
        throw new Error('Full name must be at least 2 characters.');
      }
      if (!payload.password || payload.password.length < 6) {
        throw new Error('Password must be at least 6 characters long.');
      }

      if (masterSessionMode === 'cloud' || auth.currentUser) {
        const provisionerAuth = getProvisionerAuth();
        try {
          const created = await createUserWithEmailAndPassword(
            provisionerAuth,
            normalized.email,
            payload.password
          );
          await updateProfile(created.user, { displayName: payload.displayName.trim() });
          const uid = created.user.uid;
          await signOut(provisionerAuth);

          const userDocPayload: Omit<UserProfile, 'createdAt' | 'updatedAt'> = {
            uid,
            username: normalized.username.slice(0, 48),
            displayName: payload.displayName.trim().slice(0, 120),
            email: normalized.email.slice(0, 200),
            phone: (payload.phone || '').trim().slice(0, 24),
            role: payload.role,
            approvalStatus: 'approved',
            companyId: payload.companyId,
            companyName: payload.companyName.slice(0, 140),
            createdByRole: payload.createdByRole,
            approvedBy:
              payload.createdByRole === 'master_admin'
                ? 'Master Admin'
                : auth.currentUser?.email || 'Corporate Admin',
            approvedAt: new Date().toISOString(),
          };

          await setDoc(
            doc(db, 'users', uid),
            stripUndefined({
              ...userDocPayload,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );

          return { uid, username: normalized.username };
        } catch (err) {
          try {
            await signOut(provisionerAuth);
          } catch {
            // ignore
          }
          throw new Error(mapFirebaseAuthError(err));
        }
      }

      // Local / Demo provisioning (salted SHA-256 hash — zero plaintext storage)
      const exists = demoRegistry.accounts.some(
        (a) =>
          a.username.toLowerCase() === normalized.username.toLowerCase() ||
          a.email.toLowerCase() === normalized.email.toLowerCase()
      );
      if (exists) {
        throw new Error(`Username "${normalized.username}" already exists.`);
      }
      const uid = generateDocId('usr');
      const passwordHash = await hashLocalPassword(payload.password, normalized.username);
      const localAcc: LocalProvisionedAccount = {
        uid,
        username: normalized.username,
        email: normalized.email,
        displayName: payload.displayName.trim(),
        phone: (payload.phone || '').trim(),
        role: payload.role,
        companyId: payload.companyId,
        companyName: payload.companyName,
        passwordHash,
        approvalStatus: 'approved',
        createdByRole: payload.createdByRole,
        createdAtIso: new Date().toISOString(),
      };
      setDemoRegistry((prev) => ({
        ...prev,
        accounts: [localAcc, ...prev.accounts],
      }));
      return { uid, username: normalized.username };
    },
    [demoRegistry.accounts, masterSessionMode]
  );

  // --- CREATE CLIENT COMPANY + LICENSE + OPTIONAL CORPORATE ADMIN ---

  const createClientCompany = useCallback(
    async (payload: CreateClientCompanyPayload) => {
      const check = validateClientCompanyInput({
        name: payload.name,
        address: payload.address,
        phone: payload.phone,
        panVatNo: payload.panVatNo,
        email: payload.email,
        licenseKey: payload.licenseKey,
        planTier: payload.planTier,
        maxUsers: payload.maxUsers,
        expiryDate: payload.expiryDate,
        logoDataUrl: payload.logoDataUrl,
      });
      if (!check.valid || !check.normalizedKey) {
        throw new Error(check.error || 'Please check client company details.');
      }

      const today = getTodayIso();
      const companyId = generateDocId('cmp');
      const licenseId = generateDocId('lic');
      const formattedKey = check.normalizedKey;
      const keyDocId = stripLicenseKeyForId(formattedKey);
      const codePrefix = payload.name
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 3)
        .padEnd(3, 'X');
      const companyCode = `${codePrefix}-${Math.floor(100 + Math.random() * 899)}`;

      const units =
        payload.businessUnits && payload.businessUnits.length > 0
          ? payload.businessUnits
          : DEFAULT_BUSINESS_UNITS;

      const company: ClientCompany = {
        id: companyId,
        companyCode,
        name: payload.name.trim(),
        tagline: (payload.tagline || '').trim(),
        logoDataUrl: payload.logoDataUrl || '',
        panVatNo: (payload.panVatNo || '').trim(),
        registrationNo: (payload.registrationNo || '').trim(),
        address: payload.address.trim(),
        phone: payload.phone.trim(),
        email: (payload.email || '').trim(),
        invoiceFooter: (
          payload.invoiceFooter ||
          'Thank you for your business. Computer generated invoice.'
        ).trim(),
        defaultVatRate: Number.isFinite(Number(payload.defaultVatRate))
          ? Number(payload.defaultVatRate)
          : 13,
        fiscalYearLabel: (payload.fiscalYearLabel || '2082/83 BS').trim(),
        businessUnits: units,
        status: 'active',
        licenseId,
        licenseKey: formattedKey,
        createdAtIso: today,
      };

      const license: LicenseRecord = {
        id: licenseId,
        licenseKey: formattedKey,
        normalizedKey: keyDocId,
        companyId,
        companyName: company.name,
        planTier: payload.planTier,
        maxUsers: Math.max(1, Math.round(payload.maxUsers)),
        issuedDate: today,
        expiryDate: payload.expiryDate,
        status: 'active',
        notes: (payload.notes || '').trim(),
      };

      const lookup: LicenseLookupRecord = {
        normalizedKey: keyDocId,
        licenseKey: formattedKey,
        licenseId,
        companyId,
        companyName: company.name,
        tagline: company.tagline || '',
        logoDataUrl: company.logoDataUrl || '',
        status: 'active',
        companyStatus: 'active',
        expiryDate: license.expiryDate,
        planTier: license.planTier,
        maxUsers: license.maxUsers,
      };

      if (masterSessionMode === 'cloud') {
        const batch = writeBatch(db);
        const { id: _cid, ...cmpBody } = company;
        const { id: _lid, ...licBody } = license;

        batch.set(
          doc(db, 'companies', companyId),
          stripUndefined({ ...cmpBody, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
        );
        batch.set(
          doc(db, 'licenses', licenseId),
          stripUndefined({ ...licBody, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
        );
        batch.set(
          doc(db, 'licenseLookups', keyDocId),
          stripUndefined({ ...lookup, updatedAt: serverTimestamp() })
        );

        // Initialize the new client company's isolated settings & Nepal Chart of Accounts
        const emptySeed = createEmptyWorkspaceDataset();
        batch.set(
          doc(db, 'companies', companyId, 'businessSettings', 'primary'),
          stripUndefined({
            companyId,
            firmName: company.name,
            tagline: company.tagline || '',
            logoDataUrl: company.logoDataUrl || '',
            panVatNo: company.panVatNo || '',
            registrationNo: company.registrationNo || '',
            companyEmail: company.email || '',
            godownAddress: company.address,
            adminWhatsapp: company.phone,
            invoiceFooter: company.invoiceFooter || '',
            defaultVatRate: company.defaultVatRate ?? 13,
            fiscalYearLabel: company.fiscalYearLabel || '2082/83 BS',
            businessUnits: units,
            updatedAt: serverTimestamp(),
          })
        );

        for (const gl of emptySeed.glAccounts) {
          const { id: glId, ...glData } = gl;
          batch.set(
            doc(db, 'companies', companyId, 'glAccounts', glId),
            stripUndefined({ ...glData, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
          );
        }
        for (const fy of emptySeed.fiscalYears) {
          const { id: fyId, ...fyData } = fy;
          batch.set(
            doc(db, 'companies', companyId, 'fiscalYears', fyId),
            stripUndefined({ ...fyData, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
          );
        }

        await batch.commit();
      } else {
        setDemoRegistry((prev) => ({
          ...prev,
          companies: [company, ...prev.companies],
          licenses: [license, ...prev.licenses],
        }));
      }

      let corporateAdminUsername: string | undefined;
      if (payload.corporateAdminUsername?.trim() && payload.corporateAdminPassword) {
        const res = await provisionCompanyUser({
          companyId,
          companyName: company.name,
          displayName: (payload.corporateAdminName || `${company.name} Admin`).trim(),
          identifier: payload.corporateAdminUsername.trim(),
          password: payload.corporateAdminPassword,
          phone: payload.corporateAdminPhone || company.phone,
          role: 'corporate_admin',
          createdByRole: 'master_admin',
        });
        corporateAdminUsername = res.username;
      }

      return { company, license, corporateAdminUsername };
    },
    [masterSessionMode, provisionCompanyUser]
  );

  // --- UPDATE CLIENT COMPANY DETAILS & LOGO ---

  const updateClientCompany = useCallback(
    async (payload: UpdateClientCompanyPayload) => {
      const target = companies.find((c) => c.id === payload.companyId);
      if (!target) throw new Error('Client company not found.');
      const targetLicense = licenses.find((l) => l.id === target.licenseId);

      const updated: ClientCompany = {
        ...target,
        name: payload.name.trim(),
        tagline: (payload.tagline || '').trim(),
        logoDataUrl: payload.logoDataUrl ?? target.logoDataUrl ?? '',
        panVatNo: (payload.panVatNo || '').trim(),
        registrationNo: (payload.registrationNo || '').trim(),
        address: payload.address.trim(),
        phone: payload.phone.trim(),
        email: (payload.email || '').trim(),
        invoiceFooter: (payload.invoiceFooter || '').trim(),
        defaultVatRate: Number.isFinite(Number(payload.defaultVatRate))
          ? Number(payload.defaultVatRate)
          : target.defaultVatRate ?? 13,
        fiscalYearLabel: (payload.fiscalYearLabel || target.fiscalYearLabel || '2082/83 BS').trim(),
        status: payload.status,
      };

      if (masterSessionMode === 'cloud') {
        const batch = writeBatch(db);
        const { id: _cid, ...cmpBody } = updated;
        batch.set(
          doc(db, 'companies', updated.id),
          stripUndefined({ ...cmpBody, updatedAt: serverTimestamp() }),
          { merge: true }
        );
        if (targetLicense) {
          batch.update(doc(db, 'licenses', targetLicense.id), {
            companyName: updated.name,
            updatedAt: serverTimestamp(),
          });
          batch.set(
            doc(db, 'licenseLookups', targetLicense.normalizedKey),
            stripUndefined({
              normalizedKey: targetLicense.normalizedKey,
              licenseKey: targetLicense.licenseKey,
              licenseId: targetLicense.id,
              companyId: updated.id,
              companyName: updated.name,
              tagline: updated.tagline || '',
              logoDataUrl: updated.logoDataUrl || '',
              status: targetLicense.status,
              companyStatus: updated.status,
              expiryDate: targetLicense.expiryDate,
              planTier: targetLicense.planTier,
              maxUsers: targetLicense.maxUsers,
              updatedAt: serverTimestamp(),
            }),
            { merge: true }
          );
        }
        batch.set(
          doc(db, 'companies', updated.id, 'businessSettings', 'primary'),
          stripUndefined({
            companyId: updated.id,
            firmName: updated.name,
            tagline: updated.tagline || '',
            logoDataUrl: updated.logoDataUrl || '',
            panVatNo: updated.panVatNo || '',
            registrationNo: updated.registrationNo || '',
            companyEmail: updated.email || '',
            godownAddress: updated.address,
            adminWhatsapp: updated.phone,
            invoiceFooter: updated.invoiceFooter || '',
            defaultVatRate: updated.defaultVatRate ?? 13,
            fiscalYearLabel: updated.fiscalYearLabel || '2082/83 BS',
            updatedAt: serverTimestamp(),
          }),
          { merge: true }
        );
        await batch.commit();
      } else {
        setDemoRegistry((prev) => ({
          ...prev,
          companies: prev.companies.map((c) => (c.id === updated.id ? updated : c)),
          licenses: prev.licenses.map((l) =>
            l.companyId === updated.id ? { ...l, companyName: updated.name } : l
          ),
        }));
      }

      if (activatedDeviceCompany && activatedDeviceCompany.companyId === updated.id) {
        const refreshed: ActivatedDeviceCompany = {
          ...activatedDeviceCompany,
          companyName: updated.name,
          tagline: updated.tagline,
          logoDataUrl: updated.logoDataUrl,
        };
        setActivatedDeviceCompany(refreshed);
        try {
          window.localStorage.setItem(ACTIVATED_COMPANY_STORAGE_KEY, JSON.stringify(refreshed));
        } catch {
          // ignore
        }
      }
    },
    [activatedDeviceCompany, companies, licenses, masterSessionMode]
  );

  const toggleCompanyStatus = useCallback(
    async (companyId: string) => {
      const target = companies.find((c) => c.id === companyId);
      if (!target) return;
      const nextStatus: CompanyStatus = target.status === 'active' ? 'suspended' : 'active';
      await updateClientCompany({
        companyId: target.id,
        name: target.name,
        tagline: target.tagline,
        logoDataUrl: target.logoDataUrl,
        panVatNo: target.panVatNo,
        registrationNo: target.registrationNo,
        address: target.address,
        phone: target.phone,
        email: target.email,
        invoiceFooter: target.invoiceFooter,
        defaultVatRate: target.defaultVatRate,
        fiscalYearLabel: target.fiscalYearLabel,
        status: nextStatus,
      });
    },
    [companies, updateClientCompany]
  );

  // --- LICENSE MANAGEMENT ACTIONS ---

  const syncLicenseUpdate = useCallback(
    async (nextLic: LicenseRecord, oldNormalizedKey?: string) => {
      const cmp = companies.find((c) => c.id === nextLic.companyId);
      const lookup: LicenseLookupRecord = {
        normalizedKey: nextLic.normalizedKey,
        licenseKey: nextLic.licenseKey,
        licenseId: nextLic.id,
        companyId: nextLic.companyId,
        companyName: nextLic.companyName,
        tagline: cmp?.tagline || '',
        logoDataUrl: cmp?.logoDataUrl || '',
        status: nextLic.status,
        companyStatus: cmp?.status || 'active',
        expiryDate: nextLic.expiryDate,
        planTier: nextLic.planTier,
        maxUsers: nextLic.maxUsers,
      };

      if (masterSessionMode === 'cloud') {
        const batch = writeBatch(db);
        const { id: _id, ...body } = nextLic;
        batch.set(
          doc(db, 'licenses', nextLic.id),
          stripUndefined({ ...body, updatedAt: serverTimestamp() }),
          { merge: true }
        );
        batch.set(
          doc(db, 'licenseLookups', nextLic.normalizedKey),
          stripUndefined({ ...lookup, updatedAt: serverTimestamp() }),
          { merge: true }
        );
        if (cmp && oldNormalizedKey && oldNormalizedKey !== nextLic.normalizedKey) {
          batch.update(doc(db, 'companies', cmp.id), {
            licenseKey: nextLic.licenseKey,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        if (oldNormalizedKey && oldNormalizedKey !== nextLic.normalizedKey) {
          try {
            await deleteDoc(doc(db, 'licenseLookups', oldNormalizedKey));
          } catch {
            // ignore if already removed
          }
        }
      } else {
        setDemoRegistry((prev) => ({
          ...prev,
          licenses: prev.licenses.map((l) => (l.id === nextLic.id ? nextLic : l)),
          companies: prev.companies.map((c) =>
            c.id === nextLic.companyId ? { ...c, licenseKey: nextLic.licenseKey } : c
          ),
        }));
      }
    },
    [companies, masterSessionMode]
  );

  const renewLicense = useCallback(
    async (licenseId: string, addDaysOrDate: number | string) => {
      const lic = licenses.find((l) => l.id === licenseId);
      if (!lic) throw new Error('License record not found.');
      const nextExpiry =
        typeof addDaysOrDate === 'number'
          ? extendExpiryDate(lic.expiryDate, getTodayIso(), addDaysOrDate)
          : addDaysOrDate;
      await syncLicenseUpdate({
        ...lic,
        expiryDate: nextExpiry,
        status: 'active',
      });
    },
    [licenses, syncLicenseUpdate]
  );

  const updateLicensePolicy = useCallback(
    async (licenseId: string, planTier: LicensePlanTier, maxUsers: number) => {
      const lic = licenses.find((l) => l.id === licenseId);
      if (!lic) throw new Error('License record not found.');
      await syncLicenseUpdate({
        ...lic,
        planTier,
        maxUsers: Math.max(1, Math.min(500, Math.round(maxUsers))),
      });
    },
    [licenses, syncLicenseUpdate]
  );

  const toggleLicenseStatus = useCallback(
    async (licenseId: string) => {
      const lic = licenses.find((l) => l.id === licenseId);
      if (!lic) throw new Error('License record not found.');
      const nextStatus: LicenseStatus = lic.status === 'active' ? 'suspended' : 'active';
      await syncLicenseUpdate({
        ...lic,
        status: nextStatus,
      });
    },
    [licenses, syncLicenseUpdate]
  );

  const regenerateLicenseKey = useCallback(
    async (licenseId: string): Promise<string> => {
      const lic = licenses.find((l) => l.id === licenseId);
      if (!lic) throw new Error('License record not found.');
      const nextKey = generateLicenseKey('VYPR');
      const nextNorm = stripLicenseKeyForId(nextKey);
      await syncLicenseUpdate(
        {
          ...lic,
          licenseKey: nextKey,
          normalizedKey: nextNorm,
        },
        lic.normalizedKey
      );
      return nextKey;
    },
    [licenses, syncLicenseUpdate]
  );

  // --- CORPORATE DEVICE LICENSE ACTIVATION ---

  const activateLicenseKey = useCallback(
    async (rawKey: string): Promise<ActivatedDeviceCompany> => {
      const formatted = normalizeLicenseKey(rawKey);
      const normId = stripLicenseKeyForId(formatted);
      if (!normId || normId.length < 12) {
        throw new Error('Enter a valid 16-character License Key (e.g. VYPR-HIM8-2082-K9M4).');
      }

      // 1. Check live Cloud Firestore licenseLookups/{normId}
      let matched: LicenseLookupRecord | null = null;
      try {
        const snap = await getDoc(doc(db, 'licenseLookups', normId));
        if (snap.exists()) {
          matched = snap.data() as LicenseLookupRecord;
        }
      } catch {
        // Fallback to local demo registry below when offline or testing locally
      }

      // 2. Fallback to local demo registry
      if (!matched) {
        const localLic = demoRegistry.licenses.find(
          (l) => l.normalizedKey === normId || stripLicenseKeyForId(l.licenseKey) === normId
        );
        if (localLic) {
          const localCmp = demoRegistry.companies.find((c) => c.id === localLic.companyId);
          if (localCmp) {
            matched = {
              normalizedKey: localLic.normalizedKey,
              licenseKey: localLic.licenseKey,
              licenseId: localLic.id,
              companyId: localCmp.id,
              companyName: localCmp.name,
              tagline: localCmp.tagline,
              logoDataUrl: localCmp.logoDataUrl,
              status: localLic.status,
              companyStatus: localCmp.status,
              expiryDate: localLic.expiryDate,
              planTier: localLic.planTier,
              maxUsers: localLic.maxUsers,
            };
          }
        }
      }

      if (!matched) {
        throw new Error(
          'License Key not found. Verify the key issued by your Master Admin and try again.'
        );
      }

      const activated: ActivatedDeviceCompany = {
        companyId: matched.companyId,
        companyName: matched.companyName,
        tagline: matched.tagline,
        logoDataUrl: matched.logoDataUrl,
        licenseKey: matched.licenseKey,
        normalizedKey: matched.normalizedKey,
        licenseId: matched.licenseId,
        planTier: matched.planTier,
        maxUsers: matched.maxUsers,
        expiryDate: matched.expiryDate,
        activatedAt: new Date().toISOString(),
      };

      setActivatedDeviceCompany(activated);
      setActiveTenantCompanyId(activated.companyId);
      try {
        window.localStorage.setItem(ACTIVATED_COMPANY_STORAGE_KEY, JSON.stringify(activated));
      } catch {
        // ignore storage quota
      }

      return activated;
    },
    [demoRegistry.companies, demoRegistry.licenses]
  );

  const clearActivatedCompany = useCallback(() => {
    setActivatedDeviceCompany(null);
    setActiveTenantCompanyId('default');
    try {
      window.localStorage.removeItem(ACTIVATED_COMPANY_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const verifyLocalProvisionedLogin = useCallback(
    async (
      identifier: string,
      password: string,
      expectedCompanyId?: string
    ): Promise<LocalProvisionedAccount | null> => {
      const norm = normalizeLoginIdentifier(identifier);
      if (!norm.ok) return null;
      const hash = await hashLocalPassword(password, norm.username);
      const found = demoRegistry.accounts.find(
        (a) =>
          (a.username.toLowerCase() === norm.username.toLowerCase() ||
            a.email.toLowerCase() === norm.email.toLowerCase()) &&
          a.passwordHash === hash &&
          a.approvalStatus === 'approved' &&
          (!expectedCompanyId || expectedCompanyId === 'default' || a.companyId === expectedCompanyId)
      );
      return found || null;
    },
    [demoRegistry.accounts]
  );

  const value = useMemo<PlatformTenantContextValue>(
    () => ({
      route,
      navigateTo,
      masterSessionMode,
      masterAuthReady,
      masterUser,
      isMasterAuthenticated,
      signInMasterPassword,
      signInMasterGoogle,
      claimMasterAdminAccount,
      startMasterLocalMode,
      signOutMaster,
      companies,
      licenses,
      platformUsers,
      localAccounts: demoRegistry.accounts,
      loadingPlatform,
      createClientCompany,
      updateClientCompany,
      toggleCompanyStatus,
      renewLicense,
      updateLicensePolicy,
      toggleLicenseStatus,
      regenerateLicenseKey,
      provisionCompanyUser,
      activatedDeviceCompany,
      activateLicenseKey,
      clearActivatedCompany,
      activeTenantCompanyId,
      setActiveTenantCompanyId,
      activeCompany,
      activeLicense,
      licenseAccess,
      verifyLocalProvisionedLogin,
    }),
    [
      route,
      navigateTo,
      masterSessionMode,
      masterAuthReady,
      masterUser,
      isMasterAuthenticated,
      signInMasterPassword,
      signInMasterGoogle,
      claimMasterAdminAccount,
      startMasterLocalMode,
      signOutMaster,
      companies,
      licenses,
      platformUsers,
      demoRegistry.accounts,
      loadingPlatform,
      createClientCompany,
      updateClientCompany,
      toggleCompanyStatus,
      renewLicense,
      updateLicensePolicy,
      toggleLicenseStatus,
      regenerateLicenseKey,
      provisionCompanyUser,
      activatedDeviceCompany,
      activateLicenseKey,
      clearActivatedCompany,
      activeTenantCompanyId,
      activeCompany,
      activeLicense,
      licenseAccess,
      verifyLocalProvisionedLogin,
    ]
  );

  return <PlatformTenantContext.Provider value={value}>{children}</PlatformTenantContext.Provider>;
};

export function usePlatformTenant(): PlatformTenantContextValue {
  const ctx = useContext(PlatformTenantContext);
  if (!ctx) throw new Error('usePlatformTenant must be used inside PlatformTenantProvider');
  return ctx;
}
