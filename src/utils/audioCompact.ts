// Target max decoded audio payload so base64 JSON stays safely under Netlify's 6 MB limit.
export const NETLIFY_SAFE_AUDIO_BYTES = Math.floor(3.5 * 1024 * 1024);

export interface WavTargetProfile {
  sampleRate: number;
  bitsPerSample: 8 | 16;
}

const WAV_PROFILES: WavTargetProfile[] = [
  { sampleRate: 16000, bitsPerSample: 16 },
  { sampleRate: 16000, bitsPerSample: 8 },
  { sampleRate: 12000, bitsPerSample: 8 },
  { sampleRate: 8000, bitsPerSample: 8 },
];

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

function fileToBase64(file: File): Promise<string> {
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
    return audioBuffer.getChannelData(0);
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
 * Prepares audio for AI transcription/sync: sends small files directly, or automatically
 * downsamples larger files into a lightweight mono WAV so they fit safely within
 * Netlify's 6 MB serverless payload limit while preserving clear vocals.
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

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') {
    throw new Error(
      'File audio terlalu besar dan browser tidak mendukung kompresi otomatis. Gunakan file MP3 di bawah 3.5 MB.'
    );
  }

  const tempCtx = new AudioCtx();
  try {
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await tempCtx.decodeAudioData(arrayBuffer.slice(0));
    const profile = selectWavProfileForDuration(decoded.duration, maxBytes);
    const targetFrames = Math.max(1, Math.ceil(decoded.duration * profile.sampleRate));

    const offline = new OfflineAudioContext(1, targetFrames, profile.sampleRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    const monoSamples = mixToMono(rendered);
    const wavBuffer = encodeMonoPcmWav(monoSamples, profile.sampleRate, profile.bitsPerSample);

    if (wavBuffer.byteLength > maxBytes) {
      throw new Error(
        `Audio berdurasi terlalu panjang setelah dikompres (${(wavBuffer.byteLength / (1024 * 1024)).toFixed(1)} MB). Potong klip lagu lebih pendek (< 7 menit) lalu coba lagi.`
      );
    }

    return {
      audioBase64: arrayBufferToBase64(wavBuffer),
      mimeType: 'audio/wav',
      compressed: true,
    };
  } finally {
    void tempCtx.close().catch(() => {});
  }
}
