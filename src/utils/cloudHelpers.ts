import type { AspectRatio, VisualizerSettings } from '../types/studio';

const MAX_TITLE_LEN = 140;
const MAX_ARTIST_LEN = 120;
const MAX_WATERMARK_LEN = 80;
const MAX_SETTINGS_KEYS = 80;
const VALID_ASPECT_RATIOS: ReadonlySet<string> = new Set(['16:9', '9:16', '1:1']);

export interface TimestampLike {
  toMillis?: () => number;
  seconds?: number;
}

export interface SortableCloudProject {
  id: string;
  createdAt?: TimestampLike | null;
  updatedAt?: TimestampLike | null;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Normalizes a VisualizerSettings snapshot so it strictly satisfies Firestore
 * validation rules (no undefined values, safe string lengths, valid aspectRatio
 * and mode, bounded key count).
 */
export function sanitizeSettingsForCloud(settings: VisualizerSettings): VisualizerSettings {
  const cleaned = stripUndefinedDeep(settings) as unknown as Record<string, unknown>;
  const safeRatio = VALID_ASPECT_RATIOS.has(String(cleaned.aspectRatio))
    ? (String(cleaned.aspectRatio) as AspectRatio)
    : '16:9';
  const safeMode =
    typeof cleaned.mode === 'string' && cleaned.mode.trim()
      ? cleaned.mode.trim().slice(0, 40)
      : 'radial';
  const safeParticles = Array.isArray(cleaned.particleTypes)
    ? cleaned.particleTypes.filter((p): p is string => typeof p === 'string')
    : [];

  cleaned.songTitle = (typeof cleaned.songTitle === 'string' ? cleaned.songTitle : '').slice(
    0,
    MAX_TITLE_LEN
  );
  cleaned.artistName = (typeof cleaned.artistName === 'string' ? cleaned.artistName : '').slice(
    0,
    MAX_ARTIST_LEN
  );
  cleaned.watermark = (typeof cleaned.watermark === 'string' ? cleaned.watermark : '').slice(
    0,
    MAX_WATERMARK_LEN
  );
  cleaned.aspectRatio = safeRatio;
  cleaned.mode = safeMode;
  cleaned.particleTypes = safeParticles;

  const entries = Object.entries(cleaned);
  if (entries.length > MAX_SETTINGS_KEYS) {
    return Object.fromEntries(entries.slice(0, MAX_SETTINGS_KEYS)) as unknown as VisualizerSettings;
  }
  return cleaned as unknown as VisualizerSettings;
}

function getTimestampMillis(ts: TimestampLike | null | undefined): number {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

export function sortProjectsByUpdatedDesc<T extends SortableCloudProject>(projects: T[]): T[] {
  return [...projects].sort((a, b) => {
    const diff =
      getTimestampMillis(b.updatedAt ?? b.createdAt) -
      getTimestampMillis(a.updatedAt ?? a.createdAt);
    if (diff !== 0) return diff;
    return (b.id || '').localeCompare(a.id || '');
  });
}

export function isMissingFirestoreIndexError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  const message = 'message' in err ? String((err as { message?: unknown }).message) : '';
  return code === 'failed-precondition' || /requires an index/i.test(message);
}

export function escapeSheetTitleForA1(sheetTitle: string): string {
  return `'${sheetTitle.replace(/'/g, "''")}'`;
}
