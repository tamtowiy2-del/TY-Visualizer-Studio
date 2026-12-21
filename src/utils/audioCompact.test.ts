import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeMonoPcmWav,
  estimateWavByteSize,
  NETLIFY_SAFE_AUDIO_BYTES,
  selectWavProfileForDuration,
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
