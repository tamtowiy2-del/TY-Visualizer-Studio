import type { AspectRatio, ExportResolution } from '../types/studio';

export interface CanvasDimensions {
  width: number;
  height: number;
}

export function getExportDimensions(
  aspectRatio: AspectRatio,
  resolution: ExportResolution
): CanvasDimensions {
  const shortSide =
    resolution === '4k'
      ? 2160
      : resolution === '2k'
        ? 1440
        : resolution === '1080p'
          ? 1080
          : 720;
  const longSide =
    resolution === '4k'
      ? 3840
      : resolution === '2k'
        ? 2560
        : resolution === '1080p'
          ? 1920
          : 1280;

  switch (aspectRatio) {
    case '9:16':
      return { width: shortSide, height: longSide };
    case '1:1':
      return { width: shortSide, height: shortSide };
    case '16:9':
    default:
      return { width: longSide, height: shortSide };
  }
}

export function getExportBitrate(resolution: ExportResolution): number {
  switch (resolution) {
    case '4k':
      return 18_000_000;
    case '2k':
      return 10_000_000;
    case '1080p':
      return 6_000_000;
    case '720p':
    default:
      return 3_200_000;
  }
}

export function getPreviewAspectCss(aspectRatio: AspectRatio): string {
  switch (aspectRatio) {
    case '9:16':
      return '9 / 16';
    case '1:1':
      return '1 / 1';
    case '16:9':
    default:
      return '16 / 9';
  }
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function computeBassEnergy(
  frequencyData: Uint8Array,
  sensitivity: number
): number {
  if (frequencyData.length === 0) return 0;
  const bassBins = Math.max(4, Math.floor(frequencyData.length * 0.14));
  let sum = 0;
  for (let i = 0; i < bassBins; i++) {
    sum += frequencyData[i];
  }
  const normalized = sum / (bassBins * 255);
  return clamp(normalized * sensitivity, 0, 1.35);
}

export function computeTrebleEnergy(
  frequencyData: Uint8Array,
  sensitivity: number
): number {
  if (frequencyData.length === 0) return 0;
  const start = Math.floor(frequencyData.length * 0.55);
  let sum = 0;
  let count = 0;
  for (let i = start; i < frequencyData.length; i++) {
    sum += frequencyData[i];
    count++;
  }
  if (count === 0) return 0;
  const normalized = sum / (count * 255);
  return clamp(normalized * sensitivity, 0, 1.35);
}

/**
 * Estimates vocal presence energy from mid-range FFT bins (~300Hz–3.4kHz)
 * so lyric glow and active-word highlights respond crisply to singing.
 */
export function computeVocalEnergy(
  frequencyData: Uint8Array,
  sensitivity = 1.0
): number {
  if (frequencyData.length === 0) return 0;
  const start = Math.max(1, Math.floor(frequencyData.length * 0.08));
  const end = Math.max(start + 2, Math.floor(frequencyData.length * 0.48));
  let sum = 0;
  let peak = 0;
  let count = 0;
  for (let i = start; i < end && i < frequencyData.length; i++) {
    const v = frequencyData[i];
    sum += v;
    if (v > peak) peak = v;
    count++;
  }
  if (count === 0) return 0;
  const avgNorm = sum / (count * 255);
  const peakNorm = peak / 255;
  // Blend average + transient peak so consonant attacks register instantly
  const blended = avgNorm * 0.55 + peakNorm * 0.45;
  return clamp(blended * sensitivity, 0, 1.35);
}

export function computePulseScale(
  bassEnergy: number,
  enabled: boolean,
  strength: number
): number {
  if (!enabled || strength <= 0) return 1;
  const shaped = Math.pow(clamp(bassEnergy, 0, 1), 1.45);
  return 1 + shaped * strength;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const cleaned = hex.replace('#', '').trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num) || full.length !== 6) {
    return { r: 217, g: 119, b: 6 };
  }
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

export function interpolateHex(hexA: string, hexB: string, t: number): string {
  const u = clamp(t, 0, 1);
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const r = Math.round(a.r + (b.r - a.r) * u);
  const g = Math.round(a.g + (b.g - a.g) * u);
  const bl = Math.round(a.b + (b.b - a.b) * u);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}

export function samplePaletteColor(
  t: number,
  scheme: 'solid' | 'gradient2' | 'gradient3' | 'rainbow',
  color1: string,
  color2: string,
  color3: string
): string {
  const u = clamp(t, 0, 1);
  if (scheme === 'solid') return color1;
  if (scheme === 'gradient2') return interpolateHex(color1, color2, u);
  if (scheme === 'gradient3') {
    return u < 0.5
      ? interpolateHex(color1, color2, u * 2)
      : interpolateHex(color2, color3, (u - 0.5) * 2);
  }
  const hue = Math.round(u * 320);
  return `hsl(${hue}, 88%, 62%)`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface RecorderFormatSelection {
  mimeType: string | undefined;
  isNativeMp4: boolean;
}

export function selectBestRecorderMime(
  isTypeSupported: (mime: string) => boolean
): RecorderFormatSelection {
  const mp4Candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1.4D401F,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a',
  ];
  const nativeMp4 = mp4Candidates.find((type) => isTypeSupported(type));
  if (nativeMp4) {
    return { mimeType: nativeMp4, isNativeMp4: true };
  }

  const webmCandidates = [
    'video/webm',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
  ];
  const webm = webmCandidates.find((type) => isTypeSupported(type));
  return { mimeType: webm, isNativeMp4: false };
}

export function buildExportFilename(
  songTitle: string,
  resolution: ExportResolution,
  ext: 'mp4' | 'webm' = 'mp4'
): string {
  const safeBase = (songTitle || 'ty-visualizer-studio')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${safeBase || 'ty-visualizer-studio'}-${resolution}.${ext}`;
}
