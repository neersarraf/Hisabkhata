export const SYNTHETIC_AUTH_DOMAIN = 'vyaparkhata.local';
export const BOOTSTRAPPED_GOOGLE_ADMIN_EMAIL = 'neersarraf@gmail.com';
export const BOOTSTRAPPED_USERNAME_ADMIN_EMAIL = `admin@${SYNTHETIC_AUTH_DOMAIN}`;

export interface NormalizedIdentifier {
  ok: boolean;
  email: string;
  username: string;
  error?: string;
}

/**
 * Converts either a plain username (e.g. "admin", "ram_staff") or a standard email
 * into a Firebase-compatible email + clean display username.
 */
export function normalizeLoginIdentifier(rawInput: string): NormalizedIdentifier {
  const trimmed = (rawInput || '').trim().toLowerCase();
  if (!trimmed) {
    return { ok: false, email: '', username: '', error: 'Enter a username or email address.' };
  }

  if (trimmed.includes('@')) {
    const emailPattern = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
    if (!emailPattern.test(trimmed) || trimmed.length > 200) {
      return { ok: false, email: '', username: '', error: 'Enter a valid email address.' };
    }
    const localPart = trimmed.split('@')[0] || trimmed;
    return { ok: true, email: trimmed, username: localPart.slice(0, 48) };
  }

  if (trimmed.length < 3 || trimmed.length > 40) {
    return {
      ok: false,
      email: '',
      username: '',
      error: 'Username must be between 3 and 40 characters (letters, numbers, _, -, .).',
    };
  }
  if (!/^[a-z0-9._-]+$/.test(trimmed)) {
    return {
      ok: false,
      email: '',
      username: '',
      error: 'Username can only contain letters, numbers, dots, underscores, or hyphens.',
    };
  }

  return {
    ok: true,
    email: `${trimmed}@${SYNTHETIC_AUTH_DOMAIN}`,
    username: trimmed,
  };
}

export function extractDisplayUsername(email?: string | null): string {
  if (!email) return 'user';
  const clean = email.trim().toLowerCase();
  if (clean.endsWith(`@${SYNTHETIC_AUTH_DOMAIN}`)) {
    return clean.slice(0, -(`@${SYNTHETIC_AUTH_DOMAIN}`).length);
  }
  return clean;
}

export function isBootstrappedAdminEmail(
  email?: string | null,
  emailVerified?: boolean
): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  if (clean === BOOTSTRAPPED_USERNAME_ADMIN_EMAIL) {
    return true;
  }
  if (clean === BOOTSTRAPPED_GOOGLE_ADMIN_EMAIL && Boolean(emailVerified)) {
    return true;
  }
  return false;
}

export interface RegistrationValidationInput {
  displayName: string;
  identifier: string;
  password: string;
  confirmPassword: string;
  phone?: string;
}

export function validateRegistrationInput(input: RegistrationValidationInput): {
  valid: boolean;
  error?: string;
  email?: string;
  username?: string;
} {
  const name = (input.displayName || '').trim();
  if (name.length < 2 || name.length > 120) {
    return { valid: false, error: 'Full name must be between 2 and 120 characters.' };
  }

  const normalized = normalizeLoginIdentifier(input.identifier);
  if (!normalized.ok) {
    return { valid: false, error: normalized.error };
  }

  const password = input.password || '';
  if (password.length < 6) {
    return { valid: false, error: 'Password must be at least 6 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, error: 'Password is too long.' };
  }
  if (password !== input.confirmPassword) {
    return { valid: false, error: 'Passwords do not match.' };
  }

  const phone = (input.phone || '').trim();
  if (phone && (phone.length < 6 || phone.length > 24)) {
    return { valid: false, error: 'Phone number must be between 6 and 24 characters.' };
  }

  return {
    valid: true,
    email: normalized.email,
    username: normalized.username,
  };
}

/**
 * Translates Firebase Auth error codes into clear, actionable messages.
 */
export function mapFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not turned on yet in Firebase Console. Open Firebase Console → Authentication → Sign-in method → enable Email/Password, then try again.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid username/email or password. If this is your first time using the "admin" account, open the Create Account tab to set up your admin password first.';
    case 'auth/email-already-in-use':
      return 'This username or email is already registered. Please sign in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 6 characters with letters and numbers.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a minute and try again.';
    case 'auth/network-request-failed':
      return 'Network error while connecting to Firebase Auth. Check your internet connection.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    default:
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return 'Authentication failed. Please check your credentials and try again.';
  }
}

/**
 * Computes a salted SHA-256 hex digest using Web Crypto for offline Local Workspace accounts.
 * Never stores plaintext passwords.
 */
export async function hashLocalPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    // Deterministic fallback only if Web Crypto is unavailable in restricted contexts
    let h = 0x811c9dc5;
    for (let i = 0; i < data.length; i += 1) {
      h ^= data[i];
      h = Math.imul(h, 0x01000193);
    }
    return `fnv1a_${(h >>> 0).toString(16).padStart(8, '0')}`;
  }
  const digest = await subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
