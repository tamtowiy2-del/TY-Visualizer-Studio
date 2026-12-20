import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExportFilename,
  computeBassEnergy,
  computePulseScale,
  computeVocalEnergy,
  formatTime,
  getExportBitrate,
  getExportDimensions,
  interpolateHex,
  samplePaletteColor,
  selectBestRecorderMime,
} from './studioMath';

test('getExportDimensions returns expected pixel sizes for all aspect ratios', () => {
  assert.deepEqual(getExportDimensions('16:9', '720p'), { width: 1280, height: 720 });
  assert.deepEqual(getExportDimensions('16:9', '1080p'), { width: 1920, height: 1080 });
  assert.deepEqual(getExportDimensions('16:9', '2k'), { width: 2560, height: 1440 });
  assert.deepEqual(getExportDimensions('16:9', '4k'), { width: 3840, height: 2160 });
  assert.deepEqual(getExportDimensions('9:16', '1080p'), { width: 1080, height: 1920 });
  assert.deepEqual(getExportDimensions('9:16', '2k'), { width: 1440, height: 2560 });
  assert.deepEqual(getExportDimensions('9:16', '4k'), { width: 2160, height: 3840 });
  assert.deepEqual(getExportDimensions('1:1', '720p'), { width: 720, height: 720 });
  assert.deepEqual(getExportDimensions('1:1', '4k'), { width: 2160, height: 2160 });
  assert.ok(getExportBitrate('4k') > getExportBitrate('2k'));
  assert.ok(getExportBitrate('2k') > getExportBitrate('1080p'));
  assert.ok(getExportBitrate('1080p') > getExportBitrate('720p'));
});

test('formatTime formats mm:ss cleanly', () => {
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(65), '01:05');
  assert.equal(formatTime(Number.NaN), '00:00');
});

test('computeBassEnergy and computePulseScale respect sensitivity and enabled flag', () => {
  const freq = new Uint8Array(64).fill(0);
  freq[0] = 255;
  freq[1] = 255;
  freq[2] = 255;
  freq[3] = 255;
  const energy = computeBassEnergy(freq, 1.0);
  assert.ok(energy > 0.45);
  assert.equal(computePulseScale(energy, false, 0.03), 1);
  const scale = computePulseScale(1, true, 0.03);
  assert.ok(Math.abs(scale - 1.03) < 0.001);
});

test('interpolateHex and samplePaletteColor interpolate gradient stops', () => {
  assert.equal(interpolateHex('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(
    samplePaletteColor(0, 'gradient3', '#d97706', '#fef3c7', '#334155'),
    '#d97706'
  );
  assert.equal(
    samplePaletteColor(0.5, 'gradient3', '#d97706', '#fef3c7', '#334155'),
    '#fef3c7'
  );
  assert.equal(
    samplePaletteColor(1, 'gradient3', '#d97706', '#fef3c7', '#334155'),
    '#334155'
  );
});

test('selectBestRecorderMime prefers native MP4 and falls back to WebM cleanly', () => {
  const mp4Pick = selectBestRecorderMime((mime) => mime === 'video/mp4;codecs=avc1,mp4a');
  assert.deepEqual(mp4Pick, { mimeType: 'video/mp4;codecs=avc1,mp4a', isNativeMp4: true });

  const bareMp4Pick = selectBestRecorderMime(
    (mime) => mime === 'video/mp4' || mime === 'video/webm' || mime === 'video/webm;codecs=vp9,opus'
  );
  assert.deepEqual(bareMp4Pick, { mimeType: 'video/webm', isNativeMp4: false });

  const webmPick = selectBestRecorderMime((mime) => mime.startsWith('video/webm'));
  assert.deepEqual(webmPick, { mimeType: 'video/webm', isNativeMp4: false });

  const nonePick = selectBestRecorderMime(() => false);
  assert.deepEqual(nonePick, { mimeType: undefined, isNativeMp4: false });
});

test('buildExportFilename creates clean MP4 filenames', () => {
  assert.equal(
    buildExportFilename('Jejak Senja di Ujung Malam!', '1080p', 'mp4'),
    'jejak-senja-di-ujung-malam-1080p.mp4'
  );
  assert.equal(buildExportFilename('', '720p', 'mp4'), 'ty-visualizer-studio-720p.mp4');
});

test('computeVocalEnergy detects mid-range vocal attacks and ignores empty arrays', () => {
  assert.equal(computeVocalEnergy(new Uint8Array(0)), 0);
  const quiet = new Uint8Array(64).fill(0);
  assert.equal(computeVocalEnergy(quiet), 0);

  const vocalPeak = new Uint8Array(64).fill(10);
  for (let i = 10; i < 24; i++) vocalPeak[i] = 220;
  const energy = computeVocalEnergy(vocalPeak, 1.0);
  assert.ok(energy > 0.55, `Expected strong vocal energy, got ${energy}`);
});

