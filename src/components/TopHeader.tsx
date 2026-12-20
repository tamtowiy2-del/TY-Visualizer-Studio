import { useRef } from 'react';
import {
  AudioWaveform,
  Cloud,
  FileAudio,
  FileText,
  Film,
  Maximize2,
  Minimize2,
  Monitor,
  Palette,
  Smartphone,
  Square,
} from 'lucide-react';
import type { AspectRatio } from '../types/studio';
import { APP_NAME } from '../utils/presets';

interface TopHeaderProps {
  aspectRatio: AspectRatio;
  onAspectRatioChange: (ratio: AspectRatio) => void;
  onImportAudio: (file: File) => void;
  onImportLyrics: (file: File) => void;
  onOpenTheme: () => void;
  themeSwatch: string;
  onOpenCloud: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenExport: () => void;
  isRecording: boolean;
}

const ASPECT_OPTIONS: Array<{
  value: AspectRatio;
  label: string;
  title: string;
  icon: typeof Monitor;
}> = [
  { value: '16:9', label: '16:9', title: '16:9 YouTube', icon: Monitor },
  { value: '9:16', label: '9:16', title: '9:16 TikTok / Reels', icon: Smartphone },
  { value: '1:1', label: '1:1', title: '1:1 Feed', icon: Square },
];

export function TopHeader({
  aspectRatio,
  onAspectRatioChange,
  onImportAudio,
  onImportLyrics,
  onOpenTheme,
  themeSwatch,
  onOpenCloud,
  isFullscreen,
  onToggleFullscreen,
  onOpenExport,
  isRecording,
}: TopHeaderProps) {
  const audioInputRef = useRef<HTMLInputElement>(null);
  const lyricsInputRef = useRef<HTMLInputElement>(null);

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--ui-border)] bg-[var(--ui-header)] px-4 lg:px-5">
      {/* Brand mark */}
      <div className="flex min-w-0 shrink-0 items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--ui-accent-soft)] text-[var(--ui-accent)] ring-1 ring-[var(--ui-accent-ring)]">
          <AudioWaveform className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="whitespace-nowrap text-sm font-semibold tracking-tight text-[var(--ui-text)] sm:text-[15px]">
          {APP_NAME}
        </span>
      </div>

      {/* Studio toolbar actions */}
      <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto sm:gap-2">
        <input
          ref={audioInputRef}
          type="file"
          accept=".mp3,.wav,.m4a,.ogg,.flac,.webm,audio/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportAudio(file);
            e.target.value = '';
          }}
        />
        <input
          ref={lyricsInputRef}
          type="file"
          accept=".lrc,.txt,text/plain"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportLyrics(file);
            e.target.value = '';
          }}
        />

        <button
          type="button"
          onClick={() => audioInputRef.current?.click()}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ui-text)] transition-colors hover:bg-[var(--ui-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)]"
        >
          <FileAudio className="h-3.5 w-3.5 text-[var(--ui-accent)]" aria-hidden="true" />
          <span className="hidden sm:inline">Import Audio</span>
          <span className="sm:hidden">Audio</span>
        </button>

        <button
          type="button"
          onClick={() => lyricsInputRef.current?.click()}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ui-text)] transition-colors hover:bg-[var(--ui-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)]"
        >
          <FileText className="h-3.5 w-3.5 text-[var(--ui-text-muted)]" aria-hidden="true" />
          <span className="hidden md:inline">Import Lirik</span>
          <span className="md:hidden">Lirik</span>
        </button>

        {/* Aspect Ratio Selector */}
        <div
          role="group"
          aria-label="Rasio aspek kanvas"
          className="hidden shrink-0 items-center gap-0.5 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] p-0.5 md:flex"
        >
          {ASPECT_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = aspectRatio === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                title={opt.title}
                aria-label={opt.title}
                aria-pressed={active}
                onClick={() => onAspectRatioChange(opt.value)}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)] ${
                  active
                    ? 'bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)] ring-1 ring-[var(--ui-accent-ring)]'
                    : 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'
                }`}
              >
                <Icon className="h-3 w-3" aria-hidden="true" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* Cloud & Google Sheets Button */}
        <button
          type="button"
          onClick={onOpenCloud}
          title="Firebase Cloud & Google Sheets"
          aria-label="Sinkronisasi Cloud dan Google Sheets"
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ui-text)] transition-colors hover:bg-[var(--ui-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)]"
        >
          <Cloud className="h-3.5 w-3.5 text-[var(--ui-accent)]" aria-hidden="true" />
          <span className="hidden lg:inline">Cloud</span>
        </button>

        {/* Theme Button */}
        <button
          type="button"
          onClick={onOpenTheme}
          title="Pengaturan tema & warna"
          aria-label="Pengaturan tema aplikasi"
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ui-text)] transition-colors hover:bg-[var(--ui-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)]"
        >
          <Palette className="h-3.5 w-3.5 text-[var(--ui-accent)]" aria-hidden="true" />
          <span className="hidden lg:inline">Tema</span>
          <span
            className="h-2.5 w-2.5 rounded-full border border-white/30"
            style={{ backgroundColor: themeSwatch }}
            aria-hidden="true"
          />
        </button>

        {/* Fullscreen Toggle Button */}
        <button
          type="button"
          data-fullscreen-toggle="true"
          onClick={onToggleFullscreen}
          title={isFullscreen ? 'Keluar layar penuh' : 'Mode layar penuh'}
          aria-label={isFullscreen ? 'Keluar dari layar penuh' : 'Masuk ke layar penuh'}
          aria-pressed={isFullscreen}
          className="inline-flex shrink-0 items-center justify-center rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] p-1.5 text-[var(--ui-text)] transition-colors hover:bg-[var(--ui-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)]"
        >
          {isFullscreen ? (
            <Minimize2 className="h-3.5 w-3.5 text-[var(--ui-accent)]" aria-hidden="true" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5 text-[var(--ui-accent)]" aria-hidden="true" />
          )}
        </button>

        {/* Primary Export CTA */}
        <button
          type="button"
          onClick={onOpenExport}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--ui-accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--ui-accent-fg)] transition-colors hover:bg-[var(--ui-accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)]"
        >
          <Film className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isRecording ? 'Merekam...' : 'Export Video'}</span>
        </button>
      </div>
    </header>
  );
}
