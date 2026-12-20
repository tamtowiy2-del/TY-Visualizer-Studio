import { useState, type RefObject } from 'react';
import {
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Upload,
  Volume2,
  VolumeX,
  Music2,
  Monitor,
  Smartphone,
  Square,
} from 'lucide-react';
import type { AspectRatio, AudioSourceInfo, ExportResolution } from '../types/studio';
import { formatTime, getExportDimensions, getPreviewAspectCss } from '../utils/studioMath';

interface PreviewStageProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  aspectRatio: AspectRatio;
  onAspectRatioChange: (ratio: AspectRatio) => void;
  exportResolution: ExportResolution;
  fps: number;
  audioSource: AudioSourceInfo;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  isRecording: boolean;
  onTogglePlay: () => void;
  onSkip: (deltaSeconds: number) => void;
  onSeek: (timeSeconds: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onDropAudioFile: (file: File) => void;
}

export function PreviewStage({
  canvasRef,
  aspectRatio,
  onAspectRatioChange,
  exportResolution,
  fps,
  audioSource,
  isPlaying,
  currentTime,
  duration,
  volume,
  isMuted,
  isRecording,
  onTogglePlay,
  onSkip,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onDropAudioFile,
}: PreviewStageProps) {
  const [isDragging, setIsDragging] = useState(false);
  const dims = getExportDimensions(aspectRatio, exportResolution);

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onDropAudioFile(file);
    }
  };

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ui-bg)]">
      {/* Subtle canvas viewport stage */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden p-3 sm:px-5 sm:py-4"
      >
        {/* Top quiet readout */}
        <div className="mb-2 flex w-full max-w-6xl items-center justify-between gap-4 text-[11px] text-[var(--ui-text-muted)]">
          <div className="flex min-w-0 items-center gap-2 truncate">
            <Music2 className="h-3.5 w-3.5 shrink-0 text-[var(--ui-accent)]" aria-hidden="true" />
            <span className="truncate font-medium text-[var(--ui-text-secondary)]">
              {audioSource.type === 'none'
                ? 'Belum ada audio — klik Import Audio atau seret file MP3/WAV/M4A'
                : audioSource.name}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2 font-mono tabular-nums text-[var(--ui-text-muted)]">
            <span>{aspectRatio}</span>
            <span aria-hidden="true" className="opacity-50">·</span>
            <span>{dims.width}×{dims.height}</span>
            <span aria-hidden="true" className="opacity-50">·</span>
            <span>{fps > 0 ? fps : 60} FPS</span>
            {isRecording ? (
              <>
                <span aria-hidden="true" className="opacity-50">·</span>
                <span className="font-sans font-semibold text-red-500">REC</span>
              </>
            ) : null}
          </div>
        </div>

        {/* Interactive canvas frame */}
        <div className="relative flex min-h-0 w-full max-w-6xl flex-1 items-center justify-center">
          <div
            style={{ aspectRatio: getPreviewAspectCss(aspectRatio) }}
            className={`relative max-h-full max-w-full overflow-hidden rounded-xl bg-black shadow-2xl shadow-black/45 ring-1 transition-all duration-200 ${
              isDragging ? 'ring-2 ring-[var(--ui-accent)]' : 'ring-[var(--ui-border-strong)]'
            } ${aspectRatio === '9:16' ? 'h-full w-auto' : aspectRatio === '1:1' ? 'h-full w-auto' : 'h-auto w-full'}`}
          >
            <canvas
              ref={canvasRef}
              data-testid="visualizer-canvas"
              data-aspect={aspectRatio}
              data-playing={isPlaying ? 'true' : 'false'}
              className="block h-full w-full"
            />

            {/* Drag & Drop audio overlay */}
            {isDragging ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/80 backdrop-blur-sm">
                <Upload className="h-8 w-8 text-[var(--ui-accent)]" aria-hidden="true" />
                <p className="text-sm font-medium text-white">
                  Lepaskan file audio di sini (.mp3, .wav, .m4a, .ogg)
                </p>
              </div>
            ) : null}
          </div>
        </div>

        {/* Compact mobile aspect ratio switch */}
        <div className="mt-3 flex items-center gap-1 md:hidden">
          {(
            [
              { value: '16:9', icon: Monitor },
              { value: '9:16', icon: Smartphone },
              { value: '1:1', icon: Square },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = aspectRatio === item.value;
            return (
              <button
                key={item.value}
                type="button"
                aria-label={`Rasio ${item.value}`}
                onClick={() => onAspectRatioChange(item.value)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium ${
                  active
                    ? 'bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)] ring-1 ring-[var(--ui-accent-ring)]'
                    : 'text-[var(--ui-text-muted)]'
                }`}
              >
                <Icon className="h-3 w-3" aria-hidden="true" />
                {item.value}
              </button>
            );
          })}
        </div>
      </div>

      {/* Transport & Timeline Control Bar */}
      <div className="shrink-0 border-t border-[var(--ui-border)] bg-[var(--ui-transport)] px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-5xl flex-col gap-2.5">
          {/* Timeline scrubber */}
          <div className="flex items-center gap-3">
            <span className="w-10 shrink-0 font-mono text-[11px] tabular-nums text-[var(--ui-text-secondary)]">
              {formatTime(currentTime)}
            </span>
            <input
              type="range"
              aria-label="Timeline lagu"
              disabled={duration <= 0}
              min={0}
              max={duration > 0 ? duration : 1}
              step={0.1}
              value={duration > 0 ? Math.min(currentTime, duration) : 0}
              onChange={(e) => onSeek(Number(e.target.value))}
              className="timeline-scrubber flex-1 disabled:opacity-45"
            />
            <span className="w-10 shrink-0 text-right font-mono text-[11px] tabular-nums text-[var(--ui-text-muted)]">
              {formatTime(duration)}
            </span>
          </div>

          {/* Playback buttons */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSkip(-5)}
                aria-label="Mundur 5 detik"
                title="Mundur 5 detik"
                disabled={audioSource.type === 'none'}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ui-text-muted)] transition-colors hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)] disabled:opacity-40"
              >
                <SkipBack className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Jeda audio' : 'Putar audio'}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--ui-accent)] text-[var(--ui-accent-fg)] transition-colors hover:bg-[var(--ui-accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)]"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4 translate-x-[1px] fill-current" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={() => onSkip(5)}
                aria-label="Maju 5 detik"
                title="Maju 5 detik"
                disabled={audioSource.type === 'none'}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ui-text-muted)] transition-colors hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)] disabled:opacity-40"
              >
                <SkipForward className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Volume */}
            <div className="hidden items-center gap-2 sm:flex">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Nyalakan suara' : 'Bisukan suara'}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ui-text-muted)] transition-colors hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              <input
                type="range"
                aria-label="Volume audio"
                min={0}
                max={1}
                step={0.01}
                value={isMuted ? 0 : volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="studio-slider w-24"
              />
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
