import React, { useState, useEffect, useMemo } from 'react';
import Navbar, { NAV_ITEMS } from './components/Navbar';
import DashboardView from './components/DashboardView';
import SaranaView from './components/SaranaView';
import WilayahView from './components/WilayahView';
import MapView from './components/MapView';
import LaporanView from './components/LaporanView';
import LoginView from './components/LoginView';
import type { AuthSession } from './components/LoginView';
import ChangePasswordModal from './components/ChangePasswordModal';
import ProfileView from './components/ProfileView';
import {
  IdentitasWilayah,
  SaranaSanitasi,
  UserProfile,
} from './types/sanitasi';
import {
  getSavedWilayah,
  saveWilayah,
  getSavedSarana,
  saveSarana,
  calculateStats,
  clearLegacyAuthStorage,
  fetchFromGoogleSheet,
  autoSyncToSheet,
  getSavedConfig,
} from './services/googleSheets';
import {
  createDefaultUserProfile,
  loadLocalUserProfile,
  saveLocalUserProfile,
  sanitizeUserProfile,
} from './services/security';
import { CheckCircle2, ShieldCheck, LogOut, X, ChevronRight, Plus } from 'lucide-react';

export default function App() {
  // Authentication State (held strictly in memory - never in localStorage/sessionStorage)
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const isAuthenticated = Boolean(authSession?.token);

  // Active Navigation Tab
  const [currentTab, setCurrentTab] = useState<string>('dashboard');

  // Core Data
  const [wilayahList, setWilayahList] = useState<IdentitasWilayah[]>(() => getSavedWilayah());
  const [saranaList, setSaranaList] = useState<SaranaSanitasi[]>(() => getSavedSarana());

  // Auto-sync loading state for subtle UI pulse
  const [isAutoSyncing, setIsAutoSyncing] = useState<boolean>(false);

  // Filter States
  const [selectedKecamatan, setSelectedKecamatan] = useState<string>('');
  const [selectedDesa, setSelectedDesa] = useState<string>('');

  // Selected Detail Modal
  const [selectedSaranaDetail, setSelectedSaranaDetail] = useState<SaranaSanitasi | null>(null);

  // Toast Notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Logout Confirmation Modal & Change Password Modal
  const [showLogoutConfirm, setShowLogoutConfirm] = useState<boolean>(false);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState<boolean>(false);

  // Officer Profile & Workspace Settings
  const [userProfile, setUserProfile] = useState<UserProfile>(() => loadLocalUserProfile('Petugas'));
  const [canEditUsername, setCanEditUsername] = useState<boolean>(true);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  };

  // Sync state to LocalStorage
  useEffect(() => {
    saveWilayah(wilayahList);
  }, [wilayahList]);

  useEffect(() => {
    saveSarana(saranaList);
  }, [saranaList]);

  // Purge any legacy client-side auth storage on startup
  useEffect(() => {
    clearLegacyAuthStorage();
  }, []);

  // Auto-pull from embedded Google Sheet URL on startup if available
  useEffect(() => {
    const config = getSavedConfig();
    if (isAuthenticated && config.sheetUrl && saranaList.length === 0) {
      fetchFromGoogleSheet(config.sheetUrl).then((res) => {
        if (res.sarana && res.sarana.length > 0) {
          setSaranaList(res.sarana);
          showToast(`Otomatis memuat ${res.sarana.length} data dari Google Spreadsheet!`);
        }
      });
    }
  }, [isAuthenticated]);

  // Hydrate officer profile & preferences on authentication
  useEffect(() => {
    if (!authSession) return;

    const localProfile = loadLocalUserProfile(authSession.username);
    setUserProfile(localProfile);

    if (localProfile.autoApplyWilayahDefault && localProfile.wilayahDefault) {
      setSelectedKecamatan(localProfile.wilayahDefault);
    }

    if (authSession.token.startsWith('static.')) {
      setCanEditUsername(true);
      return;
    }

    let cancelled = false;
    fetch('/api/profile', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${authSession.token}`,
      },
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as {
          username?: string;
          canEditUsername?: boolean;
          profile?: Partial<UserProfile> | null;
        };
      })
      .then((data) => {
        if (cancelled || !data) return;
        setCanEditUsername(Boolean(data.canEditUsername));
        if (data.profile) {
          const synced = saveLocalUserProfile(
            sanitizeUserProfile(data.profile, data.username || authSession.username)
          );
          setUserProfile(synced);
          if (synced.autoApplyWilayahDefault && synced.wilayahDefault) {
            setSelectedKecamatan(synced.wilayahDefault);
          }
        }
      })
      .catch(() => {
        // Keep local profile fallback if network temporarily unavailable
      });

    return () => {
      cancelled = true;
    };
  }, [authSession]);

  // Enforce 30-minute inactivity timeout and hard token expiration
  useEffect(() => {
    if (!authSession) return;

    const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
    let idleTimer: ReturnType<typeof setTimeout>;

    const expireSession = (reason: string) => {
      const tokenToRevoke = authSession.token;
      setAuthSession(null);
      setShowLogoutConfirm(false);
      setCurrentTab('dashboard');
      setSelectedSaranaDetail(null);
      showToast(reason);
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenToRevoke}` },
      }).catch(() => {});
    };

    const resetIdleTimer = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        expireSession('Sesi berakhir otomatis karena tidak ada aktivitas selama 30 menit.');
      }, IDLE_TIMEOUT_MS);
    };

    const remainingMs = Math.max(1000, authSession.expiresAt - Date.now());
    const expiryTimer = setTimeout(() => {
      expireSession('Masa berlaku sesi keamanan telah habis. Silakan login kembali.');
    }, remainingMs);

    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'] as const;
    events.forEach((evt) => window.addEventListener(evt, resetIdleTimer, { passive: true }));
    resetIdleTimer();

    return () => {
      clearTimeout(idleTimer);
      clearTimeout(expiryTimer);
      events.forEach((evt) => window.removeEventListener(evt, resetIdleTimer));
    };
  }, [authSession]);

  // Background Auto-sync dispatcher
  const triggerAutoSync = (updatedWilayah: IdentitasWilayah[], updatedSarana: SaranaSanitasi[]) => {
    setIsAutoSyncing(true);
    autoSyncToSheet(updatedWilayah, updatedSarana).then((res) => {
      setIsAutoSyncing(false);
      if (res.success && userProfile.showSyncNotifications) {
        showToast('Data tersimpan & otomatis terkirim ke Google Sheet!');
      }
    }).catch(() => {
      setIsAutoSyncing(false);
    });
  };

  // Derived Dashboard Stats
  const stats = useMemo(() => {
    return calculateStats(wilayahList, saranaList, selectedKecamatan, selectedDesa);
  }, [wilayahList, saranaList, selectedKecamatan, selectedDesa]);

  // Auth handlers
  const handleLoginSuccess = (session: AuthSession) => {
    setAuthSession(session);
    const loaded = loadLocalUserProfile(session.username);
    setUserProfile(loaded || createDefaultUserProfile(session.username));
    showToast(`Selamat datang, ${loaded.displayName || session.username}!`);
  };

  const handleLogout = () => {
    setShowLogoutConfirm(true);
  };

  const confirmLogout = () => {
    const tokenToRevoke = authSession?.token;
    setShowLogoutConfirm(false);
    setAuthSession(null);
    setCurrentTab('dashboard');
    setSelectedSaranaDetail(null);
    showToast('Anda telah keluar dari sistem.');
    if (tokenToRevoke) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenToRevoke}` },
      }).catch(() => {});
    }
  };

  // Wilayah CRUD with immediate auto-sync
  const handleAddWilayah = (data: Omit<IdentitasWilayah, 'id' | 'updatedAt'>) => {
    const newWilayah: IdentitasWilayah = {
      ...data,
      id: `wil-${Date.now()}`,
      updatedAt: new Date().toISOString().split('T')[0],
    };
    const nextList = [newWilayah, ...wilayahList];
    setWilayahList(nextList);
    showToast(`Data wilayah ${data.desaKelurahan} berhasil ditambahkan!`);
    triggerAutoSync(nextList, saranaList);
  };

  const handleUpdateWilayah = (updated: IdentitasWilayah) => {
    const nextList = wilayahList.map((w) => (w.id === updated.id ? updated : w));
    setWilayahList(nextList);
    showToast(`Data wilayah ${updated.desaKelurahan} berhasil diperbarui!`);
    triggerAutoSync(nextList, saranaList);
  };

  const handleDeleteWilayah = (id: string) => {
    const nextList = wilayahList.filter((w) => w.id !== id);
    setWilayahList(nextList);
    showToast('Data wilayah berhasil dihapus.');
    triggerAutoSync(nextList, saranaList);
  };

  // Sarana CRUD with immediate auto-sync
  const handleAddSarana = (data: Omit<SaranaSanitasi, 'id'>) => {
    const newSarana: SaranaSanitasi = {
      ...data,
      id: `srn-${Date.now()}`,
    };
    const nextList = [newSarana, ...saranaList];
    setSaranaList(nextList);
    showToast(`Data sarana ${data.namaPemilik} tersimpan & langsung dikirim ke Sheet!`);
    triggerAutoSync(wilayahList, nextList);
  };

  const handleUpdateSarana = (updated: SaranaSanitasi) => {
    const nextList = saranaList.map((s) => (s.id === updated.id ? updated : s));
    setSaranaList(nextList);
    showToast(`Data sarana ${updated.namaPemilik} diperbarui & tersinkron ke Sheet!`);
    triggerAutoSync(wilayahList, nextList);
  };

  const handleDeleteSarana = (id: string) => {
    const nextList = saranaList.filter((s) => s.id !== id);
    setSaranaList(nextList);
    showToast('Data sarana berhasil dihapus.');
    triggerAutoSync(wilayahList, nextList);
  };

  const handleOpenAddSaranaModal = () => {
    setCurrentTab('sarana');
  };

  // If not logged in, show Login Screen
  if (!isAuthenticated) {
    return <LoginView onLoginSuccess={handleLoginSuccess} />;
  }

  const activeNavLabel = NAV_ITEMS.find((item) => item.id === currentTab)?.label ?? 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row font-sans text-slate-800">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-16 lg:top-4 right-4 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2.5 text-xs font-semibold animate-in slide-in-from-top-3 border border-slate-700">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Vertical Sidebar Navigation (Desktop) & Mobile Drawer */}
      <Navbar
        currentTab={currentTab}
        onTabChange={(tab) => {
          setCurrentTab(tab);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenAddSarana={handleOpenAddSaranaModal}
        onLogout={handleLogout}
        isAutoSyncing={isAutoSyncing}
        username={authSession?.username}
        userProfile={userProfile}
        onOpenChangePassword={() => setShowChangePasswordModal(true)}
      />

      {/* Right Workspace Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Slim Desktop Workspace Breadcrumb Bar */}
        <div className="hidden lg:flex items-center justify-between h-14 px-6 xl:px-8 bg-white border-b border-slate-200 shrink-0 print:hidden">
          <div className="flex items-center gap-2 text-xs min-w-0">
            <span className="font-semibold text-slate-400 whitespace-nowrap">SIM-SANITASI CK</span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
            <span className="font-bold text-slate-800 whitespace-nowrap truncate">{activeNavLabel}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap tabular-nums">
              Total Sarana: <strong className="text-slate-800">{saranaList.length}</strong>
            </span>
            <button
              type="button"
              onClick={handleOpenAddSaranaModal}
              className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Input Data</span>
            </button>
          </div>
        </div>

        {/* Main Content Area */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {currentTab === 'dashboard' && (
          <DashboardView
            wilayahList={wilayahList}
            saranaList={saranaList}
            stats={stats}
            selectedKecamatan={selectedKecamatan}
            selectedDesa={selectedDesa}
            onSelectKecamatan={setSelectedKecamatan}
            onSelectDesa={setSelectedDesa}
            onOpenAddSarana={handleOpenAddSaranaModal}
            onNavigateToTab={(tab) => setCurrentTab(tab)}
            onSelectSaranaForDetail={(item) => setSelectedSaranaDetail(item)}
            isAutoSyncing={isAutoSyncing}
            onOpenChangePassword={() => setShowChangePasswordModal(true)}
            onOpenProfile={() => setCurrentTab('profil')}
          />
        )}

        {currentTab === 'sarana' && (
          <SaranaView
            saranaList={saranaList}
            wilayahList={wilayahList}
            onAddSarana={handleAddSarana}
            onUpdateSarana={handleUpdateSarana}
            onDeleteSarana={handleDeleteSarana}
            selectedSaranaForModal={selectedSaranaDetail}
            onCloseDetailModal={() => setSelectedSaranaDetail(null)}
            onOpenDetailModal={(item) => setSelectedSaranaDetail(item)}
          />
        )}

        {currentTab === 'wilayah' && (
          <WilayahView
            wilayahList={wilayahList}
            onAddWilayah={handleAddWilayah}
            onUpdateWilayah={handleUpdateWilayah}
            onDeleteWilayah={handleDeleteWilayah}
          />
        )}

        {currentTab === 'peta' && (
          <div className="space-y-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-800">Peta Spasial GIS Sanitasi Cipta Karya</h2>
                <p className="text-xs text-slate-500">
                  Visualisasi sebaran koordinat titik sarana septik tank, kondisi fisik, dan status operasional
                </p>
              </div>
              <div className="text-xs text-slate-500 font-medium">
                Total Titik Terpetakan: <span className="font-bold text-blue-600">{saranaList.length}</span>
              </div>
            </div>

            <div className="h-[620px]">
              <MapView
                saranaList={saranaList}
                selectedKecamatan={selectedKecamatan}
                selectedDesa={selectedDesa}
                onSelectSarana={(item) => setSelectedSaranaDetail(item)}
              />
            </div>
          </div>
        )}

        {currentTab === 'laporan' && (
          <LaporanView wilayahList={wilayahList} saranaList={saranaList} />
        )}

        {currentTab === 'profil' && authSession && (
          <ProfileView
            authSession={authSession}
            profile={userProfile}
            canEditUsername={canEditUsername}
            wilayahList={wilayahList}
            saranaList={saranaList}
            onProfileSaved={(nextProfile, updatedSession) => {
              setUserProfile(nextProfile);
              if (updatedSession) {
                setAuthSession(updatedSession);
              }
              showToast('Profil & pengaturan petugas berhasil diperbarui!');
            }}
            onApplyDefaultWilayahNow={(kecamatan) => {
              setSelectedKecamatan(kecamatan);
              setSelectedDesa('');
              setCurrentTab('dashboard');
              showToast(
                kecamatan
                  ? `Filter Dashboard diterapkan ke Kecamatan ${kecamatan}.`
                  : 'Filter Dashboard diatur ke Semua Wilayah.'
              );
            }}
            onPasswordChanged={(nextSession) => {
              setAuthSession(nextSession);
              showToast('Kata sandi berhasil diperbarui & sesi keamanan dirotasi!');
            }}
          />
        )}
        </main>

        {/* Footer */}
        <footer className="print:hidden border-t border-slate-200 bg-white py-5 mt-8">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
            <div>
              <span className="font-bold text-slate-700">SIM-SANITASI CK</span> • Sistem Informasi Manajemen Data Sanitasi Bidang Cipta Karya
            </div>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                <ShieldCheck className="w-4 h-4 text-emerald-600" /> Auto-Sync Google Sheet Aktif
              </span>
              <span>•</span>
              <button
                type="button"
                onClick={handleLogout}
                className="hover:text-rose-600 font-medium cursor-pointer"
              >
                Keluar (Logout)
              </button>
            </div>
          </div>
        </footer>
      </div>

      {/* Logout Confirmation Modal (Works reliably inside iframes without native confirm()) */}
      {showLogoutConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="logout-dialog-title"
        >
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                  <LogOut className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="logout-dialog-title" className="text-base font-bold text-slate-900">
                    Keluar dari Sistem?
                  </h3>
                  <p className="text-xs text-slate-500">Sesi petugas akan diakhiri.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 mb-5 leading-relaxed">
              Apakah Anda yakin ingin keluar dari aplikasi <b>SIM-SANITASI CK</b>? Data yang tersimpan di Google Sheet dan browser tetap aman.
            </p>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                className="px-4 py-2 border border-slate-300 text-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmLogout}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold shadow-sm flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" /> Ya, Keluar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {authSession && (
        <ChangePasswordModal
          isOpen={showChangePasswordModal}
          onClose={() => setShowChangePasswordModal(false)}
          authSession={authSession}
          onPasswordChanged={(nextSession) => {
            setAuthSession(nextSession);
            showToast('Kata sandi berhasil diperbarui & sesi keamanan dirotasi!');
          }}
        />
      )}
    </div>
  );
}
