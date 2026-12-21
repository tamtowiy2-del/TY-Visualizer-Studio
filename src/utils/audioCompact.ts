import type { LyricLine } from '../types/studio';

// Target max decoded audio payload so base64 JSON stays small (~400 KB) for strict
// free-tier Gemini inline request limits AND stays well under Netlify's 6 MB limit.
export const TIER_SAFE_CHUNK_BYTES = Math.floor(320 * 1024);
export const NETLIFY_SAFE_AUDIO_BYTES = Math.floor(3.5 * 1024 * 1024);

export const PRIMARY_CHUNK_SAMPLE_RATE = 8000;
export const FALLBACK_CHUNK_SAMPLE_RATE = 8000;
export const PRIMARY_CHUNK_DURATION_SECONDS = 18;
export const FALLBACK_CHUNK_DURATION_SECONDS = 9;
export const CHUNK_BITS_PER_SAMPLE: 8 | 16 = 16;

export interface WavTargetProfile {
  sampleRate: number;
  bitsPerSample: 8 | 16;
}

const WAV_PROFILES: WavTargetProfile[] = [
  { sampleRate: 16000, bitsPerSample: 16 },
  { sampleRate: 12000, bitsPerSample: 16 },
  { sampleRate: 8000, bitsPerSample: 16 },
];

export interface AudioPcmChunk {
  index: number;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  samples: Float32Array;
  sampleRate: number;
  rms: number;
  isSilent: boolean;
}

export function estimateWavByteSize(
  durationSeconds: number,
  sampleRate: number,
  bitsPerSample: 8 | 16
): number {
  const safeDuration = Math.max(0, Number.isFinite(durationSeconds) ? durationSeconds : 0);
  const bytesPerSample = bitsPerSample / 8;
  return 44 + Math.ceil(safeDuration * sampleRate) * bytesPerSample;
}

/**
 * Selects the highest-quality mono WAV profile that fits safely inside maxBytes.
 */
export function selectWavProfileForDuration(
  durationSeconds: number,
  maxBytes: number = NETLIFY_SAFE_AUDIO_BYTES
): WavTargetProfile {
  for (const profile of WAV_PROFILES) {
    if (estimateWavByteSize(durationSeconds, profile.sampleRate, profile.bitsPerSample) <= maxBytes) {
      return profile;
    }
  }
  return WAV_PROFILES[WAV_PROFILES.length - 1];
}

export function computeRmsEnergy(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / samples.length);
}

/**
 * Searches within [targetIndex - searchRadius, targetIndex + searchRadius] for the
 * quietest window so chunk boundaries avoid slicing through the middle of a sung word.
 */
export function findQuietSplitIndex(
  samples: Float32Array,
  sampleRate: number,
  targetIndex: number,
  searchWindowSeconds: number = 2.0
): number {
  const total = samples.length;
  const clampedTarget = Math.max(0, Math.min(total, Math.round(targetIndex)));
  const radius = Math.round(Math.max(0, searchWindowSeconds) * sampleRate);
  const windowSize = Math.max(64, Math.round(0.18 * sampleRate));
  const step = Math.max(32, Math.round(0.05 * sampleRate));

  const minStart = Math.max(0, clampedTarget - radius);
  const maxStart = Math.min(total - windowSize, clampedTarget + radius);
  if (maxStart <= minStart) return clampedTarget;

  let bestCenter = clampedTarget;
  let bestEnergy = Number.POSITIVE_INFINITY;

  for (let start = minStart; start <= maxStart; start += step) {
    let sumSq = 0;
    const end = Math.min(total, start + windowSize);
    for (let i = start; i < end; i++) {
      const s = samples[i];
      sumSq += s * s;
    }
    const meanSq = sumSq / Math.max(1, end - start);
    if (meanSq < bestEnergy) {
      bestEnergy = meanSq;
      bestCenter = start + Math.floor((end - start) / 2);
    }
  }

  return bestCenter;
}

/**
 * Splits a mono PCM buffer into valley-aligned chunks so each chunk stays compact
 * for Gemini account-tier limits and finishes fast inside serverless timeouts.
 */
export function sliceSamplesIntoChunks(
  samples: Float32Array,
  sampleRate: number,
  chunkDurationSeconds: number = PRIMARY_CHUNK_DURATION_SECONDS,
  searchWindowSeconds: number = 2.0,
  silenceThreshold: number = 0.0035
): AudioPcmChunk[] {
  const total = samples.length;
  if (total === 0 || sampleRate <= 0) return [];

  const targetFrames = Math.max(sampleRate, Math.round(chunkDurationSeconds * sampleRate));
  if (total <= Math.round(targetFrames * 1.15)) {
    const rms = computeRmsEnergy(samples);
    const dur = total / sampleRate;
    return [
      {
        index: 0,
        startSeconds: 0,
        endSeconds: dur,
        durationSeconds: dur,
        samples,
        sampleRate,
        rms,
        isSilent: rms < silenceThreshold,
      },
    ];
  }

  const chunks: AudioPcmChunk[] = [];
  let cursor = 0;
  let index = 0;

  while (cursor < total) {
    const remaining = total - cursor;
    let nextCut = total;
    if (remaining > Math.round(targetFrames * 1.15)) {
      const rawTarget = cursor + targetFrames;
      const candidate = findQuietSplitIndex(samples, sampleRate, rawTarget, searchWindowSeconds);
      // Ensure forward progress (never create tiny sliver chunks)
      const minCut = cursor + Math.round(targetFrames * 0.55);
      const maxCut = total - Math.round(sampleRate * 3);
      nextCut = Math.max(minCut, Math.min(maxCut, candidate));
    }

    const slice = samples.subarray(cursor, nextCut);
    const rms = computeRmsEnergy(slice);
    const startSeconds = cursor / sampleRate;
    const endSeconds = nextCut / sampleRate;

    chunks.push({
      index,
      startSeconds,
      endSeconds,
      durationSeconds: endSeconds - startSeconds,
      samples: slice,
      sampleRate,
      rms,
      isSilent: rms < silenceThreshold,
    });

    cursor = nextCut;
    index += 1;
  }

  return chunks;
}

/**
 * Downsamples a mono Float32Array linearly to a lower sample rate (used when retrying
 * a chunk at 8 kHz if an account tier enforces an even smaller size limit).
 */
export function downsampleMonoSamples(
  samples: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (toRate >= fromRate || samples.length === 0) return samples;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLength);

  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) {
      sum += samples[j];
    }
    out[i] = sum / (end - start);
  }

  return out;
}

/**
 * Shifts all line and word-level Enhanced LRC timestamps forward by offsetSeconds.
 */
export function shiftLyricLines(lines: LyricLine[], offsetSeconds: number): LyricLine[] {
  const safeOffset = Number.isFinite(offsetSeconds) ? offsetSeconds : 0;
  return lines.map((line) => ({
    ...line,
    time: Number(Math.max(0, line.time + safeOffset).toFixed(2)),
    words: line.words?.map((word) => ({
      ...word,
      time: Number(Math.max(0, word.time + safeOffset).toFixed(2)),
    })),
  }));
}

/**
 * Merges chunked lyric lines in strict chronological order, deduplicating identical
 * boundary lines or consecutive instrumental markers.
 */
export function mergeChunkLyricLines(chunks: LyricLine[][]): LyricLine[] {
  const flat = chunks.flat().sort((a, b) => a.time - b.time);
  const merged: LyricLine[] = [];

  for (const line of flat) {
    const normalized = line.text.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!normalized) continue;

    const prev = merged[merged.length - 1];
    if (prev) {
      const prevNorm = prev.text.trim().toLowerCase().replace(/\s+/g, ' ');
      const gap = line.time - prev.time;
      if (normalized === '♪' && prevNorm === '♪' && gap < 5) {
        continue;
      }
      if (normalized === prevNorm && gap < 2.0) {
        continue;
      }
    }
    merged.push(line);
  }

  return merged;
}

/**
 * Encodes mono float samples (-1..1) into a standard PCM WAV ArrayBuffer.
 */
export function encodeMonoPcmWav(
  samples: Float32Array,
  sampleRate: number,
  bitsPerSample: 8 | 16
): ArrayBuffer {
  const bytesPerSample = bitsPerSample / 8;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk length
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  if (bitsPerSample === 16) {
    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  } else {
    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      const uint8 = Math.max(0, Math.min(255, Math.round((clamped + 1) * 127.5)));
      view.setUint8(offset, uint8);
      offset += 1;
    }
  }

  return buffer;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIndex = result.indexOf(',');
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca file audio.'));
    reader.readAsDataURL(file);
  });
}

function mixToMono(audioBuffer: AudioBuffer): Float32Array {
  const channelCount = audioBuffer.numberOfChannels;
  const length = audioBuffer.length;
  if (channelCount === 1) {
    return new Float32Array(audioBuffer.getChannelData(0));
  }
  const mixed = new Float32Array(length);
  for (let c = 0; c < channelCount; c++) {
    const channel = audioBuffer.getChannelData(c);
    for (let i = 0; i < length; i++) {
      mixed[i] += channel[i] / channelCount;
    }
  }
  return mixed;
}

/**
 * Decodes an uploaded audio file directly into a lightweight mono PCM stream
 * suitable for fast valley-aligned chunking and 8-bit WAV encoding.
 */
export async function decodeAudioFileToMonoPcm(
  file: File,
  targetSampleRate: number = PRIMARY_CHUNK_SAMPLE_RATE
): Promise<{ samples: Float32Array; sampleRate: number; durationSeconds: number }> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') {
    throw new Error(
      'Browser Anda tidak mendukung pemrosesan audio otomatis. Gunakan Chrome, Edge, Firefox, atau Safari terbaru.'
    );
  }

  const tempCtx = new AudioCtx();
  try {
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await tempCtx.decodeAudioData(arrayBuffer.slice(0));
    const durationSeconds = decoded.duration;
    const targetFrames = Math.max(1, Math.ceil(durationSeconds * targetSampleRate));

    const offline = new OfflineAudioContext(1, targetFrames, targetSampleRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    const samples = mixToMono(rendered);

    return {
      samples,
      sampleRate: targetSampleRate,
      durationSeconds,
    };
  } finally {
    void tempCtx.close().catch(() => {});
  }
}

/**
 * Prepares audio for AI transcription/sync: kept for small single-request callers.
 */
export async function prepareAudioForLyricsSync(
  file: File,
  maxBytes: number = NETLIFY_SAFE_AUDIO_BYTES
): Promise<{ audioBase64: string; mimeType: string; compressed: boolean }> {
  const rawMime = (file.type || 'audio/mpeg').split(';')[0].trim().toLowerCase() || 'audio/mpeg';

  if (file.size <= maxBytes) {
    return {
      audioBase64: await fileToBase64(file),
      mimeType: rawMime,
      compressed: false,
    };
  }

  const { samples, sampleRate, durationSeconds } = await decodeAudioFileToMonoPcm(
    file,
    PRIMARY_CHUNK_SAMPLE_RATE
  );
  const profile = selectWavProfileForDuration(durationSeconds, maxBytes);
  const targetSamples =
    profile.sampleRate < sampleRate
      ? downsampleMonoSamples(samples, sampleRate, profile.sampleRate)
      : samples;
  const wavBuffer = encodeMonoPcmWav(targetSamples, profile.sampleRate, profile.bitsPerSample);

  if (wavBuffer.byteLength > maxBytes) {
    throw new Error(
      `Audio berdurasi terlalu panjang setelah dikompres (${(wavBuffer.byteLength / (1024 * 1024)).toFixed(1)} MB). Potong klip lagu lebih pendek lalu coba lagi.`
    );
  }

  return {
    audioBase64: arrayBufferToBase64(wavBuffer),
    mimeType: 'audio/wav',
    compressed: true,
  };
}
