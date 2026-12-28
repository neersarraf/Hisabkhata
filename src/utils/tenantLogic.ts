import type {
  ClientCompany,
  CompanyStatus,
  LicenseAccessState,
  LicensePlanTier,
  LicenseRecord,
  LicenseStatus,
  UserRole,
} from '../types';
import { addDaysIso } from './karobarLogic';

export type AppRouteView = 'master_login' | 'master_console' | 'client_erp';

const LICENSE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Resolves pathname/hash into Master Admin Login, Master Admin Console, or Client ERP.
 * Works cleanly across local dev (/admin/login), AI Studio preview, and GitHub Pages (/Hisabkhata/admin/login).
 */
export function resolveAppRoute(pathname: string, hash = ''): AppRouteView {
  const cleanPath = (pathname || '/').replace(/\/+$/, '').toLowerCase();
  const cleanHash = (hash || '').replace(/^#/, '').replace(/\/+$/, '').toLowerCase();

  if (cleanPath.endsWith('/admin/login') || cleanHash.endsWith('/admin/login')) {
    return 'master_login';
  }
  if (
    cleanPath === '/admin' ||
    cleanPath.endsWith('/admin') ||
    cleanPath.includes('/admin/') ||
    cleanHash === '/admin' ||
    cleanHash.endsWith('/admin') ||
    cleanHash.includes('/admin/')
  ) {
    return 'master_console';
  }
  return 'client_erp';
}

/**
 * Computes the base prefix (e.g. '' on localhost or '/Hisabkhata' on GitHub Pages)
 * so pushing /admin/login or / preserves repository base paths.
 */
export function getAppBasePrefix(pathname: string): string {
  const raw = pathname || '/';
  const adminIdx = raw.toLowerCase().indexOf('/admin');
  if (adminIdx >= 0) {
    const prefix = raw.slice(0, adminIdx).replace(/\/+$/, '');
    return prefix;
  }
  // Respect Vite BASE_URL when available
  const viteBase =
    typeof import.meta !== 'undefined' &&
    typeof (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL === 'string'
      ? (import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL.replace(/\/+$/, '')
      : '';
  if (viteBase && viteBase !== '/') {
    return viteBase;
  }
  return '';
}

export function buildRouteUrl(route: AppRouteView, currentPathname: string): string {
  const base = getAppBasePrefix(currentPathname);
  if (route === 'master_login') return `${base}/admin/login`;
  if (route === 'master_console') return `${base}/admin`;
  return base ? `${base}/` : '/';
}

/**
 * Normalizes a license key into uppercase alphanumeric segments: VYPR-XXXX-XXXX-XXXX.
 */
export function normalizeLicenseKey(raw: string): string {
  const cleaned = (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';
  if (cleaned.length <= 4) return cleaned;
  const parts: string[] = [];
  for (let i = 0; i < cleaned.length && parts.length < 4; i += 4) {
    parts.push(cleaned.slice(i, i + 4));
  }
  return parts.join('-');
}

export function stripLicenseKeyForId(raw: string): string {
  return (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 32);
}

export function isValidLicenseKeyFormat(raw: string): boolean {
  const normalized = normalizeLicenseKey(raw);
  return /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalized);
}

/**
 * Generates a readable 16-character license key formatted as VYPR-XXXX-XXXX-XXXX
 * with a deterministic checksum character on the final position.
 */
export function generateLicenseKey(prefix = 'VYPR'): string {
  const cleanPrefix = (prefix.toUpperCase().replace(/[^A-Z0-9]/g, '') + 'VYPR').slice(0, 4);
  const randomChars: string[] = [];
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;

  for (let i = 0; i < 11; i++) {
    let idx = Math.floor(Math.random() * LICENSE_ALPHABET.length);
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      cryptoObj.getRandomValues(buf);
      idx = buf[0] % LICENSE_ALPHABET.length;
    }
    randomChars.push(LICENSE_ALPHABET[idx]);
  }

  const body = `${cleanPrefix}${randomChars.join('')}`;
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    sum = (sum + body.charCodeAt(i) * (i + 7)) % LICENSE_ALPHABET.length;
  }
  const full = `${body}${LICENSE_ALPHABET[sum]}`;
  return `${full.slice(0, 4)}-${full.slice(4, 8)}-${full.slice(8, 12)}-${full.slice(12, 16)}`;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T00:00:00Z`).getTime();
  const b = new Date(`${toIso}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.floor((b - a) / 86_400_000);
}

/**
 * Evaluates live license & company status to enforce Active, Expiring Soon, or Read-Only mode.
 * Per user requirement: expired or suspended licenses enter Read-Only mode (reports viewable, writes blocked).
 */
export function evaluateLicenseAccess(
  company: Pick<ClientCompany, 'status' | 'name'> | null | undefined,
  license: Pick<LicenseRecord, 'status' | 'expiryDate' | 'planTier' | 'maxUsers'> | null | undefined,
  todayIso: string
): LicenseAccessState {
  if (!company && !license) {
    // Legacy single-tenant default workspace without license restriction
    return {
      mode: 'active',
      canWrite: true,
      reason: 'Default workspace active',
      statusLabel: 'Active',
      daysRemaining: 365,
    };
  }

  if (company && company.status === 'suspended') {
    const msg = `${company.name} is currently suspended by Master Admin. Workspace is in Read-Only Mode.`;
    return {
      mode: 'read_only',
      canWrite: false,
      reason: msg,
      statusLabel: 'Suspended (Read-Only)',
      bannerMessage: msg,
      daysRemaining: 0,
    };
  }

  if (!license) {
    const msg = 'No active license record found for this company. Workspace is in Read-Only Mode.';
    return {
      mode: 'read_only',
      canWrite: false,
      reason: msg,
      statusLabel: 'Unlicensed (Read-Only)',
      bannerMessage: msg,
      daysRemaining: 0,
    };
  }

  if (license.status === 'suspended') {
    const msg = 'License has been suspended by Master Admin. Reports remain viewable; new entries are paused.';
    return {
      mode: 'read_only',
      canWrite: false,
      reason: msg,
      statusLabel: 'Suspended (Read-Only)',
      bannerMessage: msg,
      daysRemaining: 0,
    };
  }

  const daysRemaining = diffDaysIso(todayIso, license.expiryDate);
  if (license.status === 'expired' || daysRemaining < 0) {
    const msg = `License expired on ${license.expiryDate}. Workspace is in Read-Only Mode — contact Master Admin to renew.`;
    return {
      mode: 'read_only',
      canWrite: false,
      reason: msg,
      statusLabel: 'Expired (Read-Only)',
      bannerMessage: msg,
      daysRemaining,
    };
  }

  if (daysRemaining <= 15) {
    const msg =
      daysRemaining === 0
        ? 'License expires today. Renew soon to avoid Read-Only Mode.'
        : `License expires in ${daysRemaining} day${daysRemaining === 1 ? '' : 's'} (${license.expiryDate}).`;
    return {
      mode: 'expiring_soon',
      canWrite: true,
      reason: msg,
      statusLabel: daysRemaining === 0 ? 'Expires Today' : `Expires in ${daysRemaining}d`,
      bannerMessage: msg,
      daysRemaining,
    };
  }

  return {
    mode: 'active',
    canWrite: true,
    reason: `Active ${license.planTier.toUpperCase()} license valid until ${license.expiryDate}.`,
    statusLabel: 'Active',
    daysRemaining,
  };
}

export interface UserSeatCheckResult {
  allowed: boolean;
  used: number;
  max: number;
  remaining: number;
  reason?: string;
}

/**
 * Enforces per-company license max-user seat limit when Corporate Admin creates or approves staff.
 */
export function checkCompanyUserSeatLimit(
  approvedUsersInCompany: number,
  maxUsers: number
): UserSeatCheckResult {
  const safeMax = Math.max(1, Math.round(Number(maxUsers) || 1));
  const safeUsed = Math.max(0, Math.round(Number(approvedUsersInCompany) || 0));
  const remaining = Math.max(0, safeMax - safeUsed);

  if (safeUsed >= safeMax) {
    return {
      allowed: false,
      used: safeUsed,
      max: safeMax,
      remaining: 0,
      reason: `User seat limit reached (${safeUsed}/${safeMax}). Contact Master Admin to upgrade your license seat limit.`,
    };
  }

  return {
    allowed: true,
    used: safeUsed,
    max: safeMax,
    remaining,
  };
}

export function isMasterAdminRole(role?: UserRole | null): boolean {
  return role === 'master_admin';
}

export function isCompanyAdminRole(role?: UserRole | null): boolean {
  return role === 'master_admin' || role === 'corporate_admin' || role === 'admin';
}

export interface ClientCompanyFormInput {
  name: string;
  address: string;
  phone: string;
  panVatNo?: string;
  email?: string;
  licenseKey: string;
  planTier: LicensePlanTier;
  maxUsers: number;
  expiryDate: string;
  logoDataUrl?: string;
}

export function validateClientCompanyInput(input: ClientCompanyFormInput): {
  valid: boolean;
  error?: string;
  normalizedKey?: string;
} {
  const name = (input.name || '').trim();
  if (name.length < 2 || name.length > 140) {
    return { valid: false, error: 'Company name must be between 2 and 140 characters.' };
  }
  const address = (input.address || '').trim();
  if (address.length < 3 || address.length > 220) {
    return { valid: false, error: 'Company address must be between 3 and 220 characters.' };
  }
  const phone = (input.phone || '').trim();
  if (phone.length < 6 || phone.length > 28) {
    return { valid: false, error: 'Company phone must be between 6 and 28 characters.' };
  }
  const normalizedKey = normalizeLicenseKey(input.licenseKey);
  if (!isValidLicenseKeyFormat(normalizedKey)) {
    return {
      valid: false,
      error: 'License key must follow the format XXXX-XXXX-XXXX-XXXX (16 letters/numbers).',
    };
  }
  const maxUsers = Number(input.maxUsers);
  if (!Number.isFinite(maxUsers) || maxUsers < 1 || maxUsers > 500) {
    return { valid: false, error: 'Max users must be between 1 and 500.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.expiryDate || '')) {
    return { valid: false, error: 'Select a valid license expiry date (YYYY-MM-DD).' };
  }
  if (input.logoDataUrl && input.logoDataUrl.length > 140_000) {
    return {
      valid: false,
      error: 'Company logo is too large after compression. Please choose a smaller image.',
    };
  }
  return { valid: true, normalizedKey };
}

export function extendExpiryDate(currentExpiryIso: string, todayIso: string, addDays: number): string {
  const base = currentExpiryIso > todayIso ? currentExpiryIso : todayIso;
  return addDaysIso(base, addDays);
}

/**
 * Generates clean 2-letter monogram initials when a client company has no uploaded logo.
 */
export function getCompanyInitials(name?: string): string {
  const words = (name || 'VK').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'VK';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

/**
 * Compresses any uploaded raster image (PNG/JPEG/WebP) via HTMLCanvasElement into a safe
 * data URL (<= 220x220px) so it loads instantly on login screens, invoices, and A4 PDF prints
 * without CORS errors or oversized Firestore writes.
 */
export async function compressLogoFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please upload a PNG, JPG, or WebP logo image.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Logo image must be under 5 MB before compression.');
  }

  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected logo file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const maxSide = 220;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable for logo processing.'));
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let dataUrl = canvas.toDataURL('image/webp', 0.85);
        if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 90_000) {
          dataUrl = canvas.toDataURL('image/png');
        }
        if (dataUrl.length > 120_000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export interface LocalProvisionedAccount {
  uid: string;
  username: string;
  email: string;
  displayName: string;
  phone?: string;
  role: UserRole;
  companyId: string;
  companyName: string;
  passwordHash: string;
  approvalStatus: 'approved' | 'pending' | 'rejected';
  createdByRole?: 'master_admin' | 'corporate_admin';
  createdAtIso: string;
}

export interface DemoPlatformRegistry {
  companies: ClientCompany[];
  licenses: LicenseRecord[];
  accounts: LocalProvisionedAccount[];
}

export function createInitialDemoPlatformRegistry(todayIso: string): DemoPlatformRegistry {
  const expiryOneYear = addDaysIso(todayIso, 365);
  const expirySoon = addDaysIso(todayIso, 10);

  const companies: ClientCompany[] = [
    {
      id: 'cmp_himalaya_traders',
      companyCode: 'HIM-001',
      name: 'Himalaya Wholesale & Stationery Pvt. Ltd.',
      tagline: 'Nepal Multi-Business Trading & Distribution',
      panVatNo: '609845123',
      registrationNo: 'REG-2082-KTM-419',
      address: 'Kalimati Trade Chowk, Kathmandu, Nepal',
      phone: '+977-9801122334',
      email: 'accounts@himalayatraders.com.np',
      invoiceFooter: 'Thank you for your business. Goods once sold can be exchanged within 7 days.',
      defaultVatRate: 13,
      fiscalYearLabel: '2082/83 BS',
      status: 'active' as CompanyStatus,
      licenseId: 'lic_himalaya_001',
      licenseKey: 'VYPR-HIM8-2082-K9M4',
      createdAtIso: todayIso,
    },
    {
      id: 'cmp_everest_mart',
      companyCode: 'EVR-002',
      name: 'Everest Agro & Stationery Emporium',
      tagline: 'Pokhara Wholesale & Retail Counter',
      panVatNo: '604421980',
      registrationNo: 'REG-2081-PKR-112',
      address: 'Chipledhunga Main Road, Pokhara, Nepal',
      phone: '+977-9856022441',
      email: 'billing@everestmart.com.np',
      invoiceFooter: 'Computer generated invoice. Subject to Pokhara jurisdiction.',
      defaultVatRate: 13,
      fiscalYearLabel: '2082/83 BS',
      status: 'active' as CompanyStatus,
      licenseId: 'lic_everest_002',
      licenseKey: 'VYPR-EVR4-2082-P7N2',
      createdAtIso: todayIso,
    },
  ];

  const licenses: LicenseRecord[] = [
    {
      id: 'lic_himalaya_001',
      licenseKey: 'VYPR-HIM8-2082-K9M4',
      normalizedKey: 'VYPRHIM82082K9M4',
      companyId: 'cmp_himalaya_traders',
      companyName: 'Himalaya Wholesale & Stationery Pvt. Ltd.',
      planTier: 'enterprise',
      maxUsers: 10,
      issuedDate: todayIso,
      expiryDate: expiryOneYear,
      status: 'active' as LicenseStatus,
      activatedAt: `${todayIso}T09:00:00.000Z`,
      notes: 'Annual Enterprise Plan (Multi-Godown + 13% VAT)',
    },
    {
      id: 'lic_everest_002',
      licenseKey: 'VYPR-EVR4-2082-P7N2',
      normalizedKey: 'VYPREVR42082P7N2',
      companyId: 'cmp_everest_mart',
      companyName: 'Everest Agro & Stationery Emporium',
      planTier: 'business',
      maxUsers: 3,
      issuedDate: todayIso,
      expiryDate: expirySoon,
      status: 'active' as LicenseStatus,
      notes: 'Renewal reminder due in 10 days',
    },
  ];

  return {
    companies,
    licenses,
    accounts: [],
  };
}
