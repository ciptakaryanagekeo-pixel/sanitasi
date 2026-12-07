import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Ephemeral strong signing secret when SESSION_SECRET is not explicitly provided
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 32
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const GENERAL_RATE_WINDOW_MS = 15 * 60 * 1000;
const GENERAL_RATE_MAX = 200;

const DATA_DIR = path.resolve(process.cwd(), '.data');
const AUTH_FILE = path.join(DATA_DIR, 'auth.json');
const PROFILE_FILE = path.join(DATA_DIR, 'profile.json');

interface StoredCredential {
  username: string;
  salt: string;
  hash: string;
  createdAt: string;
}

type AllowedAvatarColor = 'blue' | 'indigo' | 'emerald' | 'teal' | 'amber' | 'rose' | 'slate';

interface StoredProfile {
  displayName: string;
  jabatan: string;
  nip: string;
  unitKerja: string;
  email: string;
  telepon: string;
  wilayahDefault: string;
  autoApplyWilayahDefault: boolean;
  showSyncNotifications: boolean;
  avatarColor: AllowedAvatarColor;
  avatarUrl: string;
  updatedAt: string;
}

interface TokenPayload {
  sub: string;
  jti: string;
  iat: number;
  exp: number;
}

interface AttemptRecord {
  count: number;
  firstAttemptAt: number;
  lockedUntil: number;
}

interface GeneralRateRecord {
  count: number;
  windowStart: number;
}

const loginAttempts = new Map<string, AttemptRecord>();
const generalApiRates = new Map<string, GeneralRateRecord>();
const revokedTokens = new Map<string, number>(); // jti -> exp timestamp

// Periodic cleanup for in-memory security stores
setInterval(() => {
  const now = Date.now();
  for (const [key, rec] of loginAttempts.entries()) {
    if (now > rec.lockedUntil && now - rec.firstAttemptAt > LOCKOUT_WINDOW_MS) {
      loginAttempts.delete(key);
    }
  }
  for (const [key, rec] of generalApiRates.entries()) {
    if (now - rec.windowStart > GENERAL_RATE_WINDOW_MS) {
      generalApiRates.delete(key);
    }
  }
  for (const [jti, exp] of revokedTokens.entries()) {
    if (now > exp) {
      revokedTokens.delete(jti);
    }
  }
}, 5 * 60 * 1000).unref();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function hashPasswordScrypt(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPasswordScrypt(password: string, salt: string, storedHashHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function readStoredCredential(): StoredCredential | null {
  try {
    if (!fs.existsSync(AUTH_FILE)) return null;
    const raw = fs.readFileSync(AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredCredential>;
    if (
      typeof parsed.username === 'string' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string' &&
      parsed.username.length > 0 &&
      parsed.salt.length > 0 &&
      parsed.hash.length > 0
    ) {
      return {
        username: parsed.username,
        salt: parsed.salt,
        hash: parsed.hash,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredCredential(cred: StoredCredential): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  fs.writeFileSync(AUTH_FILE, JSON.stringify(cred, null, 2), { encoding: 'utf8', mode: 0o600 });
}

const ALLOWED_AVATAR_COLORS = new Set<AllowedAvatarColor>([
  'blue',
  'indigo',
  'emerald',
  'teal',
  'amber',
  'rose',
  'slate',
]);

function cleanProfileText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

const SAFE_AVATAR_DATA_URL_REGEX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i;

function cleanAvatarUrl(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return '';

  if (SAFE_AVATAR_DATA_URL_REGEX.test(trimmed)) {
    return trimmed.length <= 350_000 ? trimmed : null;
  }

  if (trimmed.length > 1000) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}

function getDefaultProfile(username: string): StoredProfile {
  return {
    displayName: username || 'Petugas Sanitasi CK',
    jabatan: 'Operator Data Sanitasi',
    nip: '',
    unitKerja: 'Bidang Cipta Karya · Dinas PUPR',
    email: '',
    telepon: '',
    wilayahDefault: '',
    autoApplyWilayahDefault: false,
    showSyncNotifications: true,
    avatarColor: 'blue',
    avatarUrl: '',
    updatedAt: new Date().toISOString(),
  };
}

function normalizeStoredProfile(raw: Partial<StoredProfile> | null | undefined, fallbackUsername: string): StoredProfile {
  const base = getDefaultProfile(fallbackUsername);
  if (!raw || typeof raw !== 'object') return base;
  const color = typeof raw.avatarColor === 'string' && ALLOWED_AVATAR_COLORS.has(raw.avatarColor as AllowedAvatarColor)
    ? (raw.avatarColor as AllowedAvatarColor)
    : base.avatarColor;
  return {
    displayName: cleanProfileText(raw.displayName, 80) || base.displayName,
    jabatan: cleanProfileText(raw.jabatan, 80) || base.jabatan,
    nip: cleanProfileText(raw.nip, 32),
    unitKerja: cleanProfileText(raw.unitKerja, 100) || base.unitKerja,
    email: cleanProfileText(raw.email, 100),
    telepon: cleanProfileText(raw.telepon, 24),
    wilayahDefault: cleanProfileText(raw.wilayahDefault, 80),
    autoApplyWilayahDefault: typeof raw.autoApplyWilayahDefault === 'boolean' ? raw.autoApplyWilayahDefault : false,
    showSyncNotifications: typeof raw.showSyncNotifications === 'boolean' ? raw.showSyncNotifications : true,
    avatarColor: color,
    avatarUrl: cleanAvatarUrl(raw.avatarUrl) ?? '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
  };
}

function readStoredProfile(fallbackUsername: string): StoredProfile {
  try {
    if (!fs.existsSync(PROFILE_FILE)) {
      return getDefaultProfile(fallbackUsername);
    }
    const raw = fs.readFileSync(PROFILE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredProfile>;
    return normalizeStoredProfile(parsed, fallbackUsername);
  } catch {
    return getDefaultProfile(fallbackUsername);
  }
}

function writeStoredProfile(profile: StoredProfile): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  fs.writeFileSync(PROFILE_FILE, JSON.stringify(profile, null, 2), { encoding: 'utf8', mode: 0o600 });
}

function getEnvCredentials(): { username: string; passcode: string } | null {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (!envPass) return null;
  const envUser = process.env.ADMIN_USERNAME?.trim() || 'sanitasi';
  return { username: envUser, passcode: envPass };
}

function signSessionToken(username: string): { token: string; expiresAt: number } {
  const now = Date.now();
  const expiresAt = now + TOKEN_TTL_MS;
  const payload: TokenPayload = {
    sub: username,
    jti: crypto.randomUUID(),
    iat: now,
    exp: expiresAt,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return { token: `${payloadB64}.${signature}`, expiresAt };
}

function verifySessionToken(token: string): TokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as TokenPayload;
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.jti !== 'string' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > payload.exp) {
      return null;
    }
    if (revokedTokens.has(payload.jti)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=(), payment=(), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

  const scriptSrc = IS_PROD ? "script-src 'self'" : "script-src 'self' 'unsafe-inline'";
  const csp = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://unpkg.com",
    "img-src 'self' data: blob: https: http:",
    "font-src 'self' data:",
    "connect-src 'self' ws: wss: https://docs.google.com https://script.google.com https://*.googleusercontent.com https://*.tile.openstreetmap.org",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
  res.setHeader('Content-Security-Policy', csp);

  if (IS_PROD) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function apiRateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
  const ip = getClientIp(req);
  const now = Date.now();
  const record = generalApiRates.get(ip);

  if (!record || now - record.windowStart > GENERAL_RATE_WINDOW_MS) {
    generalApiRates.set(ip, { count: 1, windowStart: now });
    next();
    return;
  }

  record.count += 1;
  if (record.count > GENERAL_RATE_MAX) {
    res.status(429).json({
      error: 'Terlalu banyak permintaan dari IP Anda. Silakan coba beberapa saat lagi.',
    });
    return;
  }
  next();
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(securityHeadersMiddleware);
  app.use('/api', apiRateLimitMiddleware);
  app.use('/api', express.json({ limit: '512kb' }));
  app.use('/api/auth', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Healthcheck
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', security: 'hardened' });
  });

  // Check whether admin credential is initialized (env secret or claimed hash)
  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const envCreds = getEnvCredentials();
    if (envCreds) {
      res.json({ initialized: true, envConfigured: true });
      return;
    }
    const stored = readStoredCredential();
    res.json({ initialized: Boolean(stored), envConfigured: false });
  });

  // One-time atomic first-run admin setup when no env secret or claimed hash exists
  app.post('/api/auth/setup', (req: Request, res: Response) => {
    if (getEnvCredentials() || readStoredCredential()) {
      res.status(409).json({
        error: 'Akun administrator sudah diaktifkan sebelumnya.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
      res.status(400).json({
        error: 'Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).',
      });
      return;
    }

    if (
      password.length < 8 ||
      password.length > 128 ||
      !/[a-zA-Z]/.test(password) ||
      !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)
    ) {
      res.status(400).json({
        error: 'Kata sandi minimal 8 karakter dan wajib mengandung kombinasi huruf serta angka/simbol.',
      });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasswordScrypt(password, salt);
    writeStoredCredential({
      username,
      salt,
      hash,
      createdAt: new Date().toISOString(),
    });

    const session = signSessionToken(username);
    res.status(201).json({
      token: session.token,
      username,
      expiresAt: session.expiresAt,
    });
  });

  // Hardened login with rate-limiting, lockout, and constant-time verification
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const now = Date.now();
    const attempt = loginAttempts.get(ip);

    if (attempt && attempt.lockedUntil > now) {
      const retryAfterSeconds = Math.ceil((attempt.lockedUntil - now) / 1000);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${Math.ceil(retryAfterSeconds / 60)} menit.`,
        retryAfterSeconds,
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!username || !password || username.length > 64 || password.length > 128) {
      res.status(400).json({ error: 'Username dan kata sandi wajib diisi dengan format yang benar.' });
      return;
    }

    const envCreds = getEnvCredentials();
    const stored = envCreds ? null : readStoredCredential();

    if (!envCreds && !stored) {
      res.status(400).json({ error: 'Akun administrator belum diaktifkan. Silakan lakukan aktivasi terlebih dahulu.' });
      return;
    }

    let isValid = false;
    let verifiedUsername = '';

    if (envCreds) {
      const userMatches = constantTimeStringEqual(username, envCreds.username);
      const passMatches = constantTimeStringEqual(password, envCreds.passcode);
      isValid = userMatches && passMatches;
      verifiedUsername = envCreds.username;
    } else if (stored) {
      const userMatches = constantTimeStringEqual(username, stored.username);
      const passMatches = verifyPasswordScrypt(password, stored.salt, stored.hash);
      isValid = userMatches && passMatches;
      verifiedUsername = stored.username;
    }

    if (!isValid) {
      const current = attempt && now - attempt.firstAttemptAt <= LOCKOUT_WINDOW_MS
        ? attempt
        : { count: 0, firstAttemptAt: now, lockedUntil: 0 };

      current.count += 1;
      if (current.count >= MAX_FAILED_ATTEMPTS) {
        current.lockedUntil = now + LOCKOUT_WINDOW_MS;
      }
      loginAttempts.set(ip, current);

      const remaining = Math.max(0, MAX_FAILED_ATTEMPTS - current.count);
      if (current.lockedUntil > now) {
        const retryAfterSeconds = Math.ceil(LOCKOUT_WINDOW_MS / 1000);
        res.setHeader('Retry-After', String(retryAfterSeconds));
        res.status(429).json({
          error: 'Akun dikunci sementara selama 15 menit karena 5 kali percobaan gagal.',
          retryAfterSeconds,
        });
        return;
      }

      res.status(401).json({
        error: `Username atau kata sandi salah. Sisa percobaan: ${remaining}.`,
      });
      return;
    }

    loginAttempts.delete(ip);
    const session = signSessionToken(verifiedUsername);
    res.json({
      token: session.token,
      username: verifiedUsername,
      expiresAt: session.expiresAt,
    });
  });

  // Verify active Bearer session token
  app.get('/api/auth/me', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const payload = token ? verifySessionToken(token) : null;
    if (!payload) {
      res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir.' });
      return;
    }
    res.json({
      authenticated: true,
      username: payload.sub,
      expiresAt: payload.exp,
    });
  });

  // Change password for active authenticated session (with current password verification & token rotation)
  app.post('/api/auth/change-password', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const payload = token ? verifySessionToken(token) : null;
    if (!payload) {
      res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.' });
      return;
    }

    const ip = getClientIp(req);
    const now = Date.now();
    const attempt = loginAttempts.get(ip);
    if (attempt && attempt.lockedUntil > now) {
      const retryAfterSeconds = Math.ceil((attempt.lockedUntil - now) / 1000);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: `Terlalu banyak percobaan sandi salah. Coba lagi dalam ${Math.ceil(retryAfterSeconds / 60)} menit.`,
        retryAfterSeconds,
      });
      return;
    }

    if (getEnvCredentials()) {
      res.status(400).json({
        error: 'Kata sandi dikelola oleh konfigurasi Secrets server (ADMIN_PASSCODE). Ubah melalui panel Secrets.',
      });
      return;
    }

    const stored = readStoredCredential();
    if (!stored) {
      res.status(400).json({ error: 'Kredensial akun belum ditemukan.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

    if (!currentPassword || !newPassword || currentPassword.length > 128) {
      res.status(400).json({ error: 'Kata sandi saat ini dan kata sandi baru wajib diisi.' });
      return;
    }

    const currentMatches = verifyPasswordScrypt(currentPassword, stored.salt, stored.hash);
    if (!currentMatches) {
      const current = attempt && now - attempt.firstAttemptAt <= LOCKOUT_WINDOW_MS
        ? attempt
        : { count: 0, firstAttemptAt: now, lockedUntil: 0 };
      current.count += 1;
      if (current.count >= MAX_FAILED_ATTEMPTS) {
        current.lockedUntil = now + LOCKOUT_WINDOW_MS;
      }
      loginAttempts.set(ip, current);

      if (current.lockedUntil > now) {
        const retryAfterSeconds = Math.ceil(LOCKOUT_WINDOW_MS / 1000);
        res.setHeader('Retry-After', String(retryAfterSeconds));
        res.status(429).json({
          error: 'Terlalu banyak percobaan kata sandi saat ini yang salah. Dikunci 15 menit.',
          retryAfterSeconds,
        });
        return;
      }

      const remaining = Math.max(0, MAX_FAILED_ATTEMPTS - current.count);
      res.status(401).json({
        error: `Kata sandi saat ini salah. Sisa percobaan: ${remaining}.`,
      });
      return;
    }

    if (
      newPassword.length < 8 ||
      newPassword.length > 128 ||
      !/[a-zA-Z]/.test(newPassword) ||
      !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(newPassword)
    ) {
      res.status(400).json({
        error: 'Kata sandi baru minimal 8 karakter dan wajib mengandung kombinasi huruf serta angka/simbol.',
      });
      return;
    }

    if (constantTimeStringEqual(currentPassword, newPassword)) {
      res.status(400).json({ error: 'Kata sandi baru tidak boleh sama dengan kata sandi saat ini.' });
      return;
    }

    const newSalt = crypto.randomBytes(16).toString('hex');
    const newHash = hashPasswordScrypt(newPassword, newSalt);
    writeStoredCredential({
      username: stored.username,
      salt: newSalt,
      hash: newHash,
      createdAt: stored.createdAt,
    });

    // Rotate token and revoke previous token ID
    loginAttempts.delete(ip);
    revokedTokens.set(payload.jti, payload.exp);
    const nextSession = signSessionToken(stored.username);
    res.json({
      success: true,
      token: nextSession.token,
      username: stored.username,
      expiresAt: nextSession.expiresAt,
    });
  });

  // Revoke active Bearer session token on logout
  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    const payload = token ? verifySessionToken(token) : null;
    if (payload) {
      revokedTokens.set(payload.jti, payload.exp);
    }
    res.json({ success: true });
  });

  // Get authenticated user's profile & workspace settings
  app.get('/api/profile', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractBearerToken(req);
    const payload = token ? verifySessionToken(token) : null;
    if (!payload) {
      res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir.' });
      return;
    }

    const profile = readStoredProfile(payload.sub);
    res.json({
      username: payload.sub,
      canEditUsername: !getEnvCredentials(),
      profile,
    });
  });

  // Update authenticated user's profile, preferences, and optional username
  app.put('/api/profile', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractBearerToken(req);
    const payload = token ? verifySessionToken(token) : null;
    if (!payload) {
      res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Data profil tidak valid.' });
      return;
    }

    const displayName = cleanProfileText(body.displayName, 80);
    const jabatan = cleanProfileText(body.jabatan, 80);
    const nip = cleanProfileText(body.nip, 32);
    const unitKerja = cleanProfileText(body.unitKerja, 100);
    const email = cleanProfileText(body.email, 100);
    const telepon = cleanProfileText(body.telepon, 24);
    const wilayahDefault = cleanProfileText(body.wilayahDefault, 80);
    const autoApplyWilayahDefault = Boolean(body.autoApplyWilayahDefault);
    const showSyncNotifications = body.showSyncNotifications !== false;
    const rawColor = typeof body.avatarColor === 'string' ? body.avatarColor : 'blue';
    const avatarColor: AllowedAvatarColor = ALLOWED_AVATAR_COLORS.has(rawColor as AllowedAvatarColor)
      ? (rawColor as AllowedAvatarColor)
      : 'blue';
    const avatarUrl = cleanAvatarUrl(body.avatarUrl);

    if (avatarUrl === null) {
      res.status(400).json({ error: 'Format atau ukuran foto profil tidak valid (gunakan JPG/PNG/WebP/GIF atau tautan HTTPS).' });
      return;
    }

    if (displayName.length < 2) {
      res.status(400).json({ error: 'Nama lengkap minimal 2 karakter.' });
      return;
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Format alamat email tidak valid.' });
      return;
    }

    if (telepon && !/^[0-9+\-()\s]{6,24}$/.test(telepon)) {
      res.status(400).json({ error: 'Format nomor telepon hanya boleh berisi angka, spasi, +, -, atau tanda kurung.' });
      return;
    }

    if (nip && !/^[0-9\s.-]{3,32}$/.test(nip)) {
      res.status(400).json({ error: 'Format NIP hanya boleh berisi angka, spasi, titik, atau tanda hubung.' });
      return;
    }

    let nextUsername = payload.sub;
    let rotatedSession: { token: string; expiresAt: number } | null = null;
    const requestedUsername = typeof body.username === 'string' ? body.username.trim() : '';

    if (requestedUsername && requestedUsername !== payload.sub) {
      if (getEnvCredentials()) {
        res.status(400).json({
          error: 'Username login dikelola oleh konfigurasi Secrets server (ADMIN_USERNAME).',
        });
        return;
      }
      if (!/^[a-zA-Z0-9._-]{3,32}$/.test(requestedUsername)) {
        res.status(400).json({
          error: 'Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).',
        });
        return;
      }
      const stored = readStoredCredential();
      if (!stored) {
        res.status(400).json({ error: 'Kredensial akun belum ditemukan.' });
        return;
      }
      writeStoredCredential({
        ...stored,
        username: requestedUsername,
      });
      revokedTokens.set(payload.jti, payload.exp);
      rotatedSession = signSessionToken(requestedUsername);
      nextUsername = requestedUsername;
    }

    const updatedProfile: StoredProfile = {
      displayName,
      jabatan: jabatan || 'Operator Data Sanitasi',
      nip,
      unitKerja: unitKerja || 'Bidang Cipta Karya · Dinas PUPR',
      email,
      telepon,
      wilayahDefault,
      autoApplyWilayahDefault,
      showSyncNotifications,
      avatarColor,
      avatarUrl,
      updatedAt: new Date().toISOString(),
    };

    writeStoredProfile(updatedProfile);

    res.json({
      success: true,
      username: nextUsername,
      canEditUsername: !getEnvCredentials(),
      profile: updatedProfile,
      ...(rotatedSession ? { token: rotatedSession.token, expiresAt: rotatedSession.expiresAt } : {}),
    });
  });

  // Reject malformed or oversized JSON payloads cleanly
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
      res.status(413).json({ error: 'Ukuran data atau foto terlalu besar. Silakan gunakan gambar yang lebih kecil.' });
      return;
    }
    if (err instanceof SyntaxError && 'status' in err) {
      res.status(400).json({ error: 'Format data tidak valid.' });
      return;
    }
    next(err);
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SIM-SANITASI CK server running on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
