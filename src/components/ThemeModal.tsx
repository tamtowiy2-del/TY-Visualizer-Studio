import { useEffect } from 'react';
import { Check, Moon, Sun, X } from 'lucide-react';
import type { ThemeId, ThemeMode } from '../types/studio';
import { getThemesByMode } from '../utils/themes';
import { SegmentedControl } from './StudioPrimitives';

interface ThemeModalProps {
  open: boolean;
  onClose: () => void;
  themeMode: ThemeMode;
  themeId: ThemeId;
  onModeChange: (mode: ThemeMode) => void;
  onThemeSelect: (id: ThemeId) => void;
}

export function ThemeModal({
  open,
  onClose,
  themeMode,
  themeId,
  onModeChange,
  onThemeSelect,
}: ThemeModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const themes = getThemesByMode(themeMode);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="theme-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--ui-border-strong)] bg-[var(--ui-modal)] p-5 text-[var(--ui-text)] shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="theme-modal-title"
              className="text-base font-semibold text-[var(--ui-text)]"
            >
              Tema Aplikasi
            </h2>
            <p className="mt-1 text-xs text-[var(--ui-text-muted)]">
              Pilih Mode Gelap atau Mode Terang dengan 6 palet warna studio untuk masing-masing mode.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan tema"
            className="rounded-lg p-1.5 text-[var(--ui-text-muted)] transition-colors hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="space-y-2">
            <span className="block text-xs font-medium text-[var(--ui-text-secondary)]">
              Mode Tampilan
            </span>
            <SegmentedControl<ThemeMode>
              ariaLabel="Mode tema aplikasi"
              value={themeMode}
              onChange={onModeChange}
              options={[
                {
                  value: 'dark',
                  label: 'Mode Gelap',
                  icon: <Moon className="h-3.5 w-3.5" aria-hidden="true" />,
                },
                {
                  value: 'light',
                  label: 'Mode Terang',
                  icon: <Sun className="h-3.5 w-3.5" aria-hidden="true" />,
                },
              ]}
            />
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-[var(--ui-text-secondary)]">
              Palet Warna ({themeMode === 'dark' ? 'Gelap' : 'Terang'} · {themes.length} pilihan)
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              {themes.map((theme) => {
                const active = theme.id === themeId;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onThemeSelect(theme.id)}
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)] ${
                      active
                        ? 'border-[var(--ui-accent)] bg-[var(--ui-accent-soft)]'
                        : 'border-[var(--ui-border)] bg-[var(--ui-surface)] hover:bg-[var(--ui-surface-hover)]'
                    }`}
                  >
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/20 shadow-sm"
                      style={{
                        background: `linear-gradient(135deg, ${theme.swatch} 55%, ${theme.vars['--ui-bg']} 100%)`,
                      }}
                    >
                      {active ? (
                        <Check className="h-3.5 w-3.5 text-white drop-shadow" aria-hidden="true" />
                      ) : null}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium text-[var(--ui-text)]">
                        {theme.name}
                      </span>
                      <span className="block font-mono text-[10px] uppercase text-[var(--ui-text-muted)]">
                        {theme.swatch}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-[var(--ui-accent)] px-4 py-2 text-xs font-semibold text-[var(--ui-accent-fg)] transition-colors hover:bg-[var(--ui-accent-hover)]"
            >
              Selesai
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
