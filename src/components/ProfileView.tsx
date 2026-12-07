import React, { useState, useEffect, useRef } from 'react';
import {
  User,
  Briefcase,
  Building2,
  Mail,
  Phone,
  IdCard,
  MapPin,
  Bell,
  KeyRound,
  ShieldCheck,
  Save,
  CheckCircle2,
  AlertCircle,
  Lock,
  Eye,
  EyeOff,
  Sliders,
  Palette,
  RotateCcw,
  Camera,
  Upload,
  Trash2,
  Link2,
} from 'lucide-react';
import type { AvatarColor, UserProfile, IdentitasWilayah, SaranaSanitasi } from '../types/sanitasi';
import type { AuthSession } from './LoginView';
import {
  evaluatePasswordStrength,
  changeStaticVaultPassword,
  updateStaticVaultUsername,
  saveLocalUserProfile,
  createDefaultUserProfile,
  compressImageToAvatarDataUrl,
  sanitizeImageUrl,
} from '../services/security';

export const AVATAR_COLOR_OPTIONS: {
  id: AvatarColor;
  label: string;
  gradient: string;
  ring: string;
  swatch: string;
}[] = [
  { id: 'blue', label: 'Biru PUPR', gradient: 'from-blue-600 to-indigo-600', ring: 'ring-blue-500', swatch: 'bg-blue-600' },
  { id: 'indigo', label: 'Nila', gradient: 'from-indigo-600 to-violet-600', ring: 'ring-indigo-500', swatch: 'bg-indigo-600' },
  { id: 'emerald', label: 'Zamrud', gradient: 'from-emerald-600 to-teal-600', ring: 'ring-emerald-500', swatch: 'bg-emerald-600' },
  { id: 'teal', label: 'Teal', gradient: 'from-teal-600 to-cyan-600', ring: 'ring-teal-500', swatch: 'bg-teal-600' },
  { id: 'amber', label: 'Amber', gradient: 'from-amber-500 to-orange-600', ring: 'ring-amber-500', swatch: 'bg-amber-500' },
  { id: 'rose', label: 'Mawar', gradient: 'from-rose-600 to-pink-600', ring: 'ring-rose-500', swatch: 'bg-rose-600' },
  { id: 'slate', label: 'Slate', gradient: 'from-slate-700 to-slate-900', ring: 'ring-slate-600', swatch: 'bg-slate-700' },
];

export function getAvatarGradient(color: AvatarColor): string {
  return AVATAR_COLOR_OPTIONS.find((c) => c.id === color)?.gradient ?? 'from-blue-600 to-indigo-600';
}

export function getInitials(name: string): string {
  const parts = (name || 'PT').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

interface ProfileViewProps {
  authSession: AuthSession;
  profile: UserProfile;
  canEditUsername: boolean;
  wilayahList: IdentitasWilayah[];
  saranaList: SaranaSanitasi[];
  onProfileSaved: (nextProfile: UserProfile, updatedSession?: AuthSession) => void;
  onApplyDefaultWilayahNow: (kecamatan: string) => void;
  onPasswordChanged: (nextSession: AuthSession) => void;
}

type ProfileSectionTab = 'biodata' | 'preferensi' | 'keamanan';

export default function ProfileView({
  authSession,
  profile,
  canEditUsername,
  wilayahList,
  saranaList,
  onProfileSaved,
  onApplyDefaultWilayahNow,
  onPasswordChanged,
}: ProfileViewProps) {
  const [activeSection, setActiveSection] = useState<ProfileSectionTab>('biodata');

  // Form states for Biodata & Preferensi
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [username, setUsername] = useState(authSession.username);
  const [jabatan, setJabatan] = useState(profile.jabatan);
  const [nip, setNip] = useState(profile.nip);
  const [unitKerja, setUnitKerja] = useState(profile.unitKerja);
  const [email, setEmail] = useState(profile.email);
  const [telepon, setTelepon] = useState(profile.telepon);
  const [avatarColor, setAvatarColor] = useState<AvatarColor>(profile.avatarColor);
  const [avatarUrl, setAvatarUrl] = useState<string>(profile.avatarUrl || '');
  const [avatarLoadError, setAvatarLoadError] = useState<boolean>(false);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [wilayahDefault, setWilayahDefault] = useState(profile.wilayahDefault);
  const [autoApplyWilayahDefault, setAutoApplyWilayahDefault] = useState(profile.autoApplyWilayahDefault);
  const [showSyncNotifications, setShowSyncNotifications] = useState(profile.showSyncNotifications);

  const [profileError, setProfileError] = useState('');
  const [profileSuccess, setProfileSuccess] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Password change states
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passError, setPassError] = useState('');
  const [passSuccess, setPassSuccess] = useState('');
  const [isSavingPass, setIsSavingPass] = useState(false);

  // Keep form synced when upstream profile/session updates
  useEffect(() => {
    setDisplayName(profile.displayName);
    setJabatan(profile.jabatan);
    setNip(profile.nip);
    setUnitKerja(profile.unitKerja);
    setEmail(profile.email);
    setTelepon(profile.telepon);
    setAvatarColor(profile.avatarColor);
    setAvatarUrl(profile.avatarUrl || '');
    setAvatarLoadError(false);
    setWilayahDefault(profile.wilayahDefault);
    setAutoApplyWilayahDefault(profile.autoApplyWilayahDefault);
    setShowSyncNotifications(profile.showSyncNotifications);
  }, [profile]);

  useEffect(() => {
    setUsername(authSession.username);
  }, [authSession.username]);

  const uniqueKecamatan = Array.from(
    new Set([...wilayahList.map((w) => w.kecamatan), ...saranaList.map((s) => s.kecamatan)])
  )
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));

  const passwordStrength = evaluatePasswordStrength(newPassword);

  const saveProfileToServerOrLocal = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError('');
    setProfileSuccess('');

    const trimmedName = displayName.trim();
    const trimmedUser = username.trim();
    const trimmedEmail = email.trim();
    const trimmedPhone = telepon.trim();
    const trimmedNip = nip.trim();

    if (trimmedName.length < 2) {
      setProfileError('Nama lengkap minimal 2 karakter.');
      return;
    }

    if (canEditUsername && trimmedUser !== authSession.username) {
      if (!/^[a-zA-Z0-9._-]{3,32}$/.test(trimmedUser)) {
        setProfileError('Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).');
        return;
      }
    }

    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setProfileError('Format alamat email tidak valid.');
      return;
    }

    if (trimmedPhone && !/^[0-9+\-()\s]{6,24}$/.test(trimmedPhone)) {
      setProfileError('Nomor telepon hanya boleh berisi angka, spasi, +, -, atau tanda kurung (6–24 karakter).');
      return;
    }

    if (trimmedNip && !/^[0-9\s.-]{3,32}$/.test(trimmedNip)) {
      setProfileError('Format NIP hanya boleh berisi angka, spasi, titik, atau tanda hubung.');
      return;
    }

    const rawAvatar = avatarUrl.trim();
    const safeAvatarUrl = rawAvatar ? sanitizeImageUrl(rawAvatar) : '';
    if (rawAvatar && !safeAvatarUrl) {
      setProfileError('Format atau tautan foto profil tidak valid. Gunakan file JPG/PNG/WebP/GIF atau URL HTTPS yang valid.');
      return;
    }

    const nextProfilePayload: UserProfile = {
      displayName: trimmedName,
      jabatan: jabatan.trim() || 'Operator Data Sanitasi',
      nip: trimmedNip,
      unitKerja: unitKerja.trim() || 'Bidang Cipta Karya · Dinas PUPR',
      email: trimmedEmail,
      telepon: trimmedPhone,
      wilayahDefault: wilayahDefault.trim(),
      autoApplyWilayahDefault,
      showSyncNotifications,
      avatarColor,
      avatarUrl: safeAvatarUrl,
      updatedAt: new Date().toISOString(),
    };

    setIsSavingProfile(true);
    try {
      // Static vault mode (no Express backend)
      if (authSession.token.startsWith('static.')) {
        let rotatedSession: AuthSession | undefined;
        if (canEditUsername && trimmedUser !== authSession.username) {
          const res = await updateStaticVaultUsername(trimmedUser);
          if (!res.ok || !res.token) {
            setProfileError(res.error || 'Gagal memperbarui username.');
            setIsSavingProfile(false);
            return;
          }
          rotatedSession = {
            token: res.token,
            username: res.username || trimmedUser,
            expiresAt: res.expiresAt || Date.now() + 2 * 60 * 60 * 1000,
          };
        }
        const saved = saveLocalUserProfile(nextProfilePayload);
        onProfileSaved(saved, rotatedSession);
        setProfileSuccess('Profil dan pengaturan petugas berhasil disimpan.');
        setIsSavingProfile(false);
        return;
      }

      const response = await fetch('/api/profile', {
        method: 'PUT',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify({
          ...nextProfilePayload,
          ...(canEditUsername ? { username: trimmedUser } : {}),
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        profile?: UserProfile;
        username?: string;
        token?: string;
        expiresAt?: number;
        edgeStateless?: boolean;
        error?: string;
      };

      if (!response.ok) {
        setProfileError(data.error || 'Gagal menyimpan profil petugas.');
        setIsSavingProfile(false);
        return;
      }

      const persistedProfile = saveLocalUserProfile(data.profile || nextProfilePayload);
      const updatedSession =
        data.token && data.username
          ? {
              token: data.token,
              username: data.username,
              expiresAt: data.expiresAt || Date.now() + 2 * 60 * 60 * 1000,
            }
          : undefined;

      onProfileSaved(persistedProfile, updatedSession);
      setProfileSuccess('Profil dan pengaturan petugas berhasil disimpan.');
    } catch {
      setProfileError('Terjadi gangguan koneksi ke server saat menyimpan profil.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleResetProfileDefaults = () => {
    const defaults = createDefaultUserProfile(authSession.username);
    setDisplayName(defaults.displayName);
    setJabatan(defaults.jabatan);
    setNip('');
    setUnitKerja(defaults.unitKerja);
    setEmail('');
    setTelepon('');
    setAvatarColor('blue');
    setAvatarUrl('');
    setAvatarLoadError(false);
    setWilayahDefault('');
    setAutoApplyWilayahDefault(false);
    setShowSyncNotifications(true);
    setProfileError('');
    setProfileSuccess('');
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProfileError('');
    setProfileSuccess('');
    setIsProcessingPhoto(true);
    try {
      const compressedDataUrl = await compressImageToAvatarDataUrl(file);
      setAvatarUrl(compressedDataUrl);
      setAvatarLoadError(false);
      setActiveSection('biodata');
      setProfileSuccess('Foto profil berhasil dimuat. Klik "Simpan Profil & Pengaturan" untuk menyimpan permanen.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Gagal memproses gambar yang dipilih.');
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  const safePreviewAvatar = !avatarLoadError ? sanitizeImageUrl(avatarUrl) : '';

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassError('');
    setPassSuccess('');

    if (!currentPassword) {
      setPassError('Kata sandi saat ini wajib diisi.');
      return;
    }
    if (!passwordStrength.valid) {
      setPassError('Kata sandi baru minimal 8 karakter dan wajib mengandung kombinasi huruf serta angka/simbol.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPassError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    if (currentPassword === newPassword) {
      setPassError('Kata sandi baru tidak boleh sama dengan kata sandi saat ini.');
      return;
    }

    setIsSavingPass(true);
    try {
      if (authSession.token.startsWith('static.')) {
        const res = await changeStaticVaultPassword(currentPassword, newPassword);
        if (!res.ok || !res.token) {
          setPassError(res.error || 'Gagal mengubah kata sandi.');
          setIsSavingPass(false);
          return;
        }
        onPasswordChanged({
          token: res.token,
          username: authSession.username,
          expiresAt: res.expiresAt || Date.now() + 2 * 60 * 60 * 1000,
        });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setPassSuccess('Kata sandi berhasil diperbarui & sesi token dirotasi.');
        setIsSavingPass(false);
        return;
      }

      const response = await fetch('/api/auth/change-password', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        token?: string;
        username?: string;
        expiresAt?: number;
        error?: string;
      };

      if (!response.ok || !data.token) {
        setPassError(data.error || 'Gagal memperbarui kata sandi.');
        setIsSavingPass(false);
        return;
      }

      onPasswordChanged({
        token: data.token,
        username: data.username || authSession.username,
        expiresAt: data.expiresAt || Date.now() + 2 * 60 * 60 * 1000,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPassSuccess('Kata sandi berhasil diperbarui & sesi token dirotasi.');
    } catch {
      setPassError('Terjadi gangguan koneksi ke server keamanan.');
    } finally {
      setIsSavingPass(false);
    }
  };

  const sessionExpiryText = new Date(authSession.expiresAt).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Profil &amp; Pengaturan Petugas
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Kelola identitas petugas, wilayah kerja bawaan dashboard, preferensi sinkronisasi, serta keamanan kata sandi.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold shrink-0 self-start sm:self-center">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>Sesi Aktif s/d {sessionExpiryText}</span>
        </div>
      </div>

      {/* Main 2-Column Profile Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Profile Preview Card */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          {/* Hidden shared file input for avatar photo upload */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={handlePhotoFileChange}
            className="hidden"
          />

          <div className={`h-24 bg-gradient-to-r ${getAvatarGradient(avatarColor)} relative`}>
            <div className="absolute -bottom-10 left-6 w-20 h-20 rounded-2xl bg-white p-1 shadow-md border border-slate-100 group">
              {safePreviewAvatar ? (
                <img
                  src={safePreviewAvatar}
                  alt={displayName || authSession.username}
                  onError={() => setAvatarLoadError(true)}
                  className="w-full h-full rounded-xl object-cover"
                />
              ) : (
                <div
                  className={`w-full h-full rounded-xl bg-gradient-to-br ${getAvatarGradient(
                    avatarColor
                  )} text-white flex items-center justify-center text-2xl font-extrabold tracking-tight`}
                >
                  {getInitials(displayName || authSession.username)}
                </div>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isProcessingPhoto}
                title="Ganti Foto Profil"
                aria-label="Ganti Foto Profil"
                className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-lg bg-slate-900 hover:bg-blue-600 text-white flex items-center justify-center shadow-md border-2 border-white transition cursor-pointer disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="pt-12 px-6 pb-6 space-y-4">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 leading-snug">
                {displayName || authSession.username}
              </h2>
              <p className="text-xs font-semibold text-blue-700 mt-0.5">
                {jabatan || 'Operator Data Sanitasi'}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {unitKerja || 'Bidang Cipta Karya · Dinas PUPR'}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-slate-400" /> Username
                </span>
                <span className="font-mono font-semibold text-slate-800 bg-slate-100 px-2 py-0.5 rounded">
                  {username || authSession.username}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <IdCard className="w-3.5 h-3.5 text-slate-400" /> NIP / ID
                </span>
                <span className="font-mono font-medium text-slate-700">
                  {nip || 'Belum diisi'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-slate-400" /> Email
                </span>
                <span className="font-medium text-slate-700 truncate max-w-[180px]" title={email}>
                  {email || 'Belum diisi'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-slate-400" /> Telepon
                </span>
                <span className="font-mono font-medium text-slate-700">
                  {telepon || 'Belum diisi'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" /> Wilayah Kerja
                </span>
                <span className="font-semibold text-slate-800 truncate max-w-[160px]">
                  {wilayahDefault || 'Semua Wilayah'}
                </span>
              </div>
            </div>

            {profile.updatedAt && (
              <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-100">
                Terakhir diperbarui:{' '}
                {new Date(profile.updatedAt).toLocaleDateString('id-ID', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })}
              </p>
            )}
          </div>
        </aside>

        {/* Right: Tabbed Edit & Settings Panel */}
        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          {/* Inner Section Tabs */}
          <div className="border-b border-slate-200 bg-slate-50/70 px-4 sm:px-6 pt-3 flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => {
                setActiveSection('biodata');
                setProfileError('');
                setProfileSuccess('');
              }}
              className={`px-4 py-2.5 text-xs font-bold rounded-t-xl border-b-2 flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
                activeSection === 'biodata'
                  ? 'border-blue-600 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Edit Biodata &amp; Akun</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSection('preferensi');
                setProfileError('');
                setProfileSuccess('');
              }}
              className={`px-4 py-2.5 text-xs font-bold rounded-t-xl border-b-2 flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
                activeSection === 'preferensi'
                  ? 'border-blue-600 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Pengaturan Kerja</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSection('keamanan');
                setPassError('');
                setPassSuccess('');
              }}
              className={`px-4 py-2.5 text-xs font-bold rounded-t-xl border-b-2 flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
                activeSection === 'keamanan'
                  ? 'border-blue-600 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Keamanan &amp; Kata Sandi</span>
            </button>
          </div>

          <div className="p-5 sm:p-6">
            {/* Section 1 & 2 Share Profile Save Form */}
            {activeSection !== 'keamanan' && (
              <form onSubmit={saveProfileToServerOrLocal} className="space-y-5 text-xs">
                {profileError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>{profileError}</span>
                  </div>
                )}

                {profileSuccess && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                    <span>{profileSuccess}</span>
                  </div>
                )}

                {activeSection === 'biodata' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1.5">
                          Nama Lengkap Petugas <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            required
                            maxLength={80}
                            placeholder="Nama lengkap petugas"
                            value={displayName}
                            onChange={(e) => setDisplayName(e.target.value)}
                            className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1.5">
                          Username Login
                        </label>
                        <div className="relative">
                          <IdCard className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            maxLength={32}
                            disabled={!canEditUsername}
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
                          />
                        </div>
                        {!canEditUsername && (
                          <p className="text-[11px] text-slate-400 mt-1">
                            Username dikunci oleh konfigurasi lingkungan server.
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1.5">
                          Jabatan / Peran
                        </label>
                        <div className="relative">
                          <Briefcase className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            maxLength={80}
                            placeholder="Contoh: Operator Data Sanitasi"
                            value={jabatan}
                            onChange={(e) => setJabatan(e.target.value)}
                            className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1.5">
                          NIP / ID Petugas
                        </label>
                        <div className="relative">
                          <IdCard className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            maxLength={32}
                            placeholder="Opsional (contoh: 19900101 202012 1 001)"
                            value={nip}
                            onChange={(e) => setNip(e.target.value)}
                            className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block font-bold text-slate-700 mb-1.5">
                          Unit Kerja / Instansi
                        </label>
                        <div className="relative">
                          <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            maxLength={100}
                            placeholder="Bidang Cipta Karya · Dinas PUPR"
                            value={unitKerja}
                            onChange={(e) => setUnitKerja(e.target.value)}
                            className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1.5">
                          Email Kontak
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="email"
                            maxLength={100}
                            placeholder="petugas@dinas.go.id"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1.5">
                          No. HP / WhatsApp
                        </label>
                        <div className="relative">
                          <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="tel"
                            maxLength={24}
                            placeholder="0812-xxxx-xxxx"
                            value={telepon}
                            onChange={(e) => setTelepon(e.target.value)}
                            className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Profile Photo Upload & URL Settings */}
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                      <label className="flex items-center gap-1.5 font-bold text-slate-700">
                        <Camera className="w-4 h-4 text-blue-600" />
                        <span>Foto Profil Petugas</span>
                      </label>

                      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                        <div className="w-16 h-16 rounded-2xl bg-white p-1 border border-slate-200 shadow-2xs shrink-0">
                          {safePreviewAvatar ? (
                            <img
                              src={safePreviewAvatar}
                              alt={displayName || authSession.username}
                              onError={() => setAvatarLoadError(true)}
                              className="w-full h-full rounded-xl object-cover"
                            />
                          ) : (
                            <div
                              className={`w-full h-full rounded-xl bg-gradient-to-br ${getAvatarGradient(
                                avatarColor
                              )} text-white flex items-center justify-center text-lg font-extrabold`}
                            >
                              {getInitials(displayName || authSession.username)}
                            </div>
                          )}
                        </div>

                        <div className="flex-1 space-y-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              disabled={isProcessingPhoto}
                              className="px-3.5 py-2 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 rounded-xl font-semibold flex items-center gap-1.5 shadow-2xs transition cursor-pointer disabled:opacity-50"
                            >
                              <Upload className="w-3.5 h-3.5" />
                              <span>{isProcessingPhoto ? 'Memproses...' : 'Unggah Gambar'}</span>
                            </button>

                            {avatarUrl && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAvatarUrl('');
                                  setAvatarLoadError(false);
                                  setProfileSuccess('');
                                }}
                                className="px-3 py-2 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-xl font-semibold flex items-center gap-1.5 transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus Foto</span>
                              </button>
                            )}
                          </div>

                          <div className="relative">
                            <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="url"
                              maxLength={1000}
                              placeholder="Atau tempel tautan gambar (https://...)"
                              value={avatarUrl.startsWith('data:') ? '' : avatarUrl}
                              onChange={(e) => {
                                setAvatarUrl(e.target.value);
                                setAvatarLoadError(false);
                              }}
                              className="w-full pl-8 pr-3 py-2 bg-white border border-slate-300 rounded-xl text-[11px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                          </div>

                          <p className="text-[11px] text-slate-500">
                            {avatarUrl.startsWith('data:')
                              ? 'Foto dari perangkat siap digunakan (JPG teroptimasi). Jangan lupa klik Simpan.'
                              : 'Format JPG, PNG, WebP, atau GIF (maks. 5 MB), otomatis dipotong & dioptimalkan.'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Avatar Color Selector */}
                    <div className="pt-2 border-t border-slate-100">
                      <label className="flex items-center gap-1.5 font-bold text-slate-700 mb-2">
                        <Palette className="w-4 h-4 text-slate-500" />
                        <span>Tema Warna Lencana Profil</span>
                      </label>
                      <div className="flex flex-wrap gap-2.5">
                        {AVATAR_COLOR_OPTIONS.map((opt) => {
                          const selected = avatarColor === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setAvatarColor(opt.id)}
                              className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                                selected
                                  ? 'border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-500'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              <span className={`w-3.5 h-3.5 rounded-full ${opt.swatch}`} />
                              <span>{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {activeSection === 'preferensi' && (
                  <div className="space-y-5">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1.5">
                        Wilayah Kecamatan Tugas Default
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <select
                            value={wilayahDefault}
                            onChange={(e) => setWilayahDefault(e.target.value)}
                            className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="">Semua Wilayah Kecamatan</option>
                            {uniqueKecamatan.map((kec) => (
                              <option key={kec} value={kec}>
                                Kecamatan {kec}
                              </option>
                            ))}
                            {wilayahDefault && !uniqueKecamatan.includes(wilayahDefault) && (
                              <option value={wilayahDefault}>Kecamatan {wilayahDefault}</option>
                            )}
                          </select>
                        </div>

                        <button
                          type="button"
                          onClick={() => onApplyDefaultWilayahNow(wilayahDefault)}
                          className="px-4 py-2.5 border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl font-semibold whitespace-nowrap transition cursor-pointer"
                        >
                          Terapkan Sekarang
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1.5">
                        Memudahkan petugas lapangan agar filter Dashboard langsung menampilkan wilayah binaan masing-masing.
                      </p>
                    </div>

                    <div className="space-y-3 pt-2 border-t border-slate-100">
                      <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 hover:bg-slate-50/80 cursor-pointer transition">
                        <input
                          type="checkbox"
                          checked={autoApplyWilayahDefault}
                          onChange={(e) => setAutoApplyWilayahDefault(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <div>
                          <span className="font-bold text-slate-800 block">
                            Terapkan wilayah default otomatis saat login
                          </span>
                          <span className="text-[11px] text-slate-500 block mt-0.5">
                            Saat petugas berhasil masuk ke aplikasi, Dashboard langsung difilter ke kecamatan default yang dipilih.
                          </span>
                        </div>
                      </label>

                      <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 hover:bg-slate-50/80 cursor-pointer transition">
                        <input
                          type="checkbox"
                          checked={showSyncNotifications}
                          onChange={(e) => setShowSyncNotifications(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <div className="flex-1">
                          <span className="font-bold text-slate-800 flex items-center gap-1.5">
                            <Bell className="w-3.5 h-3.5 text-emerald-600" />
                            Tampilkan notifikasi sinkronisasi Google Sheet
                          </span>
                          <span className="text-[11px] text-slate-500 block mt-0.5">
                            Menampilkan pop-up konfirmasi setiap kali data sarana atau wilayah selesai dikirim otomatis ke Google Sheet.
                          </span>
                        </div>
                      </label>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={handleResetProfileDefaults}
                    className="px-3.5 py-2 border border-slate-300 text-slate-600 hover:text-slate-800 hover:bg-slate-50 rounded-xl font-semibold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Standar</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold shadow-xs flex items-center gap-2 transition disabled:opacity-50 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>{isSavingProfile ? 'Menyimpan...' : 'Simpan Profil & Pengaturan'}</span>
                  </button>
                </div>
              </form>
            )}

            {/* Section 3: Security & Password */}
            {activeSection === 'keamanan' && (
              <div className="space-y-5 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold text-slate-800">Perlindungan Akun &amp; Sesi Aktif</p>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Sesi menggunakan token terverifikasi di memori aplikasi, dilengkapi penguncian otomatis setelah 5 kali percobaan sandi salah dan keluar otomatis bila tidak aktif selama 30 menit.
                    </p>
                  </div>
                </div>

                {passError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>{passError}</span>
                  </div>
                )}

                {passSuccess && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                    <span>{passSuccess}</span>
                  </div>
                )}

                <form onSubmit={handlePasswordSubmit} className="space-y-4">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1.5">
                      Kata Sandi Saat Ini <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPasswords ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        placeholder="Masukkan kata sandi saat ini"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="w-full pl-9 pr-10 py-2.5 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPasswords((prev) => !prev)}
                        className="p-1 text-slate-400 hover:text-slate-600 absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                        aria-label="Tampilkan atau sembunyikan kata sandi"
                      >
                        {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1.5">
                        Kata Sandi Baru <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={showPasswords ? 'text' : 'password'}
                          required
                          autoComplete="new-password"
                          placeholder="Min. 8 karakter"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1.5">
                        Konfirmasi Kata Sandi Baru <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <CheckCircle2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={showPasswords ? 'text' : 'password'}
                          required
                          autoComplete="new-password"
                          placeholder="Ulangi kata sandi baru"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                    </div>
                  </div>

                  {newPassword.length > 0 && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-500">Kekuatan Kata Sandi:</span>
                        <span
                          className={`font-bold ${
                            passwordStrength.score <= 1
                              ? 'text-rose-600'
                              : passwordStrength.score === 2
                              ? 'text-amber-600'
                              : 'text-emerald-600'
                          }`}
                        >
                          {passwordStrength.label}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {[1, 2, 3, 4].map((lvl) => (
                          <div
                            key={lvl}
                            className={`h-1.5 rounded-full transition-colors ${
                              passwordStrength.score >= lvl
                                ? passwordStrength.score <= 1
                                  ? 'bg-rose-500'
                                  : passwordStrength.score === 2
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
                                : 'bg-slate-200'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-500">
                        <span className={passwordStrength.checks.minLength ? 'text-emerald-700 font-semibold' : ''}>
                          {passwordStrength.checks.minLength ? '✓' : '•'} Min. 8 karakter
                        </span>
                        <span className={passwordStrength.checks.hasLetter ? 'text-emerald-700 font-semibold' : ''}>
                          {passwordStrength.checks.hasLetter ? '✓' : '•'} Huruf
                        </span>
                        <span className={passwordStrength.checks.hasNumberOrSymbol ? 'text-emerald-700 font-semibold' : ''}>
                          {passwordStrength.checks.hasNumberOrSymbol ? '✓' : '•'} Angka / Simbol
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end pt-3 border-t border-slate-100">
                    <button
                      type="submit"
                      disabled={isSavingPass}
                      className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold shadow-xs flex items-center gap-2 transition disabled:opacity-50 cursor-pointer"
                    >
                      <KeyRound className="w-4 h-4" />
                      <span>{isSavingPass ? 'Memperbarui...' : 'Simpan Kata Sandi Baru'}</span>
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
