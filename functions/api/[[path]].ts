/**
 * Cloudflare Pages Functions handler for /api/* routes.
 * Uses standard Web Fetch & Web Crypto APIs (zero external worker type deps).
 */

interface CfEnv {
  ADMIN_USERNAME?: string;
  ADMIN_PASSCODE?: string;
  SESSION_SECRET?: string;
}

interface CfContext {
  request: Request;
  env: CfEnv;
  params: {
    path?: string | string[];
  };
}

interface CfTokenPayload {
  sub: string;
  jti: string;
  iat: number;
  exp: number;
}

const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

const cfLoginAttempts = new Map<string, { count: number; lockedUntil: number }>();
const cfRevokedJtis = new Map<string, number>();

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(extraHeaders || {}),
    },
  });
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return new Uint8Array(digest);
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const hashA = await sha256Bytes(a);
  const hashB = await sha256Bytes(b);
  let diff = 0;
  for (let i = 0; i < hashA.length; i += 1) {
    diff |= hashA[i] ^ hashB[i];
  }
  return diff === 0;
}

async function getSigningKey(secret: string): Promise<CryptoKey> {
  const keyData = await sha256Bytes(secret);
  return crypto.subtle.importKey(
    'raw',
    keyData.buffer as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function signCfToken(username: string, secret: string): Promise<{ token: string; expiresAt: number }> {
  const now = Date.now();
  const expiresAt = now + TOKEN_TTL_MS;
  const payload: CfTokenPayload = {
    sub: username,
    jti: crypto.randomUUID(),
    iat: now,
    exp: expiresAt,
  };
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await getSigningKey(secret);
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return { token: `${payloadB64}.${sigB64}`, expiresAt };
}

async function verifyCfToken(token: string, secret: string): Promise<CfTokenPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  try {
    const key = await getSigningKey(secret);
    const sigBytes = fromBase64Url(sigB64);
    const validSig = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(payloadB64)
    );
    if (!validSig) return null;

    const payloadJson = new TextDecoder().decode(fromBase64Url(payloadB64));
    const payload = JSON.parse(payloadJson) as CfTokenPayload;
    if (!payload.sub || !payload.jti || typeof payload.exp !== 'number') return null;
    if (Date.now() > payload.exp) return null;
    if (cfRevokedJtis.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function onRequest(context: CfContext): Promise<Response> {
  const { request, env, params } = context;
  const rawPath = Array.isArray(params.path) ? params.path.join('/') : params.path || '';
  const route = `/${rawPath}`;
  const method = request.method.toUpperCase();

  const envPass = env.ADMIN_PASSCODE?.trim() || '';
  const envUser = env.ADMIN_USERNAME?.trim() || 'sanitasi';
  const sessionSecret = env.SESSION_SECRET?.trim() || `${envUser}:${envPass || 'cf-ephemeral'}`;

  if (route === '/health' && method === 'GET') {
    return jsonResponse({ status: 'ok', runtime: 'cloudflare-pages' });
  }

  if (route === '/auth/status' && method === 'GET') {
    if (!envPass) {
      return jsonResponse({ initialized: false, envConfigured: false, staticFallback: true });
    }
    return jsonResponse({ initialized: true, envConfigured: true });
  }

  if (route === '/auth/login' && method === 'POST') {
    if (!envPass) {
      return jsonResponse({ error: 'Mode statis aktif: gunakan aktivasi lokal.', staticFallback: true }, 400);
    }

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const now = Date.now();
    const attempt = cfLoginAttempts.get(ip);
    if (attempt && attempt.lockedUntil > now) {
      const retryAfterSeconds = Math.ceil((attempt.lockedUntil - now) / 1000);
      return jsonResponse(
        {
          error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${Math.ceil(retryAfterSeconds / 60)} menit.`,
          retryAfterSeconds,
        },
        429,
        { 'Retry-After': String(retryAfterSeconds) }
      );
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || !password) {
      return jsonResponse({ error: 'Username dan kata sandi wajib diisi.' }, 400);
    }

    const userOk = await constantTimeEqual(username, envUser);
    const passOk = await constantTimeEqual(password, envPass);

    if (!userOk || !passOk) {
      const count = (attempt?.count || 0) + 1;
      const lockedUntil = count >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : 0;
      cfLoginAttempts.set(ip, { count, lockedUntil });
      if (lockedUntil > now) {
        const retryAfterSeconds = Math.ceil(LOCKOUT_MS / 1000);
        return jsonResponse(
          {
            error: 'Akun dikunci sementara selama 15 menit karena 5 kali percobaan gagal.',
            retryAfterSeconds,
          },
          429,
          { 'Retry-After': String(retryAfterSeconds) }
        );
      }
      return jsonResponse({
        error: `Username atau kata sandi salah. Sisa percobaan: ${Math.max(0, MAX_FAILED_ATTEMPTS - count)}.`,
      }, 401);
    }

    cfLoginAttempts.delete(ip);
    const session = await signCfToken(envUser, sessionSecret);
    return jsonResponse({
      token: session.token,
      username: envUser,
      expiresAt: session.expiresAt,
    });
  }

  if (route === '/auth/me' && method === 'GET') {
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const payload = token ? await verifyCfToken(token, sessionSecret) : null;
    if (!payload) {
      return jsonResponse({ error: 'Sesi tidak valid atau telah berakhir.' }, 401);
    }
    return jsonResponse({ authenticated: true, username: payload.sub, expiresAt: payload.exp });
  }

  if (route === '/auth/change-password' && method === 'POST') {
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const payload = token ? await verifyCfToken(token, sessionSecret) : null;
    if (!payload) {
      return jsonResponse({ error: 'Sesi tidak valid atau telah berakhir.' }, 401);
    }
    if (!envPass) {
      return jsonResponse({ error: 'Mode statis aktif.', staticFallback: true }, 400);
    }
    return jsonResponse(
      {
        error:
          'Kata sandi dikelola melalui Environment Variables Cloudflare (ADMIN_PASSCODE). Ubah melalui dashboard Cloudflare Pages.',
      },
      400
    );
  }

  if (route === '/profile' && method === 'GET') {
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const payload = token ? await verifyCfToken(token, sessionSecret) : null;
    if (!payload) {
      return jsonResponse({ error: 'Sesi tidak valid atau telah berakhir.' }, 401);
    }
    return jsonResponse({
      username: payload.sub,
      canEditUsername: false,
      edgeStateless: true,
      profile: null,
    });
  }

  if (route === '/profile' && method === 'PUT') {
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const payload = token ? await verifyCfToken(token, sessionSecret) : null;
    if (!payload) {
      return jsonResponse({ error: 'Sesi tidak valid atau telah berakhir.' }, 401);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 80) : payload.sub;
    if (displayName.length < 2) {
      return jsonResponse({ error: 'Nama lengkap minimal 2 karakter.' }, 400);
    }
    return jsonResponse({
      success: true,
      username: payload.sub,
      canEditUsername: false,
      edgeStateless: true,
    });
  }

  if (route === '/auth/logout' && method === 'POST') {
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const payload = token ? await verifyCfToken(token, sessionSecret) : null;
    if (payload) {
      cfRevokedJtis.set(payload.jti, payload.exp);
    }
    return jsonResponse({ success: true });
  }

  return jsonResponse({ error: 'Endpoint tidak ditemukan.' }, 404);
}
