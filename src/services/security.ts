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
