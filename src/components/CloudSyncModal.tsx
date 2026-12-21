import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Cloud,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  clearWorkspaceAccessToken,
  initFirebaseAuth,
  signInWithGoogleWorkspace,
  signOutFirebase,
} from '../lib/firebase';
import {
  createProjectSpreadsheet,
  fetchSpreadsheetTabs,
  importLyricsFromSheetTab,
  listUserSpreadsheets,
  SheetsAuthError,
  writeProjectValuesToTabs,
  type SheetTabInfo,
  type SpreadsheetSummary,
} from '../lib/googleSheets';
import {
  deleteCloudProject,
  listUserProjects,
  saveNewCloudProject,
  updateCloudProject,
  type SavedCloudProject,
} from '../lib/projects';
import type { LyricLine, VisualizerSettings } from '../types/studio';
import { parseLrc } from '../utils/lrc';

interface CloudSyncModalProps {
  open: boolean;
  onClose: () => void;
  settings: VisualizerSettings;
  lyrics: LyricLine[];
  onLoadProject: (project: {
    settings: VisualizerSettings;
    lyrics: LyricLine[];
    projectId: string;
  }) => void;
  onImportLyricsFromSheet: (lines: LyricLine[], sourceName: string) => void;
  activeProjectId: string | null;
  onActiveProjectChange: (id: string | null) => void;
  showToast: (message: string, kind?: 'info' | 'error') => void;
}

type ModalTab = 'projects' | 'sheets';

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  isDanger?: boolean;
  onConfirm: () => Promise<void>;
}

function GoogleIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="h-4 w-4 shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export function CloudSyncModal({
  open,
  onClose,
  settings,
  lyrics,
  onLoadProject,
  onImportLyricsFromSheet,
  activeProjectId,
  onActiveProjectChange,
  showToast,
}: CloudSyncModalProps) {
  const [tab, setTab] = useState<ModalTab>('projects');
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);

  // Firebase Firestore projects
  const [projects, setProjects] = useState<SavedCloudProject[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [savingProject, setSavingProject] = useState(false);

  // Google Sheets state
  const [spreadsheets, setSpreadsheets] = useState<SpreadsheetSummary[]>([]);
  const [loadingSheets, setLoadingSheets] = useState(false);
  const [selectedSheetId, setSelectedSheetId] = useState<string>('');
  const [selectedSheetName, setSelectedSheetName] = useState<string>('');
  const [sheetTabs, setSheetTabs] = useState<SheetTabInfo[]>([]);
  const [selectedTabTitle, setSelectedTabTitle] = useState<string>('');
  const [busySheetOp, setBusySheetOp] = useState(false);
  const [lastCreatedSheetUrl, setLastCreatedSheetUrl] = useState<string | null>(null);

  // Explicit confirmation dialog for destructive/mutating operations
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(null);
  const [confirmRunning, setConfirmRunning] = useState(false);

  useEffect(() => {
    const unsub = initFirebaseAuth(({ user: u, accessToken: tok, ready }) => {
      setUser(u);
      setAccessToken(tok);
      setAuthReady(ready);
      if (!u) {
        setProjects([]);
        setSpreadsheets([]);
        setSheetTabs([]);
        setSelectedSheetId('');
        setSelectedTabTitle('');
      }
    });
    return unsub;
  }, []);

  const formatCloudError = useCallback((err: unknown, fallback: string) => {
    const raw = err instanceof Error ? err.message : String(err || '');
    if (/permission[-_ ]denied|missing or insufficient permissions/i.test(raw)) {
      return 'Akses Firebase ditolak. Pastikan Anda masuk dengan akun Google terverifikasi lalu coba lagi.';
    }
    if (/failed[-_ ]precondition|requires an index/i.test(raw)) {
      return 'Database Firebase sedang menyiapkan indeks. Silakan muat ulang dalam beberapa detik.';
    }
    if (/unavailable|network|offline/i.test(raw)) {
      return 'Koneksi ke Firebase Cloud sedang terputus. Periksa internet Anda lalu coba lagi.';
    }
    return fallback;
  }, []);

  const loadProjects = useCallback(async (uid: string) => {
    setLoadingProjects(true);
    setStatusError(null);
    try {
      const items = await listUserProjects(uid);
      setProjects(items);
    } catch (err) {
      setStatusError(formatCloudError(err, 'Gagal memuat proyek tersimpan dari Firebase Cloud.'));
    } finally {
      setLoadingProjects(false);
    }
  }, [formatCloudError]);

  const loadSpreadsheets = useCallback(async (token: string) => {
    setLoadingSheets(true);
    setStatusError(null);
    setNeedsReauth(false);
    try {
      const files = await listUserSpreadsheets(token);
      setSpreadsheets(files);
    } catch (err) {
      if (err instanceof SheetsAuthError) {
        clearWorkspaceAccessToken();
        setAccessToken(null);
        setNeedsReauth(true);
        setStatusError(err.message);
      } else {
        setStatusError(err instanceof Error ? err.message : 'Gagal memuat daftar Google Sheets.');
      }
    } finally {
      setLoadingSheets(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !user) return;
    if (tab === 'projects') {
      void loadProjects(user.uid);
    } else if (tab === 'sheets' && accessToken) {
      void loadSpreadsheets(accessToken);
    }
  }, [open, user, tab, accessToken, loadProjects, loadSpreadsheets]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || confirmRunning) return;
      if (confirmState) {
        setConfirmState(null);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, confirmState, confirmRunning, onClose]);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setStatusError(null);
    setNeedsReauth(false);
    try {
      const result = await signInWithGoogleWorkspace();
      setUser(result.user);
      setAccessToken(result.accessToken);
      showToast(`Terhubung sebagai ${result.user.displayName || result.user.email}`);
    } catch {
      setStatusError('Login Google dibatalkan atau pop-up diblokir. Izinkan pop-up lalu coba lagi.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutFirebase();
    setUser(null);
    setAccessToken(null);
    setNeedsReauth(false);
    onActiveProjectChange(null);
    showToast('Keluar dari akun Google.');
  };

  const handleSaveNewProject = async () => {
    if (!user) return;
    setSavingProject(true);
    setStatusError(null);
    try {
      const id = await saveNewCloudProject(user.uid, settings, lyrics, selectedSheetId || undefined);
      onActiveProjectChange(id);
      await loadProjects(user.uid);
      showToast(`Proyek "${settings.songTitle}" tersimpan di Cloud!`);
    } catch (err) {
      setStatusError(formatCloudError(err, 'Gagal menyimpan proyek ke Firebase Cloud.'));
    } finally {
      setSavingProject(false);
    }
  };

  const handleUpdateCurrentProject = async () => {
    if (!user || !activeProjectId) return;
    setSavingProject(true);
    setStatusError(null);
    try {
      await updateCloudProject(user.uid, activeProjectId, settings, lyrics, selectedSheetId || undefined);
      await loadProjects(user.uid);
      showToast(`Proyek "${settings.songTitle}" diperbarui di Cloud!`);
    } catch (err) {
      setStatusError(formatCloudError(err, 'Gagal memperbarui proyek di Firebase Cloud.'));
    } finally {
      setSavingProject(false);
    }
  };

  const handleSelectSpreadsheet = async (sheetId: string) => {
    setSelectedSheetId(sheetId);
    setSheetTabs([]);
    setSelectedTabTitle('');
    const found = spreadsheets.find((s) => s.id === sheetId);
    setSelectedSheetName(found?.name || '');
    if (!sheetId || !accessToken) return;

    setBusySheetOp(true);
    setStatusError(null);
    try {
      const info = await fetchSpreadsheetTabs(accessToken, sheetId);
      setSelectedSheetName(info.title);
      setSheetTabs(info.tabs);
      if (info.tabs.length > 0) {
        const lyricsLike = info.tabs.find((t) => /lirik|lyric/i.test(t.title));
        setSelectedTabTitle((lyricsLike || info.tabs[0]).title);
      }
    } catch (err) {
      if (err instanceof SheetsAuthError) {
        clearWorkspaceAccessToken();
        setAccessToken(null);
        setNeedsReauth(true);
        setStatusError(err.message);
      } else {
        setStatusError(err instanceof Error ? err.message : 'Gagal membaca tab spreadsheet.');
      }
    } finally {
      setBusySheetOp(false);
    }
  };

  const handleCreateSpreadsheet = async () => {
    if (!accessToken) {
      setNeedsReauth(true);
      setStatusError('Hubungkan ulang akun Google untuk mengakses Google Sheets.');
      return;
    }
    setBusySheetOp(true);
    setStatusError(null);
    try {
      const created = await createProjectSpreadsheet(accessToken, settings, lyrics);
      setLastCreatedSheetUrl(created.spreadsheetUrl);
      await loadSpreadsheets(accessToken);
      setSelectedSheetId(created.spreadsheetId);
      setSelectedSheetName(created.title);
      setSheetTabs([
        { sheetId: 0, title: 'Lirik' },
        { sheetId: 1, title: 'Metadata' },
      ]);
      setSelectedTabTitle('Lirik');
      showToast(`Google Sheet "${created.title}" berhasil dibuat!`);
    } catch (err) {
      if (err instanceof SheetsAuthError) {
        clearWorkspaceAccessToken();
        setAccessToken(null);
        setNeedsReauth(true);
        setStatusError(err.message);
      } else {
        setStatusError(err instanceof Error ? err.message : 'Gagal membuat Google Sheet.');
      }
    } finally {
      setBusySheetOp(false);
    }
  };

  const handleImportFromSheet = async () => {
    if (!accessToken || !selectedSheetId || !selectedTabTitle) return;
    setBusySheetOp(true);
    setStatusError(null);
    try {
      const imported = await importLyricsFromSheetTab(
        accessToken,
        selectedSheetId,
        selectedTabTitle
      );
      if (imported.length === 0) {
        setStatusError(`Tab "${selectedTabTitle}" kosong atau belum berisi baris lirik.`);
        return;
      }
      onImportLyricsFromSheet(imported, `${selectedSheetName} (${selectedTabTitle})`);
      showToast(`${imported.length} baris lirik diimpor dari Google Sheets.`);
    } catch (err) {
      if (err instanceof SheetsAuthError) {
        clearWorkspaceAccessToken();
        setAccessToken(null);
        setNeedsReauth(true);
        setStatusError(err.message);
      } else {
        setStatusError(err instanceof Error ? err.message : 'Gagal mengimpor lirik dari Google Sheets.');
      }
    } finally {
      setBusySheetOp(false);
    }
  };

  const requestOverwriteSheet = () => {
    if (!accessToken || !selectedSheetId || !selectedTabTitle) return;
    setConfirmState({
      title: `Perbarui isi tab "${selectedTabTitle}"?`,
      description: `Data lama di rentang A1:C2000 pada spreadsheet "${selectedSheetName || selectedSheetId}" akan diganti dengan ${lyrics.length} baris lirik saat ini.`,
      confirmLabel: 'Ya, Perbarui Sheet',
      onConfirm: async () => {
        const metaTab = sheetTabs.find((t) => /metadata/i.test(t.title))?.title;
        await writeProjectValuesToTabs(
          accessToken,
          selectedSheetId,
          selectedTabTitle,
          settings,
          lyrics,
          metaTab
        );
        showToast(`Lirik berhasil disimpan ulang ke "${selectedSheetName}".`);
      },
    });
  };

  const requestDeleteProject = (proj: SavedCloudProject) => {
    if (!user) return;
    setConfirmState({
      title: `Hapus proyek "${proj.title}"?`,
      description: 'Proyek ini akan dihapus permanen dari penyimpanan Firebase Cloud Anda.',
      confirmLabel: 'Hapus Permanen',
      isDanger: true,
      onConfirm: async () => {
        await deleteCloudProject(user.uid, proj.id);
        if (activeProjectId === proj.id) onActiveProjectChange(null);
        await loadProjects(user.uid);
        showToast(`Proyek "${proj.title}" dihapus.`);
      },
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmState) return;
    setConfirmRunning(true);
    setStatusError(null);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } catch (err) {
      setConfirmState(null);
      if (err instanceof SheetsAuthError) {
        clearWorkspaceAccessToken();
        setAccessToken(null);
        setNeedsReauth(true);
        setStatusError(err.message);
      } else {
        setStatusError(err instanceof Error ? err.message : 'Operasi gagal dijalankan.');
      }
    } finally {
      setConfirmRunning(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Sinkronisasi Cloud dan Google Sheets"
      onClick={(e) => {
        if (e.target === e.currentTarget && !confirmRunning && !confirmState) {
          onClose();
        }
      }}
    >
      <div className="relative flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-modal)] text-[var(--ui-text)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--ui-border)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Cloud className="h-4 w-4 text-[var(--ui-accent)]" aria-hidden="true" />
            <h2 className="text-sm font-semibold">Cloud Projects & Google Sheets</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel cloud"
            className="rounded-lg p-1.5 text-[var(--ui-text-muted)] transition-colors hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {!authReady ? (
            <div className="flex items-center justify-center py-12 text-xs text-[var(--ui-text-muted)]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Memeriksa sesi Google...
            </div>
          ) : !user ? (
            <div className="flex flex-col items-center space-y-4 py-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--ui-accent-soft)] text-[var(--ui-accent)]">
                <Cloud className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold">Hubungkan Akun Google Anda</h3>
                <p className="max-w-sm text-xs leading-relaxed text-[var(--ui-text-muted)]">
                  Masuk untuk menyimpan proyek visualizer & lirik Anda secara pribadi di{' '}
                  <span className="text-[var(--ui-text)]">Firebase Cloud</span> serta
                  menyinkronkan lirik langsung dengan{' '}
                  <span className="text-[var(--ui-text)]">Google Sheets</span>.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void handleSignIn()}
                disabled={isSigningIn}
                className="inline-flex items-center gap-2.5 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800 shadow-sm transition-colors hover:bg-zinc-50 disabled:opacity-60"
              >
                {isSigningIn ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleIcon />}
                <span>Sign in with Google</span>
              </button>

              {statusError ? (
                <p className="max-w-sm text-[11px] text-red-400">{statusError}</p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Signed-in profile bar */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-[var(--ui-text)]">
                    {user.displayName || 'Akun Google'}
                  </p>
                  <p className="truncate text-[11px] text-[var(--ui-text-muted)]">{user.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--ui-border)] px-2.5 py-1.5 text-[11px] text-[var(--ui-text-muted)] transition-colors hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Keluar
                </button>
              </div>

              {/* Tabs */}
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setStatusError(null);
                    setTab('projects');
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors ${
                    tab === 'projects'
                      ? 'bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)]'
                      : 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'
                  }`}
                >
                  <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  Firebase Projects
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStatusError(null);
                    setTab('sheets');
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors ${
                    tab === 'sheets'
                      ? 'bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)]'
                      : 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'
                  }`}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                  Google Sheets
                </button>
              </div>

              {statusError ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-400">
                  <span>{statusError}</span>
                  {needsReauth ? (
                    <button
                      type="button"
                      onClick={() => void handleSignIn()}
                      className="shrink-0 rounded bg-red-500/20 px-2 py-1 font-medium text-red-200 hover:bg-red-500/30"
                    >
                      Hubungkan Ulang
                    </button>
                  ) : null}
                </div>
              ) : null}

              {tab === 'projects' ? (
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={savingProject}
                      onClick={() => void handleSaveNewProject()}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--ui-accent)] px-3 py-2 text-xs font-semibold text-[var(--ui-accent-fg)] transition-colors hover:bg-[var(--ui-accent-hover)] disabled:opacity-60"
                    >
                      {savingProject ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Simpan Proyek Baru
                    </button>
                    {activeProjectId ? (
                      <button
                        type="button"
                        disabled={savingProject}
                        onClick={() => void handleUpdateCurrentProject()}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--ui-accent-ring)] bg-[var(--ui-accent-soft)] px-3 py-2 text-xs font-medium text-[var(--ui-accent-text)] hover:opacity-90 disabled:opacity-60"
                      >
                        <Save className="h-3.5 w-3.5" aria-hidden="true" />
                        Perbarui Aktif
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void loadProjects(user.uid)}
                      aria-label="Muat ulang proyek"
                      className="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] p-2 text-[var(--ui-text-muted)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${loadingProjects ? 'animate-spin' : ''}`} />
                    </button>
                  </div>

                  {loadingProjects ? (
                    <div className="space-y-2 py-2">
                      {[0, 1].map((i) => (
                        <div
                          key={i}
                          className="h-14 animate-pulse rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)]"
                        />
                      ))}
                    </div>
                  ) : projects.length === 0 ? (
                    <div className="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-4 py-7 text-center text-xs text-[var(--ui-text-muted)]">
                      Belum ada proyek tersimpan. Klik <span className="text-[var(--ui-text)]">Simpan Proyek Baru</span> untuk mencadangkan pengaturan & lirik Anda ke Cloud.
                    </div>
                  ) : (
                    <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                      {projects.map((proj) => {
                        const isActive = proj.id === activeProjectId;
                        return (
                          <div
                            key={proj.id}
                            className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 ${
                              isActive
                                ? 'bg-[var(--ui-accent-soft)] ring-1 ring-[var(--ui-accent-ring)]'
                                : 'border border-[var(--ui-border)] bg-[var(--ui-surface)]'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-medium text-[var(--ui-text)]">
                                {proj.title}
                              </p>
                              <p className="truncate text-[10px] text-[var(--ui-text-muted)]">
                                {proj.artist || 'Tanpa Artis'} · {proj.aspectRatio} · {proj.lyricCount} baris lirik
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  const parsedLyrics = parseLrc(proj.lrcText || '');
                                  onLoadProject({
                                    settings: proj.settings,
                                    lyrics: parsedLyrics,
                                    projectId: proj.id,
                                  });
                                  showToast(`Proyek "${proj.title}" dimuat!`);
                                  onClose();
                                }}
                                className="rounded-md border border-[var(--ui-border)] bg-[var(--ui-input)] px-2.5 py-1 text-[11px] font-medium text-[var(--ui-text)] hover:bg-[var(--ui-surface-hover)]"
                              >
                                Muat
                              </button>
                              <button
                                type="button"
                                onClick={() => requestDeleteProject(proj)}
                                aria-label={`Hapus proyek ${proj.title}`}
                                className="rounded-md p-1.5 text-[var(--ui-text-muted)] hover:bg-red-500/15 hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : !accessToken ? (
                <div className="flex flex-col items-center space-y-3 rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] px-4 py-6 text-center">
                  <FileSpreadsheet className="h-7 w-7 text-[var(--ui-accent)]" aria-hidden="true" />
                  <p className="text-xs text-[var(--ui-text-muted)]">
                    Untuk membaca dan menulis ke Google Sheets, izinkan akses sementara dengan masuk ulang.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleSignIn()}
                    disabled={isSigningIn}
                    className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
                  >
                    <GoogleIcon />
                    <span>Hubungkan Google Sheets</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Create new Google Sheet */}
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] p-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[var(--ui-text)]">Buat Spreadsheet Baru</p>
                      <p className="text-[10px] text-[var(--ui-text-muted)]">
                        Ekspor {lyrics.length} baris lirik & metadata "{settings.songTitle}" ke Drive.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busySheetOp}
                      onClick={() => void handleCreateSpreadsheet()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--ui-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--ui-accent-fg)] hover:bg-[var(--ui-accent-hover)] disabled:opacity-60"
                    >
                      {busySheetOp ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Buat Sheet
                    </button>
                  </div>

                  {lastCreatedSheetUrl ? (
                    <a
                      href={lastCreatedSheetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--ui-accent-text)] hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      Buka spreadsheet yang baru dibuat
                    </a>
                  ) : null}

                  {/* Existing Spreadsheet Picker */}
                  <div className="space-y-2.5 border-t border-[var(--ui-border)] pt-3.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="gsheet-select" className="text-[11px] font-medium text-[var(--ui-text-muted)]">
                        Pilih Google Sheet dari Drive
                      </label>
                      <button
                        type="button"
                        onClick={() => void loadSpreadsheets(accessToken)}
                        aria-label="Muat ulang daftar spreadsheet"
                        className="text-[11px] text-[var(--ui-accent-text)] hover:underline"
                      >
                        Muat ulang
                      </button>
                    </div>

                    {loadingSheets ? (
                      <div className="h-9 animate-pulse rounded-lg bg-[var(--ui-surface)]" />
                    ) : spreadsheets.length === 0 ? (
                      <p className="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-3 text-[11px] text-[var(--ui-text-muted)]">
                        Tidak ada file Google Sheets ditemukan di Google Drive Anda.
                      </p>
                    ) : (
                      <select
                        id="gsheet-select"
                        value={selectedSheetId}
                        onChange={(e) => void handleSelectSpreadsheet(e.target.value)}
                        className="w-full rounded-lg border border-[var(--ui-border)] bg-[var(--ui-input)] px-3 py-2 text-xs text-[var(--ui-text)] focus:outline-none focus:ring-2 focus:ring-[var(--ui-accent-ring)]"
                      >
                        <option value="">-- Pilih spreadsheet --</option>
                        {spreadsheets.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    )}

                    {sheetTabs.length > 0 ? (
                      <div className="space-y-2">
                        <label htmlFor="gsheet-tab-select" className="block text-[11px] text-[var(--ui-text-muted)]">
                          Tab Worksheet
                        </label>
                        <select
                          id="gsheet-tab-select"
                          value={selectedTabTitle}
                          onChange={(e) => setSelectedTabTitle(e.target.value)}
                          className="w-full rounded-lg border border-[var(--ui-border)] bg-[var(--ui-input)] px-3 py-2 text-xs text-[var(--ui-text)] focus:outline-none focus:ring-2 focus:ring-[var(--ui-accent-ring)]"
                        >
                          {sheetTabs.map((t) => (
                            <option key={t.sheetId} value={t.title}>
                              {t.title}
                            </option>
                          ))}
                        </select>

                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            disabled={busySheetOp || !selectedTabTitle}
                            onClick={() => void handleImportFromSheet()}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-2 text-xs font-medium text-[var(--ui-text)] hover:bg-[var(--ui-surface-hover)] disabled:opacity-50"
                          >
                            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            Import Lirik
                          </button>
                          <button
                            type="button"
                            disabled={busySheetOp || !selectedTabTitle}
                            onClick={requestOverwriteSheet}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--ui-accent-ring)] bg-[var(--ui-accent-soft)] px-3 py-2 text-xs font-medium text-[var(--ui-accent-text)] hover:opacity-90 disabled:opacity-50"
                          >
                            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                            Perbarui Sheet
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Explicit confirmation overlay for overwriting Google Sheets or deleting Firestore projects */}
        {confirmState ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/75 p-4">
            <div className="w-full max-w-sm space-y-3 rounded-xl border border-[var(--ui-border)] bg-[var(--ui-modal)] p-4 shadow-2xl">
              <h3 className="text-sm font-semibold text-[var(--ui-text)]">{confirmState.title}</h3>
              <p className="text-xs leading-relaxed text-[var(--ui-text-muted)]">
                {confirmState.description}
              </p>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={confirmRunning}
                  onClick={() => setConfirmState(null)}
                  className="rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-1.5 text-xs text-[var(--ui-text)] hover:bg-[var(--ui-surface-hover)]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={confirmRunning}
                  onClick={() => void executeConfirmedAction()}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    confirmState.isDanger
                      ? 'bg-red-600 text-white hover:bg-red-500'
                      : 'bg-[var(--ui-accent)] text-[var(--ui-accent-fg)] hover:bg-[var(--ui-accent-hover)]'
                  }`}
                >
                  {confirmRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  {confirmState.confirmLabel}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
