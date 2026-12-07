/**
 * Security utilities for XSS prevention, safe URL validation,
 * CSV formula injection neutralization, and password strength checks.
 */

const SAFE_IMAGE_DATA_URL_REGEX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=\s]+$/i;

/**
 * Validates and sanitizes image URLs to block javascript:, vbscript:, data:text/html,
 * and SVG data URLs (which can execute embedded scripts).
 */
export function sanitizeImageUrl(rawUrl?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  if (SAFE_IMAGE_DATA_URL_REGEX.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    // Reject invalid URLs
  }

  return '';
}

/**
 * Validates GPS coordinate bounds to prevent malformed links or map crashes.
 */
export function isValidCoordinate(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Builds a safe Google Maps coordinate URL using validated finite coordinates.
 */
export function buildSafeMapsUrl(lat: number, lng: number): string {
  const safeLat = Number.isFinite(lat) && lat >= -90 && lat <= 90 ? Number(lat.toFixed(6)) : -8.5724;
  const safeLng = Number.isFinite(lng) && lng >= -180 && lng <= 180 ? Number(lng.toFixed(6)) : 121.2891;
  return `https://www.google.com/maps?q=${encodeURIComponent(`${safeLat},${safeLng}`)}`;
}

/**
 * Prevents CSV / Spreadsheet Formula Injection (=, +, -, @, tab, CR)
 * when exported CSV files are opened in Excel or Google Sheets.
 */
export function sanitizeCsvCell(value: unknown): string | number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'boolean') {
    return value ? 'Ya' : 'Tidak';
  }
  if (value === null || value === undefined) {
    return '';
  }

  const str = String(value).replace(/\0/g, '');
  if (!str) return '';

  // Allow negative finite numbers (such as latitude -8.5724) without prefixing
  if (/^-\d+(\.\d+)?$/.test(str.trim())) {
    return str.trim();
  }

  // Neutralize dangerous formula prefixes
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }

  return str;
}

/**
 * Strips ASCII control characters from plain text inputs while keeping printable chars & newlines.
 */
export function sanitizePlainText(input: string, maxLength = 500): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, maxLength);
}

export interface PasswordStrengthResult {
  valid: boolean;
  score: number; // 0 to 4
  label: string;
  checks: {
    minLength: boolean;
    hasLetter: boolean;
    hasNumberOrSymbol: boolean;
  };
}

/**
 * Evaluates password strength for administrator setup.
 */
export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const minLength = password.length >= 8;
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumberOrSymbol = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password);
  const hasMixedCase = /[a-z]/.test(password) && /[A-Z]/.test(password);
  const hasLongLength = password.length >= 12;

  let score = 0;
  if (minLength) score += 1;
  if (hasLetter && hasNumberOrSymbol) score += 1;
  if (hasMixedCase) score += 1;
  if (hasLongLength) score += 1;

  const valid = minLength && hasLetter && hasNumberOrSymbol;
  const label =
    score <= 1 ? 'Lemah' : score === 2 ? 'Cukup' : score === 3 ? 'Kuat' : 'Sangat Kuat';

  return {
    valid,
    score,
    label,
    checks: {
      minLength,
      hasLetter,
      hasNumberOrSymbol,
    },
  };
}

// ============================================================================
// WebCrypto PBKDF2-SHA256 Vault (Strictly for static-only hosting fallback
// when no backend /api server is available; never stores plaintext passwords)
// ============================================================================

const STATIC_VAULT_KEY = 'sim_sanitasi_vault_v1';
const STATIC_LOCKOUT_KEY = 'sim_sanitasi_vault_lock_v1';

interface StaticVaultRecord {
  usernameHash: string;
  salt: string;
  passwordHash: string;
  iterations: number;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i += 1) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

async function derivePbkdf2Hex(password: string, saltHex: string, iterations: number): Promise<string> {
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const derived = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return bytesToHex(new Uint8Array(derived));
}

export function hasStaticVaultCredential(): boolean {
  try {
    const raw = localStorage.getItem(STATIC_VAULT_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<StaticVaultRecord>;
    return Boolean(parsed.usernameHash && parsed.salt && parsed.passwordHash);
  } catch {
    return false;
  }
}

export async function setupStaticVaultCredential(
  username: string,
  password: string
): Promise<{ token: string; username: string; expiresAt: number }> {
  const saltBytes = new Uint8Array(16);
  window.crypto.getRandomValues(saltBytes);
  const salt = bytesToHex(saltBytes);
  const iterations = 150000;
  const usernameHash = await sha256Hex(username.trim());
  const passwordHash = await derivePbkdf2Hex(password, salt, iterations);

  const record: StaticVaultRecord = { usernameHash, salt, passwordHash, iterations };
  localStorage.setItem(STATIC_VAULT_KEY, JSON.stringify(record));
  localStorage.removeItem(STATIC_LOCKOUT_KEY);

  const tokenBytes = new Uint8Array(32);
  window.crypto.getRandomValues(tokenBytes);
  return {
    token: `static.${bytesToHex(tokenBytes)}`,
    username: username.trim(),
    expiresAt: Date.now() + 2 * 60 * 60 * 1000,
  };
}

export async function verifyStaticVaultCredential(
  username: string,
  password: string
): Promise<{
  ok: boolean;
  token?: string;
  username?: string;
  expiresAt?: number;
  error?: string;
  retryAfterSeconds?: number;
}> {
  const now = Date.now();
  try {
    const lockRaw = localStorage.getItem(STATIC_LOCKOUT_KEY);
    if (lockRaw) {
      const lock = JSON.parse(lockRaw) as { count: number; lockedUntil: number };
      if (lock.lockedUntil > now) {
        const retryAfterSeconds = Math.ceil((lock.lockedUntil - now) / 1000);
        return {
          ok: false,
          retryAfterSeconds,
          error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${Math.ceil(retryAfterSeconds / 60)} menit.`,
        };
      }
    }
  } catch {
    // ignore corrupted lockout state
  }

  const raw = localStorage.getItem(STATIC_VAULT_KEY);
  if (!raw) {
    return { ok: false, error: 'Akun belum diaktifkan.' };
  }

  const record = JSON.parse(raw) as StaticVaultRecord;
  const userHash = await sha256Hex(username.trim());
  const passHash = await derivePbkdf2Hex(password, record.salt, record.iterations || 150000);

  let diff = userHash.length ^ record.usernameHash.length;
  for (let i = 0; i < Math.min(userHash.length, record.usernameHash.length); i += 1) {
    diff |= userHash.charCodeAt(i) ^ record.usernameHash.charCodeAt(i);
  }
  diff |= passHash.length ^ record.passwordHash.length;
  for (let i = 0; i < Math.min(passHash.length, record.passwordHash.length); i += 1) {
    diff |= passHash.charCodeAt(i) ^ record.passwordHash.charCodeAt(i);
  }

  if (diff !== 0) {
    let count = 1;
    try {
      const prev = JSON.parse(localStorage.getItem(STATIC_LOCKOUT_KEY) || '{}') as { count?: number; lockedUntil?: number };
      count = (prev.lockedUntil && prev.lockedUntil > now ? prev.count || 0 : prev.count || 0) + 1;
    } catch {
      count = 1;
    }
    const lockedUntil = count >= 5 ? now + 15 * 60 * 1000 : 0;
    localStorage.setItem(STATIC_LOCKOUT_KEY, JSON.stringify({ count, lockedUntil }));
    if (lockedUntil > now) {
      return {
        ok: false,
        retryAfterSeconds: 900,
        error: 'Akses dikunci 15 menit karena 5 kali percobaan gagal.',
      };
    }
    return {
      ok: false,
      error: `Username atau kata sandi salah. Sisa percobaan: ${Math.max(0, 5 - count)}.`,
    };
  }

  localStorage.removeItem(STATIC_LOCKOUT_KEY);
  const tokenBytes = new Uint8Array(32);
  window.crypto.getRandomValues(tokenBytes);
  return {
    ok: true,
    token: `static.${bytesToHex(tokenBytes)}`,
    username: username.trim(),
    expiresAt: Date.now() + 2 * 60 * 60 * 1000,
  };
}

export async function changeStaticVaultPassword(
  currentPassword: string,
  newPassword: string
): Promise<{
  ok: boolean;
  token?: string;
  username?: string;
  expiresAt?: number;
  error?: string;
  retryAfterSeconds?: number;
}> {
  const now = Date.now();
  try {
    const lockRaw = localStorage.getItem(STATIC_LOCKOUT_KEY);
    if (lockRaw) {
      const lock = JSON.parse(lockRaw) as { count: number; lockedUntil: number };
      if (lock.lockedUntil > now) {
        const retryAfterSeconds = Math.ceil((lock.lockedUntil - now) / 1000);
        return {
          ok: false,
          retryAfterSeconds,
          error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${Math.ceil(retryAfterSeconds / 60)} menit.`,
        };
      }
    }
  } catch {
    // ignore
  }

  const raw = localStorage.getItem(STATIC_VAULT_KEY);
  if (!raw) {
    return { ok: false, error: 'Akun lokal belum ditemukan.' };
  }

  const record = JSON.parse(raw) as StaticVaultRecord;
  const currentHash = await derivePbkdf2Hex(currentPassword, record.salt, record.iterations || 150000);

  let diff = currentHash.length ^ record.passwordHash.length;
  for (let i = 0; i < Math.min(currentHash.length, record.passwordHash.length); i += 1) {
    diff |= currentHash.charCodeAt(i) ^ record.passwordHash.charCodeAt(i);
  }

  if (diff !== 0) {
    let count = 1;
    try {
      const prev = JSON.parse(localStorage.getItem(STATIC_LOCKOUT_KEY) || '{}') as { count?: number };
      count = (prev.count || 0) + 1;
    } catch {
      count = 1;
    }
    const lockedUntil = count >= 5 ? now + 15 * 60 * 1000 : 0;
    localStorage.setItem(STATIC_LOCKOUT_KEY, JSON.stringify({ count, lockedUntil }));
    if (lockedUntil > now) {
      return {
        ok: false,
        retryAfterSeconds: 900,
        error: 'Akses dikunci 15 menit karena 5 kali percobaan gagal.',
      };
    }
    return {
      ok: false,
      error: `Kata sandi saat ini salah. Sisa percobaan: ${Math.max(0, 5 - count)}.`,
    };
  }

  if (currentPassword === newPassword) {
    return { ok: false, error: 'Kata sandi baru tidak boleh sama dengan kata sandi saat ini.' };
  }

  const strength = evaluatePasswordStrength(newPassword);
  if (!strength.valid) {
    return {
      ok: false,
      error: 'Kata sandi baru minimal 8 karakter dan wajib mengandung huruf serta angka atau simbol.',
    };
  }

  const saltBytes = new Uint8Array(16);
  window.crypto.getRandomValues(saltBytes);
  const newSalt = bytesToHex(saltBytes);
  const iterations = 150000;
  const newPasswordHash = await derivePbkdf2Hex(newPassword, newSalt, iterations);

  localStorage.setItem(
    STATIC_VAULT_KEY,
    JSON.stringify({
      usernameHash: record.usernameHash,
      salt: newSalt,
      passwordHash: newPasswordHash,
      iterations,
    })
  );
  localStorage.removeItem(STATIC_LOCKOUT_KEY);

  const tokenBytes = new Uint8Array(32);
  window.crypto.getRandomValues(tokenBytes);
  return {
    ok: true,
    token: `static.${bytesToHex(tokenBytes)}`,
    expiresAt: Date.now() + 2 * 60 * 60 * 1000,
  };
}


