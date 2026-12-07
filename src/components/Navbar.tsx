import React, { useState } from 'react';
import {
  LayoutDashboard,
  Layers,
  Building2,
  MapPin,
  FileText,
  Menu,
  X,
  Plus,
  Droplets,
  LogOut,
  CheckCircle2,
  Archive,
  ExternalLink,
  KeyRound,
  PanelLeftClose,
  PanelLeftOpen,
  UserCog,
} from 'lucide-react';
import { ARCHIVE_WEB_APP_URL } from '../config/sheetConfig';
import type { UserProfile } from '../types/sanitasi';
import { getAvatarGradient, getInitials } from './ProfileView';
import { sanitizeImageUrl } from '../services/security';

export const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Dashboard', icon: LayoutDashboard },
  { id: 'sarana', label: 'Data Sarana & Kerusakan', shortLabel: 'Sarana', icon: Layers },
  { id: 'wilayah', label: 'Identitas Wilayah', shortLabel: 'Wilayah', icon: Building2 },
  { id: 'peta', label: 'Peta Spasial GIS', shortLabel: 'Peta GIS', icon: MapPin },
  { id: 'laporan', label: 'Rekapitulasi Laporan', shortLabel: 'Laporan', icon: FileText },
  { id: 'profil', label: 'Profil & Pengaturan', shortLabel: 'Profil', icon: UserCog },
] as const;

interface NavbarProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  onOpenAddSarana: () => void;
  onLogout: () => void;
  isAutoSyncing?: boolean;
  username?: string;
  userProfile?: UserProfile;
  onOpenChangePassword?: () => void;
}

export default function Navbar({
  currentTab,
  onTabChange,
  onOpenAddSarana,
  onLogout,
  isAutoSyncing = false,
  username = 'Petugas',
  userProfile,
  onOpenChangePassword,
}: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  const activeNav = NAV_ITEMS.find((item) => item.id === currentTab) ?? NAV_ITEMS[0];
  const displayName = userProfile?.displayName || username;
  const displayRole = userProfile?.jabatan || `@${username}`;
  const avatarGradient = getAvatarGradient(userProfile?.avatarColor || 'blue');
  const avatarInitials = getInitials(displayName);
  const safeAvatarUrl = !avatarLoadError ? sanitizeImageUrl(userProfile?.avatarUrl) : '';

  React.useEffect(() => {
    setAvatarLoadError(false);
  }, [userProfile?.avatarUrl]);

  const handleNavClick = (id: string) => {
    onTabChange(id);
    setMobileMenuOpen(false);
  };

  return (
    <>
      {/* Mobile & Tablet Top Bar */}
      <header className="lg:hidden sticky top-0 z-40 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3 sm:px-4 flex items-center justify-between gap-2 print:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="p-2 -ml-1 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition cursor-pointer shrink-0"
            aria-label="Buka menu navigasi"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => handleNavClick('dashboard')}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-blue-700 to-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <Droplets className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-slate-900 text-sm tracking-tight whitespace-nowrap">
                  SIM-SANITASI
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 shrink-0">
                  CK
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium truncate sm:hidden">
                {activeNav.shortLabel}
              </p>
              <p className="text-[11px] text-slate-500 font-medium truncate hidden sm:block">
                {activeNav.label}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenAddSarana}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Input Data</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="p-2 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
            title="Keluar dari Sistem (Logout)"
            aria-label="Keluar dari Sistem (Logout)"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile Slide-Over Vertical Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex print:hidden" role="dialog" aria-modal="true" aria-label="Menu Navigasi">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full bg-white border-r border-slate-200 shadow-2xl flex flex-col">
            {/* Drawer Brand Header */}
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-700 to-indigo-600 text-white flex items-center justify-center shadow-sm shrink-0">
                  <Droplets className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-extrabold text-slate-900 text-sm tracking-tight whitespace-nowrap">
                      SIM-SANITASI
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800">
                      CK
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 font-medium truncate">
                    Bidang Cipta Karya · Dinas PUPR
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Vertical Tabs & Actions */}
            <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
              <div>
                <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Menu Utama
                </p>
                <nav className="space-y-1" role="tablist" aria-orientation="vertical">
                  {NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const isActive = currentTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => handleNavClick(item.id)}
                        className={`w-full px-3 py-2.5 rounded-xl text-[13px] flex items-center gap-3 transition text-left cursor-pointer ${
                          isActive
                            ? 'bg-blue-50 text-blue-700 font-semibold border border-blue-200/80 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 font-medium border border-transparent'
                        }`}
                      >
                        <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
                        <span className="whitespace-nowrap truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div>
                <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Aksi Cepat & Portal
                </p>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenAddSarana();
                    }}
                    className="w-full py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center gap-2.5 bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>Input Sarana Sanitasi</span>
                  </button>

                  <a
                    href={ARCHIVE_WEB_APP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMobileMenuOpen(false)}
                    className="w-full py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-between gap-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white shadow-xs transition whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2.5">
                      <Archive className="w-4 h-4 shrink-0" />
                      <span>Aplikasi Pengarsipan</span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-90 shrink-0" />
                  </a>
                </div>
              </div>
            </div>

            {/* Drawer Footer Account & Sync */}
            <div className="p-3 border-t border-slate-200 bg-slate-50/80 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                <span className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full bg-emerald-500 shrink-0 ${isAutoSyncing ? 'animate-ping' : ''}`} />
                  <span>Auto-Sync Sheet</span>
                </span>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-2.5 space-y-2">
                <button
                  type="button"
                  onClick={() => handleNavClick('profil')}
                  className="w-full flex items-center gap-2.5 px-1 py-0.5 rounded-lg hover:bg-slate-50 transition text-left cursor-pointer"
                  title="Edit & Atur Profil Petugas"
                >
                  {safeAvatarUrl ? (
                    <img
                      src={safeAvatarUrl}
                      alt={displayName}
                      onError={() => setAvatarLoadError(true)}
                      className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div
                      className={`w-8 h-8 rounded-lg bg-gradient-to-br ${avatarGradient} text-white flex items-center justify-center text-xs font-extrabold shrink-0`}
                    >
                      {avatarInitials}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-800 truncate">{displayName}</p>
                    <p className="text-[10px] font-medium text-slate-500 truncate">{displayRole}</p>
                  </div>
                  <UserCog className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>

                <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-100">
                  {onOpenChangePassword && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenChangePassword();
                      }}
                      className="py-1.5 px-2 rounded-lg text-[11px] font-semibold text-slate-700 hover:text-blue-700 hover:bg-blue-50 flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Ubah Sandi</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onLogout();
                    }}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold text-rose-600 hover:bg-rose-50 flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap ${
                      onOpenChangePassword ? '' : 'col-span-2'
                    }`}
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Logout</span>
                  </button>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Vertical Tab Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:sticky lg:top-0 lg:h-screen bg-white border-r border-slate-200 shrink-0 transition-all duration-200 print:hidden ${
          isCollapsed ? 'w-[78px]' : 'w-[268px]'
        }`}
      >
        {/* Sidebar Brand Header */}
        <div
          className={`h-16 border-b border-slate-200 flex items-center shrink-0 ${
            isCollapsed ? 'justify-center px-2' : 'justify-between px-4 gap-2'
          }`}
        >
          {!isCollapsed && (
            <button
              type="button"
              onClick={() => handleNavClick('dashboard')}
              className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
            >
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-700 to-indigo-600 text-white flex items-center justify-center shadow-sm shadow-blue-500/20 shrink-0">
                <Droplets className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-slate-900 text-[15px] tracking-tight whitespace-nowrap">
                    SIM-SANITASI
                  </span>
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 shrink-0">
                    CK
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 font-medium truncate">
                  Bidang Cipta Karya · Dinas PUPR
                </p>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer shrink-0"
            title={isCollapsed ? 'Perluas Menu Vertikal' : 'Ciutkan Menu Vertikal'}
            aria-label={isCollapsed ? 'Perluas Menu Vertikal' : 'Ciutkan Menu Vertikal'}
          >
            {isCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {/* Vertical Navigation Tabs & Actions */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          <div>
            {!isCollapsed && (
              <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Menu Utama
              </p>
            )}
            <nav className="space-y-1" role="tablist" aria-orientation="vertical" aria-label="Navigasi Utama">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = currentTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => handleNavClick(item.id)}
                    title={isCollapsed ? item.label : undefined}
                    className={`relative w-full rounded-xl text-[13px] flex items-center transition cursor-pointer ${
                      isCollapsed ? 'justify-center px-2 py-2.5' : 'px-3 py-2.5 gap-3 text-left'
                    } ${
                      isActive
                        ? 'bg-blue-50 text-blue-700 font-semibold border border-blue-200/80 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 font-medium border border-transparent'
                    }`}
                  >
                    {isActive && !isCollapsed && (
                      <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-blue-600" />
                    )}
                    <Icon className={`w-[18px] h-[18px] shrink-0 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
                    {!isCollapsed && (
                      <span className="whitespace-nowrap truncate">{item.label}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="pt-2 border-t border-slate-100">
            {!isCollapsed && (
              <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Aksi Cepat & Portal
              </p>
            )}
            <div className="space-y-2">
              <button
                type="button"
                onClick={onOpenAddSarana}
                title={isCollapsed ? 'Input Data Sarana' : undefined}
                className={`w-full rounded-xl text-xs font-semibold flex items-center bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition active:scale-95 cursor-pointer whitespace-nowrap ${
                  isCollapsed ? 'justify-center p-2.5' : 'px-3 py-2.5 gap-2.5'
                }`}
              >
                <Plus className="w-4 h-4 shrink-0" />
                {!isCollapsed && <span>Input Data Sarana</span>}
              </button>

              <a
                href={ARCHIVE_WEB_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                title="Buka Aplikasi Web Pengarsipan (Tab Baru)"
                className={`w-full rounded-xl text-xs font-bold flex items-center bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white shadow-xs transition whitespace-nowrap ${
                  isCollapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2.5 gap-2'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Archive className="w-4 h-4 shrink-0" />
                  {!isCollapsed && <span>Aplikasi Pengarsipan</span>}
                </span>
                {!isCollapsed && <ExternalLink className="w-3.5 h-3.5 opacity-90 shrink-0" />}
              </a>
            </div>
          </div>
        </div>

        {/* Desktop Sidebar Footer: Sync Status, Account & Password */}
        <div className="p-3 border-t border-slate-200 bg-slate-50/70 space-y-2.5 shrink-0">
          <div
            className={`flex items-center rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold ${
              isCollapsed ? 'justify-center p-2' : 'justify-between px-3 py-2'
            }`}
            title="Setiap data yang diinput otomatis terkirim langsung ke Google Sheet"
          >
            <span className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full bg-emerald-500 shrink-0 ${isAutoSyncing ? 'animate-ping' : ''}`} />
              {!isCollapsed && <span className="whitespace-nowrap">Auto-Sync Sheet</span>}
            </span>
            {!isCollapsed && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
          </div>

          {isCollapsed ? (
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleNavClick('profil')}
                className="w-full p-2 rounded-lg text-slate-600 hover:text-blue-600 hover:bg-blue-50 flex items-center justify-center transition cursor-pointer"
                title={`Profil: ${displayName}`}
                aria-label="Profil & Pengaturan"
              >
                {safeAvatarUrl ? (
                  <img
                    src={safeAvatarUrl}
                    alt={displayName}
                    onError={() => setAvatarLoadError(true)}
                    className="w-7 h-7 rounded-md object-cover border border-slate-200"
                  />
                ) : (
                  <div
                    className={`w-6 h-6 rounded-md bg-gradient-to-br ${avatarGradient} text-white flex items-center justify-center text-[10px] font-extrabold`}
                  >
                    {avatarInitials}
                  </div>
                )}
              </button>
              {onOpenChangePassword && (
                <button
                  type="button"
                  onClick={onOpenChangePassword}
                  className="w-full p-2 rounded-lg text-slate-600 hover:text-blue-600 hover:bg-blue-50 flex items-center justify-center transition cursor-pointer"
                  title="Ubah Kata Sandi"
                  aria-label="Ubah Kata Sandi"
                >
                  <KeyRound className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                className="w-full p-2 rounded-lg text-slate-600 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition cursor-pointer"
                title="Keluar dari Sistem (Logout)"
                aria-label="Keluar dari Sistem (Logout)"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-2.5 space-y-2">
              <button
                type="button"
                onClick={() => handleNavClick('profil')}
                className="w-full flex items-center gap-2.5 px-1 py-0.5 rounded-lg hover:bg-slate-50 transition text-left cursor-pointer"
                title="Edit & Atur Profil Petugas"
              >
                {safeAvatarUrl ? (
                  <img
                    src={safeAvatarUrl}
                    alt={displayName}
                    onError={() => setAvatarLoadError(true)}
                    className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div
                    className={`w-8 h-8 rounded-lg bg-gradient-to-br ${avatarGradient} text-white flex items-center justify-center text-xs font-extrabold shrink-0`}
                  >
                    {avatarInitials}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-800 truncate">{displayName}</p>
                  <p className="text-[10px] font-medium text-slate-500 truncate">{displayRole}</p>
                </div>
                <UserCog className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>

              <div className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-slate-100">
                {onOpenChangePassword && (
                  <button
                    type="button"
                    onClick={onOpenChangePassword}
                    className="py-1.5 px-2 rounded-lg text-[11px] font-semibold text-slate-700 hover:text-blue-700 hover:bg-blue-50 flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>Ubah Sandi</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onLogout}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold text-rose-600 hover:bg-rose-50 flex items-center justify-center gap-1 transition cursor-pointer whitespace-nowrap ${
                    onOpenChangePassword ? '' : 'col-span-2'
                  }`}
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span>Logout</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
