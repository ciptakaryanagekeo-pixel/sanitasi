import React, { useState, useEffect, useCallback } from 'react';
import {
  Lock,
  User,
  Eye,
  EyeOff,
  Droplets,
  ShieldCheck,
  AlertCircle,
  Building2,
  KeyRound,
  ArrowRight,
  ShieldAlert,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import {
  evaluatePasswordStrength,
  hasStaticVaultCredential,
  setupStaticVaultCredential,
  verifyStaticVaultCredential,
} from '../services/security';

export interface AuthSession {
  token: string;
  username: string;
  expiresAt: number;
}

interface LoginViewProps {
  onLoginSuccess: (session: AuthSession) => void;
}

export default function LoginView({ onLoginSuccess }: LoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Auth mode: 'server' (Express / Cloudflare Edge) or 'static' (static dist without backend API)
  const [authMode, setAuthMode] = useState<'server' | 'static'>('server');
  const [isInitialized, setIsInitialized] = useState<boolean | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(0);

  const checkAuthStatus = useCallback(async () => {
    setServerError(null);
    setIsInitialized(null);

    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const res = await fetch('/api/auth/status', {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });

        const contentType = res.headers.get('content-type') || '';

        // Static hosting (e.g. Cloudflare Pages without env vars or vite preview returning index.html/404)
        if (res.status === 404 || (res.ok && !contentType.includes('application/json'))) {
          setAuthMode('static');
          setIsInitialized(hasStaticVaultCredential());
          return;
        }

        if (!res.ok) {
          if (attempt < maxAttempts && (res.status >= 500 || res.status === 429)) {
            await new Promise((r) => setTimeout(r, 700 * attempt));
            continue;
          }
          throw new Error(`HTTP ${res.status}`);
        }

        const data = (await res.json()) as {
          initialized: boolean;
          staticFallback?: boolean;
        };

        if (data.staticFallback) {
          setAuthMode('static');
          setIsInitialized(hasStaticVaultCredential());
          return;
        }

        setAuthMode('server');
        setIsInitialized(Boolean(data.initialized));
        return;
      } catch {
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 700 * attempt));
          continue;
        }
        setServerError('Tidak dapat terhubung ke server keamanan autentikasi.');
      }
    }
  }, []);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  // Countdown timer when rate-limited / locked out
  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = setInterval(() => {
      setLockoutSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutSeconds]);

  const strength = evaluatePasswordStrength(password);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockoutSeconds > 0) return;

    setErrorMessage('');
    setIsLoading(true);

    try {
      if (authMode === 'static') {
        const result = await verifyStaticVaultCredential(username.trim(), password);
        if (!result.ok || !result.token) {
          if (result.retryAfterSeconds) {
            setLockoutSeconds(result.retryAfterSeconds);
          }
          setErrorMessage(result.error || 'Username atau kata sandi salah.');
          setIsLoading(false);
          return;
        }
        setPassword('');
        onLoginSuccess({
          token: result.token,
          username: result.username || username.trim(),
          expiresAt: result.expiresAt || Date.now() + 2 * 60 * 60 * 1000,
        });
        return;
      }

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        username?: string;
        expiresAt?: number;
        error?: string;
        retryAfterSeconds?: number;
      };

      if (!res.ok || !data.token) {
        if (res.status === 429 && data.retryAfterSeconds) {
          setLockoutSeconds(data.retryAfterSeconds);
        }
        setErrorMessage(data.error || 'Username atau kata sandi salah.');
        setIsLoading(false);
        return;
      }

      setPassword('');
      onLoginSuccess({
        token: data.token,
        username: data.username || username.trim(),
        expiresAt: data.expiresAt || Date.now() + 2 * 60 * 60 * 1000,
      });
    } catch {
      setErrorMessage('Gagal menghubungi server autentikasi. Silakan coba lagi.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const trimmedUser = username.trim();
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(trimmedUser)) {
      setErrorMessage('Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).');
      return;
    }

    if (!strength.valid) {
      setErrorMessage('Kata sandi minimal 8 karakter dan wajib mengandung kombinasi huruf serta angka atau simbol.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    setIsLoading(true);
    try {
      if (authMode === 'static') {
        const session = await setupStaticVaultCredential(trimmedUser, password);
        setPassword('');
        setConfirmPassword('');
        onLoginSuccess(session);
        return;
      }

      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          username: trimmedUser,
          password,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        username?: string;
        expiresAt?: number;
        error?: string;
      };

      if (!res.ok || !data.token) {
        if (res.status === 409) {
          setIsInitialized(true);
        }
        setErrorMessage(data.error || 'Gagal mengaktifkan akun administrator.');
        setIsLoading(false);
        return;
      }

      setPassword('');
      setConfirmPassword('');
      onLoginSuccess({
        token: data.token,
        username: data.username || trimmedUser,
        expiresAt: data.expiresAt || Date.now() + 2 * 60 * 60 * 1000,
      });
    } catch {
      setErrorMessage('Gagal menghubungi server keamanan. Silakan coba lagi.');
    } finally {
      setIsLoading(false);
    }
  };

  const formatCountdown = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col justify-center items-center p-4 relative overflow-hidden font-sans">
      {/* Background Graphic Accents */}
      <div className="absolute -top-40 -left-40 w-96 h-96 bg-blue-600/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-indigo-600/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-blue-500/5 rounded-full blur-3xl pointer-events-none" />

      {/* Main Container */}
      <div className="w-full max-w-md relative z-10">
        {/* Top Emblem & Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-500 text-white shadow-xl shadow-blue-500/20 mb-4 border border-blue-400/30">
            <Droplets className="w-8 h-8" />
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs font-semibold mb-2">
            <Building2 className="w-3.5 h-3.5" /> Bidang Cipta Karya • Dinas PUPR
          </div>

          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            SIM-SANITASI CK
          </h1>
          <p className="text-slate-400 text-xs sm:text-sm mt-1 max-w-xs mx-auto">
            Sistem Informasi Manajemen Sanitasi &amp; Kelayakan Infrastruktur
          </p>
        </div>

        {/* Card Form */}
        <div className="bg-slate-900/90 backdrop-blur-xl border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl shadow-black/60">
          <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-blue-400" />
              {isInitialized === false ? 'Aktivasi Akun Administrator' : 'Autentikasi Petugas'}
            </h2>
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded font-semibold">
              <ShieldCheck className="w-3 h-3" /> Proteksi Aktif
            </span>
          </div>

          {serverError ? (
            <div className="space-y-4 text-center py-4">
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2.5 text-left">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>{serverError}</span>
              </div>
              <button
                type="button"
                onClick={checkAuthStatus}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Coba Hubungkan Ulang
              </button>
            </div>
          ) : isInitialized === null ? (
            <div className="py-10 text-center space-y-3">
              <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs text-slate-400">Memverifikasi modul keamanan...</p>
            </div>
          ) : isInitialized === false ? (
            /* First-Run Admin Claim Form */
            <form onSubmit={handleSetupSubmit} className="space-y-4">
              <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-200 text-[11px] leading-relaxed">
                Buat akun administrator pertama untuk mengamankan sistem. Kata sandi akan dienkripsi dengan hashing kriptografis.
              </div>

              {errorMessage && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Username Administrator
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    spellCheck={false}
                    placeholder="Contoh: sanitasi"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Kata Sandi Baru (Minimal 8 Karakter)
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    placeholder="Kombinasi huruf dan angka/simbol"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-10 pr-10 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="p-1 text-slate-400 hover:text-slate-200 absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                    aria-label="Tampilkan atau sembunyikan kata sandi"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Password Strength Meter */}
                {password.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-slate-400">Kekuatan Kata Sandi:</span>
                      <span
                        className={`font-bold ${
                          strength.score <= 1
                            ? 'text-rose-400'
                            : strength.score === 2
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {strength.label}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {[1, 2, 3, 4].map((level) => (
                        <div
                          key={level}
                          className={`h-1 rounded-full transition-colors ${
                            strength.score >= level
                              ? strength.score <= 1
                                ? 'bg-rose-500'
                                : strength.score === 2
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                              : 'bg-slate-800'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-400 pt-0.5">
                      <span className={strength.checks.minLength ? 'text-emerald-400' : ''}>
                        {strength.checks.minLength ? '✓' : '•'} Min. 8 karakter
                      </span>
                      <span className={strength.checks.hasLetter ? 'text-emerald-400' : ''}>
                        {strength.checks.hasLetter ? '✓' : '•'} Huruf
                      </span>
                      <span className={strength.checks.hasNumberOrSymbol ? 'text-emerald-400' : ''}>
                        {strength.checks.hasNumberOrSymbol ? '✓' : '•'} Angka / Simbol
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Konfirmasi Kata Sandi
                </label>
                <div className="relative">
                  <CheckCircle2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    placeholder="Ulangi kata sandi baru"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full mt-2 py-3 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-emerald-600/30 transition transform active:scale-98 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isLoading ? (
                  <span>Mengaktifkan Keamanan...</span>
                ) : (
                  <>
                    <span>Aktifkan &amp; Masuk ke Dashboard</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          ) : (
            /* Hardened Standard Login Form */
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              {errorMessage && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <div className="space-y-1">
                    <span>{errorMessage}</span>
                    {lockoutSeconds > 0 && (
                      <div className="font-mono text-[11px] font-bold text-rose-200">
                        Kunci keamanan aktif: {formatCountdown(lockoutSeconds)}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Username / Akun Petugas
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    spellCheck={false}
                    disabled={lockoutSeconds > 0}
                    placeholder="Masukkan username petugas"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition disabled:opacity-50"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Kata Sandi (Password)
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    disabled={lockoutSeconds > 0}
                    placeholder="Masukkan kata sandi"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-10 pr-10 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="p-1 text-slate-400 hover:text-slate-200 absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                    aria-label="Tampilkan atau sembunyikan kata sandi"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading || lockoutSeconds > 0}
                className="w-full mt-2 py-3 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-blue-600/30 transition transform active:scale-98 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isLoading ? (
                  <span>Memverifikasi Kredensial...</span>
                ) : lockoutSeconds > 0 ? (
                  <span>Akses Dikunci ({formatCountdown(lockoutSeconds)})</span>
                ) : (
                  <>
                    <span>Masuk ke Dashboard Sanitasi</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}
        </div>

        {/* Security & Ownership Footer */}
        <div className="text-center mt-6 text-slate-500 text-[11px] space-y-1">
          <p className="flex items-center justify-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            Proteksi Brute-Force, Enkripsi Kredensial &amp; Sesi Token Terverifikasi
          </p>
          <p>© 2026 Bidang Cipta Karya • Server Backend Google Worksheet</p>
        </div>
      </div>
    </div>
  );
}
