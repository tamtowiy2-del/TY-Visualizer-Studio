import { useEffect, useState } from 'react';
import {
  Crosshair,
  Download,
  Loader2,
  Mic,
  Minus,
  Play,
  Plus,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  AudioSourceInfo,
  FontChoice,
  LyricLine,
  LyricPosition,
  VisualizerSettings,
} from '../../types/studio';
import {
  addLyricLine,
  downloadLrcFile,
  findActiveLyricIndex,
  formatLrcTimestamp,
  parseLrc,
  parseLrcTimestampInput,
  serializeLrc,
  updateLyricLine,
} from '../../utils/lrc';
import {
  formatApiErrorMessage,
  getLyricsSyncEndpoints,
  isRequestSizeError,
  safeReadJson,
} from '../../utils/api';
import {
  arrayBufferToBase64,
  CHUNK_BITS_PER_SAMPLE,
  decodeAudioFileToMonoPcm,
  downsampleMonoSamples,
  encodeMonoPcmWav,
  FALLBACK_CHUNK_SAMPLE_RATE,
  fileToBase64,
  mergeChunkLyricLines,
  PRIMARY_CHUNK_DURATION_SECONDS,
  PRIMARY_CHUNK_SAMPLE_RATE,
  shiftLyricLines,
  sliceSamplesIntoChunks,
  type AudioPcmChunk,
} from '../../utils/audioCompact';
import { FONT_OPTIONS, LYRIC_ANIMATION_OPTIONS } from '../../utils/presets';
import {
  ColorSwatchInput,
  SectionTitle,
  SegmentedControl,
  SliderRow,
  ToggleRow,
} from '../StudioPrimitives';

interface LyricsTabProps {
  settings: VisualizerSettings;
  lyrics: LyricLine[];
  currentTime: number;
  audioSource: AudioSourceInfo;
  audioFile: File | null;
  onChange: (patch: Partial<VisualizerSettings>) => void;
  onLyricsChange: (lines: LyricLine[]) => void;
  onShiftLine: (id: string, delta: number) => void;
  onShiftAll: (delta: number) => void;
  onTapSyncLine: (id: string) => void;
  onSeekToTime: (time: number) => void;
}

type SyncMode = 'transcribe' | 'guided';

interface EditableTimestampProps {
  time: number;
  lineIndex: number;
  onCommit: (nextSeconds: number) => void;
}

function EditableTimestamp({ time, lineIndex, onCommit }: EditableTimestampProps) {
  const formatted = formatLrcTimestamp(time).slice(1, -1);
  const [draft, setDraft] = useState(formatted);

  useEffect(() => {
    setDraft(formatted);
  }, [formatted]);

  const commit = () => {
    const parsed = parseLrcTimestampInput(draft);
    if (parsed !== null) {
      onCommit(parsed);
      setDraft(formatLrcTimestamp(parsed).slice(1, -1));
    } else {
      setDraft(formatted);
    }
  };

  return (
    <input
      type="text"
      value={draft}
      aria-label={`Timestamp baris ${lineIndex + 1}`}
      title="Edit waktu manual (format mm:ss.xx atau detik)"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(formatted);
          e.currentTarget.blur();
        }
      }}
      className="w-[74px] rounded border border-transparent bg-black/15 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--ui-accent-text)] transition-colors hover:border-[var(--ui-border-strong)] focus:border-[var(--ui-accent-ring)] focus:bg-[var(--ui-input)] focus:outline-none"
    />
  );
}

export function LyricsTab({
  settings,
  lyrics,
  currentTime,
  audioSource,
  audioFile,
  onChange,
  onLyricsChange,
  onShiftLine,
  onShiftAll,
  onTapSyncLine,
  onSeekToTime,
}: LyricsTabProps) {
  const [rawInput, setRawInput] = useState(() => serializeLrc(lyrics));
  const [syncMode, setSyncMode] = useState<SyncMode>('transcribe');
  const [aiStatus, setAiStatus] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [viewMode, setViewMode] = useState<'editor' | 'raw'>('editor');

  const effectiveTime = Math.max(0, currentTime + (settings.lyricTimingOffsetMs ?? 60) / 1000);
  const activeIdx = findActiveLyricIndex(lyrics, effectiveTime);

  const applyRawLyrics = () => {
    const parsed = parseLrc(rawInput);
    onLyricsChange(parsed);
    setViewMode('editor');
  };

  const handleAddLine = () => {
    const baseTime =
      currentTime > 0
        ? currentTime
        : lyrics.length > 0
          ? lyrics[lyrics.length - 1].time + 4
          : 0;
    const { lines } = addLyricLine(lyrics, baseTime, 'Tulis baris lirik...');
    onLyricsChange(lines);
  };

  const formatShortTime = (sec: number) => {
    const safe = Math.max(0, Math.floor(sec));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleAiSync = async () => {
    setAiError(null);
    setAiStatus(null);

    if (!audioFile) {
      setAiError(
        'Silakan unggah file audio lokal (.mp3, .wav, .m4a, .ogg) terlebih dahulu sebelum menjalankan sinkronisasi AI.'
      );
      return;
    }

    if (audioFile.size > 50 * 1024 * 1024) {
      setAiError(
        'Ukuran file audio melebihi batas 50 MB. Kompres audio ke MP3 128kbps atau gunakan potongan lagu terlebih dahulu.'
      );
      return;
    }

    const manualText = rawInput.trim() || serializeLrc(lyrics);
    if (syncMode === 'guided' && !manualText) {
      setAiError(
        'Tempel teks lirik Anda di kotak editor terlebih dahulu untuk mode "Sinkronkan Lirik".'
      );
      return;
    }

    const candidateEndpoints = getLyricsSyncEndpoints();
    let activeEndpoint: string | null = null;

    const postSyncPayload = async (bodyPayload: Record<string, unknown>) => {
      const endpointsToTry = activeEndpoint ? [activeEndpoint] : candidateEndpoints;
      let lastParsed: Awaited<ReturnType<typeof safeReadJson<{ lrc?: string; error?: string }>>> | null = null;

      for (let i = 0; i < endpointsToTry.length; i++) {
        const endpoint = endpointsToTry[i];
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyPayload),
        });
        const parsed = await safeReadJson<{ lrc?: string; error?: string }>(res);
        lastParsed = parsed;

        const missingRoute = parsed.status === 404 || parsed.status === 405 || parsed.isHtml;
        if (missingRoute && i + 1 < endpointsToTry.length) {
          continue;
        }
        if (!missingRoute) {
          activeEndpoint = endpoint;
        }
        return parsed;
      }
      return lastParsed!;
    };

    const syncOneChunk = async (
      chunk: AudioPcmChunk,
      isMultiChunk: boolean,
      splitDepth: number
    ): Promise<LyricLine[]> => {
      if (chunk.isSilent) return [];

      const encodeAndPost = async (samples: Float32Array, sampleRate: number) => {
        const wavBuffer = encodeMonoPcmWav(samples, sampleRate, CHUNK_BITS_PER_SAMPLE);
        const audioBase64 = arrayBufferToBase64(wavBuffer);
        return postSyncPayload({
          audioBase64,
          mimeType: 'audio/wav',
          mode: syncMode,
          manualLyrics: syncMode === 'guided' ? manualText : undefined,
          durationSeconds: chunk.durationSeconds,
          isChunk: isMultiChunk,
          allowEmpty: isMultiChunk,
        });
      };

      let lastRes: Awaited<ReturnType<typeof postSyncPayload>> | null = null;

      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await encodeAndPost(chunk.samples, chunk.sampleRate);
        lastRes = res;

        if (res.ok && typeof res.data?.lrc === 'string') {
          const parsedLines = parseLrc(res.data.lrc);
          return shiftLyricLines(parsedLines, chunk.startSeconds);
        }

        const errText = res.data?.error ?? '';
        // Automatically shrink/split the chunk if account tier rejects payload size
        if (isRequestSizeError(res.status, errText) && splitDepth < 2) {
          if (chunk.sampleRate > FALLBACK_CHUNK_SAMPLE_RATE) {
            const down = downsampleMonoSamples(
              chunk.samples,
              chunk.sampleRate,
              FALLBACK_CHUNK_SAMPLE_RATE
            );
            return syncOneChunk(
              {
                ...chunk,
                samples: down,
                sampleRate: FALLBACK_CHUNK_SAMPLE_RATE,
              },
              true,
              splitDepth + 1
            );
          }

          if (chunk.durationSeconds > 6) {
            const subChunks = sliceSamplesIntoChunks(
              chunk.samples,
              chunk.sampleRate,
              Math.max(5, chunk.durationSeconds / 2),
              1.0
            );
            if (subChunks.length > 1) {
              const collected: LyricLine[][] = [];
              for (const sub of subChunks) {
                const subLines = await syncOneChunk(
                  {
                    ...sub,
                    startSeconds: chunk.startSeconds + sub.startSeconds,
                    endSeconds: chunk.startSeconds + sub.endSeconds,
                  },
                  true,
                  splitDepth + 1
                );
                collected.push(subLines);
              }
              return mergeChunkLyricLines(collected);
            }
          }
        }

        // Back off briefly on transient 429 rate limits
        if (res.status === 429 && attempt < 2) {
          await new Promise((resolve) => window.setTimeout(resolve, 1600 * (attempt + 1)));
          continue;
        }

        break;
      }

      throw new Error(
        formatApiErrorMessage(lastRes!, 'Gagal menyinkronkan lirik dengan AI.')
      );
    };

    setIsSyncing(true);
    try {
      setAiStatus('Mengoptimalkan audio menjadi segmen ringan...');

      let chunkResults: LyricLine[][] = [];

      try {
        const decoded = await decodeAudioFileToMonoPcm(
          audioFile,
          PRIMARY_CHUNK_SAMPLE_RATE
        );
        const chunks = sliceSamplesIntoChunks(
          decoded.samples,
          decoded.sampleRate,
          PRIMARY_CHUNK_DURATION_SECONDS,
          2.0
        );
        if (chunks.length === 0) {
          throw new Error('File audio kosong atau tidak memiliki sampel suara.');
        }

        const isMultiChunk = chunks.length > 1;
        for (let i = 0; i < chunks.length; i++) {
          const chunk = chunks[i];
          if (chunk.isSilent) continue;
          setAiStatus(
            isMultiChunk
              ? `Menganalisis bagian ${i + 1}/${chunks.length} (${formatShortTime(chunk.startSeconds)}–${formatShortTime(chunk.endSeconds)})...`
              : 'Menganalisis vokal dengan Gemini AI...'
          );
          const lines = await syncOneChunk(chunk, isMultiChunk, 0);
          if (lines.length > 0) {
            chunkResults.push(lines);
          }
        }
      } catch (decodeErr: unknown) {
        // Fallback only for very small files if browser AudioContext cannot decode format
        const isDecodeFailure =
          decodeErr instanceof Error &&
          /(decode|EncodingError|supported)/i.test(decodeErr.message + ' ' + decodeErr.name);
        if (!isDecodeFailure || audioFile.size > 350 * 1024) {
          throw decodeErr;
        }

        setAiStatus('Menganalisis vokal dengan Gemini AI...');
        const audioBase64 = await fileToBase64(audioFile);
        const fallbackRes = await postSyncPayload({
          audioBase64,
          mimeType: (audioFile.type || 'audio/mpeg').split(';')[0].trim().toLowerCase(),
          mode: syncMode,
          manualLyrics: syncMode === 'guided' ? manualText : undefined,
          durationSeconds: audioSource.duration || undefined,
          isChunk: false,
          allowEmpty: false,
        });
        if (!fallbackRes.ok || !fallbackRes.data?.lrc) {
          throw new Error(
            formatApiErrorMessage(fallbackRes, 'Gagal menyinkronkan lirik dengan AI.')
          );
        }
        chunkResults = [parseLrc(fallbackRes.data.lrc)];
      }

      const merged = mergeChunkLyricLines(chunkResults);
      if (merged.length === 0) {
        throw new Error(
          'Tidak ditemukan lirik vokal yang jelas pada audio ini. Pastikan file berisi vokal atau gunakan editor manual.'
        );
      }

      onLyricsChange(merged);
      setRawInput(serializeLrc(merged));
      setViewMode('editor');
      setAiStatus(`Sinkronisasi selesai! (${merged.length} baris lirik)`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menghubungi AI.';
      setAiError(msg);
      setAiStatus(null);
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* AI Auto-Sync Box */}
      <section className="space-y-3 rounded-xl border border-[var(--ui-accent-ring)] bg-[var(--ui-surface)] p-3.5">
        <div className="flex items-center gap-2 text-[var(--ui-accent-text)]">
          <Mic className="h-4 w-4 text-[var(--ui-accent)]" aria-hidden="true" />
          <h3 className="text-xs font-semibold">Auto-Sync Lirik dengan AI</h3>
        </div>

        <SegmentedControl<SyncMode>
          ariaLabel="Mode sinkronisasi AI"
          value={syncMode}
          onChange={setSyncMode}
          options={[
            { value: 'transcribe', label: 'Transkripsi Otomatis' },
            { value: 'guided', label: 'Sinkronkan Lirik' },
          ]}
        />

        <p className="text-[11px] leading-relaxed text-[var(--ui-text-muted)]">
          {syncMode === 'transcribe'
            ? 'AI mendengarkan audio dan membuat lirik Enhanced LRC lengkap dengan timestamp presisi per kata.'
            : 'AI mencocokkan teks lirik Anda tepat per kata dengan vokal penyanyi agar tidak terlambat.'}
        </p>

        <button
          type="button"
          onClick={() => void handleAiSync()}
          disabled={isSyncing}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--ui-accent)] px-3 py-2 text-xs font-semibold text-[var(--ui-accent-fg)] transition-colors hover:bg-[var(--ui-accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSyncing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{isSyncing ? 'Memproses...' : 'Auto-Sync / Transkripsi Lirik'}</span>
        </button>

        {aiStatus ? (
          <p className="text-[11px] font-medium text-emerald-500">{aiStatus}</p>
        ) : null}
        {aiError ? (
          <p className="text-[11px] leading-snug text-red-500">{aiError}</p>
        ) : null}
      </section>

      {/* Switch between interactive inline LRC editor and raw paste box */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <SectionTitle>Editor Lirik ({lyrics.length})</SectionTitle>
          <div className="flex items-center gap-1 rounded-md border border-[var(--ui-border)] bg-[var(--ui-surface)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('editor')}
              className={`rounded px-2 py-1 text-[10px] font-medium ${
                viewMode === 'editor'
                  ? 'bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)]'
                  : 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'
              }`}
            >
              Sinkron
            </button>
            <button
              type="button"
              onClick={() => {
                setRawInput(serializeLrc(lyrics));
                setViewMode('raw');
              }}
              className={`rounded px-2 py-1 text-[10px] font-medium ${
                viewMode === 'raw'
                  ? 'bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)]'
                  : 'text-[var(--ui-text-muted)] hover:text-[var(--ui-text)]'
              }`}
            >
              Teks / LRC
            </button>
          </div>
        </div>

        {viewMode === 'raw' ? (
          <div className="space-y-2">
            <textarea
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              rows={7}
              placeholder="Tempel lirik format [00:12.40] baris lirik atau teks biasa..."
              className="w-full rounded-lg border border-[var(--ui-border)] bg-[var(--ui-input)] px-3 py-2 font-mono text-[11px] leading-relaxed text-[var(--ui-text)] placeholder:text-[var(--ui-text-muted)]/60 focus:outline-none focus:ring-2 focus:ring-[var(--ui-accent-ring)]"
            />
            <button
              type="button"
              onClick={applyRawLyrics}
              className="w-full rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ui-text)] transition-colors hover:bg-[var(--ui-surface-hover)]"
            >
              Terapkan ke Timeline Lirik
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Global Offset, Add Line & Download LRC */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
              <div className="flex items-center gap-1">
                <span className="text-[var(--ui-text-muted)]">Offset:</span>
                {[-1, -0.5, 0.5, 1].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    disabled={lyrics.length === 0}
                    onClick={() => onShiftAll(delta)}
                    className="rounded border border-[var(--ui-border)] bg-[var(--ui-surface)] px-1.5 py-1 font-mono text-[10px] text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-hover)] disabled:opacity-40"
                    title={`Geser semua ${delta > 0 ? '+' : ''}${delta.toFixed(1)} detik`}
                  >
                    {delta > 0 ? `+${delta.toFixed(1)}s` : `${delta.toFixed(1)}s`}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleAddLine}
                  className="inline-flex items-center gap-1 rounded border border-[var(--ui-border)] bg-[var(--ui-surface)] px-2 py-1 text-[10px] font-medium text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  Baris
                </button>
                <button
                  type="button"
                  disabled={lyrics.length === 0}
                  onClick={() => downloadLrcFile(lyrics, settings.songTitle || 'lirik')}
                  className="inline-flex items-center gap-1 rounded border border-[var(--ui-accent-ring)] bg-[var(--ui-accent-soft)] px-2 py-1 text-[10px] font-medium text-[var(--ui-accent-text)] hover:opacity-90 disabled:opacity-40"
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  .LRC
                </button>
              </div>
            </div>

            {lyrics.length === 0 ? (
              <div className="space-y-2.5 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-3 py-5 text-center text-xs text-[var(--ui-text-muted)]">
                <p>Belum ada lirik. Gunakan Import Lirik, tempel teks, Auto-Sync AI, atau tambah baris manual.</p>
                <button
                  type="button"
                  onClick={handleAddLine}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--ui-accent-ring)] bg-[var(--ui-accent-soft)] px-3 py-1.5 text-[11px] font-medium text-[var(--ui-accent-text)] hover:opacity-90"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Tambah Baris Lirik
                </button>
              </div>
            ) : (
              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {lyrics.map((line, idx) => {
                  const isActive = idx === activeIdx;
                  return (
                    <div
                      key={line.id}
                      data-testid="lyric-editor-row"
                      className={`rounded-lg px-2 py-2 transition-colors ${
                        isActive
                          ? 'bg-[var(--ui-accent-soft)] ring-1 ring-[var(--ui-accent-ring)]'
                          : 'border border-[var(--ui-border)] bg-[var(--ui-surface)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onSeekToTime(line.time)}
                            aria-label={`Putar dari baris ${idx + 1}`}
                            title="Lompat ke timestamp ini"
                            className="rounded p-0.5 text-[var(--ui-accent)] hover:bg-[var(--ui-accent-soft)]"
                          >
                            <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                          </button>
                          <EditableTimestamp
                            time={line.time}
                            lineIndex={idx}
                            onCommit={(nextTime) =>
                              onLyricsChange(updateLyricLine(lyrics, line.id, { time: nextTime }))
                            }
                          />
                          {line.words && line.words.length > 0 ? (
                            <span
                              title={`Memiliki ${line.words.length} timestamp per kata`}
                              className="rounded bg-[var(--ui-accent-soft)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--ui-accent-text)]"
                            >
                              Per-Kata
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => onShiftLine(line.id, -0.5)}
                            aria-label={`Geser mundur baris ${idx + 1}`}
                            title="Geser -0.5 detik"
                            className="rounded p-1 text-[var(--ui-text-muted)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]"
                          >
                            <Minus className="h-2.5 w-2.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onShiftLine(line.id, 0.5)}
                            aria-label={`Geser maju baris ${idx + 1}`}
                            title="Geser +0.5 detik"
                            className="rounded p-1 text-[var(--ui-text-muted)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]"
                          >
                            <Plus className="h-2.5 w-2.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onTapSyncLine(line.id)}
                            aria-label={`Tap to Sync baris ${idx + 1}`}
                            title="Tap to Sync dengan detik audio saat ini"
                            className="rounded p-1 text-[var(--ui-accent)] hover:bg-[var(--ui-accent-soft)]"
                          >
                            <Crosshair className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onLyricsChange(lyrics.filter((item) => item.id !== line.id))
                            }
                            aria-label={`Hapus baris ${idx + 1}`}
                            title="Hapus baris"
                            className="rounded p-1 text-[var(--ui-text-muted)] hover:bg-red-500/15 hover:text-red-500"
                          >
                            <Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={line.text}
                        aria-label={`Teks lirik baris ${idx + 1}`}
                        placeholder="Tulis teks lirik..."
                        onChange={(e) =>
                          onLyricsChange(
                            updateLyricLine(lyrics, line.id, { text: e.target.value })
                          )
                        }
                        className="mt-1.5 w-full rounded border border-transparent bg-[var(--ui-input)]/75 px-2 py-1 text-xs text-[var(--ui-text)] placeholder:text-[var(--ui-text-muted)]/60 transition-colors hover:border-[var(--ui-border-strong)] focus:border-[var(--ui-accent-ring)] focus:bg-[var(--ui-input)] focus:outline-none"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Display Styling */}
      <section className="space-y-3.5 border-t border-[var(--ui-border)] pt-5">
        <SectionTitle>Tampilan Lirik</SectionTitle>
        <ToggleRow
          label="Tampilkan Lirik di Kanvas"
          checked={settings.showLyrics}
          onChange={(showLyrics) => onChange({ showLyrics })}
        />

        <div className="space-y-1">
          <label htmlFor="lyric-font-select" className="text-[11px] text-[var(--ui-text-muted)]">
            Font Lirik ({FONT_OPTIONS.length} Font)
          </label>
          <select
            id="lyric-font-select"
            value={settings.lyricFont}
            onChange={(e) => onChange({ lyricFont: e.target.value as FontChoice })}
            className="w-full rounded-lg border border-[var(--ui-border)] bg-[var(--ui-input)] px-3 py-2 text-xs text-[var(--ui-text)] focus:outline-none focus:ring-2 focus:ring-[var(--ui-accent-ring)]"
          >
            {FONT_OPTIONS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </div>

        <ColorSwatchInput
          label="Warna Lirik"
          value={settings.lyricColor}
          onChange={(lyricColor) => onChange({ lyricColor })}
        />

        <SliderRow
          label="Ukuran Huruf Lirik"
          value={settings.lyricSize}
          min={16}
          max={48}
          step={1}
          displayValue={`${settings.lyricSize} px`}
          onChange={(lyricSize) => onChange({ lyricSize })}
        />

        <div className="space-y-1.5">
          <span className="block text-[11px] text-[var(--ui-text-muted)]">Posisi Lirik</span>
          <SegmentedControl<LyricPosition>
            ariaLabel="Posisi lirik"
            value={settings.lyricPosition}
            onChange={(lyricPosition) => onChange({ lyricPosition })}
            options={[
              { value: 'top', label: 'Atas' },
              { value: 'center', label: 'Tengah' },
              { value: 'bottom', label: 'Bawah' },
            ]}
          />
        </div>

        <div className="space-y-2">
          <span className="block text-[11px] text-[var(--ui-text-muted)]">
            Animasi Lirik ({LYRIC_ANIMATION_OPTIONS.length} Mode)
          </span>
          <div
            role="group"
            aria-label="Animasi lirik"
            className="grid grid-cols-2 gap-1.5"
          >
            {LYRIC_ANIMATION_OPTIONS.map((opt) => {
              const active = settings.lyricAnimation === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ lyricAnimation: opt.value })}
                  title={opt.desc}
                  className={`rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-ring)] ${
                    active
                      ? 'bg-[var(--ui-accent-soft)] text-[var(--ui-accent-text)] ring-1 ring-[var(--ui-accent-ring)]'
                      : 'border border-[var(--ui-border)] bg-[var(--ui-surface)] text-[var(--ui-text-secondary)] hover:bg-[var(--ui-surface-hover)] hover:text-[var(--ui-text)]'
                  }`}
                >
                  <span className="block text-[11px] font-medium">{opt.label}</span>
                  <span className="block truncate text-[10px] text-[var(--ui-text-muted)]">
                    {opt.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="space-y-3 border-t border-[var(--ui-border)] pt-3.5">
          <SectionTitle>Sensitivitas Sinkronisasi Vokal</SectionTitle>
          <SliderRow
            label="Offset Waktu / Antisipasi Vokal"
            value={settings.lyricTimingOffsetMs ?? 60}
            min={-500}
            max={500}
            step={10}
            displayValue={`${(settings.lyricTimingOffsetMs ?? 60) > 0 ? '+' : ''}${settings.lyricTimingOffsetMs ?? 60} ms`}
            onChange={(lyricTimingOffsetMs) => onChange({ lyricTimingOffsetMs })}
          />
          <p className="text-[10px] leading-snug text-[var(--ui-text-muted)]">
            Nilai positif mempercepat sorotan lirik agar tepat saat penyanyi mulai mengucapkan kata (tidak terlambat).
          </p>
          <ToggleRow
            label="Respons Vokal Real-Time (Karaoke & Glow)"
            checked={settings.lyricVocalSync ?? true}
            onChange={(lyricVocalSync) => onChange({ lyricVocalSync })}
          />
          <ToggleRow
            label="Tampilkan Pratinjau Baris Berikutnya"
            checked={settings.lyricShowNextLine ?? true}
            onChange={(lyricShowNextLine) => onChange({ lyricShowNextLine })}
          />
        </div>
      </section>
    </div>
  );
}
