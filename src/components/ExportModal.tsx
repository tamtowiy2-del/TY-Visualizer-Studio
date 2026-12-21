import { useEffect } from 'react';
import { CheckCircle2, Download, Film, Loader2, Square, X } from 'lucide-react';
import type { AspectRatio, ExportFps, ExportResolution } from '../types/studio';
import { formatTime, getExportDimensions } from '../utils/studioMath';
import { SegmentedControl } from './StudioPrimitives';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  aspectRatio: AspectRatio;
  resolution: ExportResolution;
  fps: ExportFps;
  onResolutionChange: (res: ExportResolution) => void;
  onFpsChange: (fps: ExportFps) => void;
  isRecording: boolean;
  isConverting: boolean;
  recordingSeconds: number;
  targetDurationSeconds: number;
  recordedUrl: string | null;
  recordedFilename: string;
  autoDownloaded: boolean;
  hasAudio: boolean;
  error: string | null;
  onStartExport: () => void;
  onStopEarly: () => void;
  onCancelExport: () => void;
}

const RES_OPTIONS: Array<{ value: ExportResolution; label: string }> = [
  { value: '720p', label: '720p HD' },
  { value: '1080p', label: '1080p' },
  { value: '2k', label: '2K QHD' },
  { value: '4k', label: '4K UHD' },
];

export function ExportModal({
  open,
  onClose,
  aspectRatio,
  resolution,
  fps,
  onResolutionChange,
  onFpsChange,
  isRecording,
  isConverting,
  recordingSeconds,
  targetDurationSeconds,
  recordedUrl,
  recordedFilename,
  autoDownloaded,
  hasAudio,
  error,
  onStartExport,
  onStopEarly,
  onCancelExport,
}: ExportModalProps) {
  const isBusy = isRecording || isConverting;

  useEffect(() => {
    if (!open || isBusy) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isBusy, onClose]);

  if (!open) return null;

  const dims = getExportDimensions(aspectRatio, resolution);
  const safeTarget = Math.max(1, targetDurationSeconds);
  const progressPct = isRecording
    ? Math.min(99, Math.round((recordingSeconds / safeTarget) * 100))
    : isConverting
      ? 92
      : recordedUrl
        ? 100
        : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--ui-border-strong)] bg-[var(--ui-modal)] p-5 text-[var(--ui-text)] shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="export-modal-title"
              className="text-base font-semibold text-[var(--ui-text)]"
            >
              Export Video (MP4)
            </h2>
            <p className="mt-1 text-xs text-[var(--ui-text-muted)]">
              Otomatis merekam dari awal sampai lagu selesai, lalu mengunduh file MP4 universal (H.264 &amp; AAC).
            </p>
          </div>
          <button
            type="button"
            disabled={isConverting}
            onClick={isRecording ? onCancelExport : onClose}
            aria-label="Tutup panel export"
            className="rounded-lg p-1.5 text-[var(--ui-text-muted)] transition-colors hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)] disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="space-y-2">
            <span className="block text-xs font-medium text-[var(--ui-text-secondary)]">
              Resolusi Video
            </span>
            <div
              role="group"
              aria-label="Resolusi export video"
              className="grid grid-cols-4 gap-1 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] p-1"
            >
              {RES_OPTIONS.map((opt) => {
                const active = resolution === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isBusy}
                    aria-pressed={active}
                    onClick={() => onResolutionChange(opt.value)}
                    className={`rounded-md px-1.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)] disabled:opacity-50 ${
                      active
                        ? 'bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)] shadow-sm ring-1 ring-[var(--ui-accent-ring)]'
                        : 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-[var(--ui-text-secondary)]">
              Frame Rate
            </span>
            <SegmentedControl<string>
              ariaLabel="Frame rate export video"
              value={String(fps)}
              onChange={(val) => {
                if (!isBusy) onFpsChange(Number(val) as ExportFps);
              }}
              options={[
                { value: '30', label: '30 FPS' },
                { value: '60', label: '60 FPS' },
              ]}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-2.5 text-xs text-[var(--ui-text-muted)]">
            <span>Output ({aspectRatio})</span>
            <span className="font-mono tabular-nums text-[var(--ui-text)]">
              {dims.width} × {dims.height} · {fps} FPS · MP4
            </span>
          </div>

          {!hasAudio && !isBusy ? (
            <p className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-400">
              Belum ada file audio yang dimuat. Klik <strong>Import Audio</strong> di bagian atas terlebih dahulu sebelum mengekspor video.
            </p>
          ) : null}

          {resolution === '2k' || resolution === '4k' ? (
            <p className="rounded-lg border border-[var(--ui-accent-ring)]/40 bg-[var(--ui-accent-soft)] px-3 py-2 text-[11px] text-[var(--ui-text-secondary)]">
              Resolusi {resolution.toUpperCase()} menghasilkan detail sangat tajam dan membutuhkan waktu konversi lebih lama tergantung perangkat Anda.
            </p>
          ) : null}

          {isRecording ? (
            <div className="space-y-2.5 rounded-lg border border-[var(--ui-accent-ring)] bg-[var(--ui-accent-soft)] px-3.5 py-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2 font-medium text-[var(--ui-accent-text)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--ui-accent)]" aria-hidden="true" />
                  Merekam otomatis... ({progressPct}%)
                </span>
                <span className="font-mono tabular-nums text-[var(--ui-text)]">
                  {formatTime(recordingSeconds)} / {formatTime(safeTarget)}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-black/25">
                <div
                  className="h-full rounded-full bg-[var(--ui-accent)] transition-all duration-300"
                  style={{ width: `${Math.max(4, progressPct)}%` }}
                />
              </div>
              <p className="text-[11px] text-[var(--ui-text-secondary)]">
                Jangan tutup tab ini — video akan berhenti, dikonversi, dan terunduh otomatis saat selesai.
              </p>
            </div>
          ) : null}

          {isConverting ? (
            <div className="space-y-2.5 rounded-lg border border-[var(--ui-accent-ring)] bg-[var(--ui-accent-soft)] px-3.5 py-3">
              <div className="flex items-center gap-2.5">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--ui-accent)]" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[var(--ui-accent-text)]">
                    Memproses &amp; mengonversi ke MP4 universal...
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--ui-text-secondary)]">
                    File akan terunduh otomatis begitu proses encoding H.264 &amp; AAC selesai.
                  </p>
                </div>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-black/25">
                <div className="h-full w-11/12 animate-pulse rounded-full bg-[var(--ui-accent)]" />
              </div>
            </div>
          ) : null}

          {error ? (
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2.5 text-xs text-red-400">
              {error}
            </div>
          ) : null}

          {recordedUrl && !isRecording && !isConverting ? (
            <div className="space-y-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-3">
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-500">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {autoDownloaded
                    ? 'Video MP4 selesai dan telah diunduh otomatis.'
                    : 'Video MP4 selesai dan siap diunduh.'}
                </span>
              </div>
              <a
                href={recordedUrl}
                download={recordedFilename}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 truncate">Download Ulang ({recordedFilename})</span>
              </a>
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            {isRecording ? (
              <>
                <button
                  type="button"
                  onClick={onCancelExport}
                  className="rounded-lg px-3.5 py-2 text-xs font-medium text-[var(--ui-text-secondary)] transition-colors hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={onStopEarly}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ui-accent)] px-4 py-2 text-xs font-semibold text-[var(--ui-accent-fg)] transition-colors hover:bg-[var(--ui-accent-hover)]"
                >
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Stop &amp; Simpan Lebih Awal
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isConverting}
                  onClick={onClose}
                  className="rounded-lg px-3.5 py-2 text-xs font-medium text-[var(--ui-text-secondary)] transition-colors hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)] disabled:opacity-40"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={isConverting || !hasAudio}
                  onClick={onStartExport}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ui-accent)] px-4 py-2 text-xs font-semibold text-[var(--ui-accent-fg)] transition-colors hover:bg-[var(--ui-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Film className="h-3.5 w-3.5" aria-hidden="true" />
                  {isConverting ? 'Mengonversi...' : 'Export & Download MP4'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
