import test from 'node:test';
import assert from 'node:assert/strict';
import {
  downsampleMonoSamples,
  encodeMonoPcmWav,
  estimateWavByteSize,
  findQuietSplitIndex,
  mergeChunkLyricLines,
  NETLIFY_SAFE_AUDIO_BYTES,
  selectWavProfileForDuration,
  shiftLyricLines,
  sliceSamplesIntoChunks,
} from './audioCompact';

test('selectWavProfileForDuration chooses highest quality fitting inside Netlify budget', () => {
  // 60s at 16kHz 16-bit mono = ~1.92 MB -> fits comfortably
  assert.deepEqual(selectWavProfileForDuration(60, NETLIFY_SAFE_AUDIO_BYTES), {
    sampleRate: 16000,
    bitsPerSample: 16,
  });

  // 180s (3 min): 16kHz 16-bit (~5.76 MB) too big, 16kHz 8-bit (~2.88 MB) fits
  assert.deepEqual(selectWavProfileForDuration(180, NETLIFY_SAFE_AUDIO_BYTES), {
    sampleRate: 16000,
    bitsPerSample: 8,
  });

  // 360s (6 min): 8kHz 8-bit (~2.88 MB) fits
  assert.deepEqual(selectWavProfileForDuration(360, NETLIFY_SAFE_AUDIO_BYTES), {
    sampleRate: 8000,
    bitsPerSample: 8,
  });
});

test('encodeMonoPcmWav creates valid RIFF WAVE headers and clamps samples', () => {
  const samples = new Float32Array([-2, -0.5, 0, 0.5, 2]);
  const wav16 = encodeMonoPcmWav(samples, 16000, 16);
  assert.equal(wav16.byteLength, estimateWavByteSize(samples.length / 16000, 16000, 16));
  const view16 = new DataView(wav16);
  const magic16 = String.fromCharCode(
    view16.getUint8(0),
    view16.getUint8(1),
    view16.getUint8(2),
    view16.getUint8(3)
  );
  assert.equal(magic16, 'RIFF');
  assert.equal(view16.getUint16(22, true), 1); // mono
  assert.equal(view16.getUint32(24, true), 16000);
  assert.equal(view16.getUint16(34, true), 16);
  assert.equal(view16.getInt16(44, true), -32768);
  assert.equal(view16.getInt16(44 + 8, true), 32767);

  const wav8 = encodeMonoPcmWav(samples, 8000, 8);
  assert.equal(wav8.byteLength, 44 + samples.length);
  const view8 = new DataView(wav8);
  assert.equal(view8.getUint16(34, true), 8);
  assert.equal(view8.getUint8(44), 0);
  assert.equal(view8.getUint8(44 + 4), 255);
});

test('findQuietSplitIndex snaps toward a low-energy silence gap near target', () => {
  const sampleRate = 1000;
  const samples = new Float32Array(10000).fill(0.5);
  // Silence valley around 4.2s - 4.8s
  for (let i = 4200; i < 4800; i++) {
    samples[i] = 0;
  }
  const cut = findQuietSplitIndex(samples, sampleRate, 5000, 1.5);
  assert.ok(cut >= 4200 && cut <= 4800, `Expected cut inside valley, got ${cut}`);
});

test('sliceSamplesIntoChunks splits long audio cleanly and flags silent chunks', () => {
  const sampleRate = 1000;
  const totalSec = 60;
  const samples = new Float32Array(sampleRate * totalSec);
  // First 24s silent, remaining loud
  for (let i = 24000; i < samples.length; i++) {
    samples[i] = Math.sin(i * 0.1) * 0.4;
  }

  const chunks = sliceSamplesIntoChunks(samples, sampleRate, 24, 1.5);
  assert.ok(chunks.length >= 2 && chunks.length <= 3);
  assert.equal(chunks[0].startSeconds, 0);
  assert.equal(chunks[chunks.length - 1].endSeconds, totalSec);
  assert.equal(chunks[0].isSilent, true);
  assert.equal(chunks[chunks.length - 1].isSilent, false);
});

test('downsampleMonoSamples shrinks sample count accurately', () => {
  const input = new Float32Array(12000).fill(0.25);
  const out = downsampleMonoSamples(input, 12000, 8000);
  assert.equal(out.length, 8000);
  assert.ok(Math.abs(out[0] - 0.25) < 1e-4);
});

test('shiftLyricLines and mergeChunkLyricLines shift word tags and deduplicate boundary lines', () => {
  const chunk1 = shiftLyricLines(
    [
      {
        id: '1',
        time: 1.0,
        text: 'Malam sunyi',
        words: [
          { time: 1.0, text: 'Malam' },
          { time: 1.5, text: 'sunyi' },
        ],
      },
      { id: '2', time: 23.0, text: 'Kau pergi' },
    ],
    0
  );
  const chunk2 = shiftLyricLines(
    [
      {
        id: '3',
        time: 0.4,
        text: 'Kau pergi',
        words: [
          { time: 0.4, text: 'Kau' },
          { time: 0.9, text: 'pergi' },
        ],
      },
      {
        id: '4',
        time: 2.5,
        text: 'Tanpa pesan',
        words: [
          { time: 2.5, text: 'Tanpa' },
          { time: 3.1, text: 'pesan' },
        ],
      },
    ],
    24.0
  );

  assert.equal(chunk2[1].time, 26.5);
  assert.equal(chunk2[1].words?.[0].time, 26.5);
  assert.equal(chunk2[1].words?.[1].time, 27.1);

  const merged = mergeChunkLyricLines([chunk1, chunk2]);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].text, 'Malam sunyi');
  assert.equal(merged[1].text, 'Kau pergi');
  assert.equal(merged[2].text, 'Tanpa pesan');
});
