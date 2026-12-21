import assert from 'node:assert/strict';
import test from 'node:test';
import type { VisualizerSettings } from '../types/studio';
import {
  escapeSheetTitleForA1,
  isMissingFirestoreIndexError,
  sanitizeSettingsForCloud,
  sortProjectsByUpdatedDesc,
} from './cloudHelpers.ts';

test('sanitizeSettingsForCloud strips undefined values and clamps strings & enums', () => {
  const dirty = {
    songTitle: 'A'.repeat(200),
    artistName: 'B'.repeat(180),
    watermark: 'W'.repeat(120),
    aspectRatio: '4:3',
    mode: '',
    particleTypes: ['snow', 123, undefined, 'sparkle'],
    extraUndefined: undefined,
    nested: { keep: 1, drop: undefined },
  } as unknown as VisualizerSettings;

  const clean = sanitizeSettingsForCloud(dirty) as unknown as Record<string, unknown>;
  assert.equal((clean.songTitle as string).length, 140);
  assert.equal((clean.artistName as string).length, 120);
  assert.equal((clean.watermark as string).length, 80);
  assert.equal(clean.aspectRatio, '16:9');
  assert.equal(clean.mode, 'radial');
  assert.deepEqual(clean.particleTypes, ['snow', 'sparkle']);
  assert.equal('extraUndefined' in clean, false);
  assert.deepEqual(clean.nested, { keep: 1 });
});

test('sanitizeSettingsForCloud caps settings map size at 80 keys for Firestore rules', () => {
  const huge: Record<string, unknown> = {
    songTitle: 'Kepergianmu',
    artistName: 'TY',
    watermark: '',
    aspectRatio: '16:9',
    mode: 'radial',
    particleTypes: [],
  };
  for (let i = 0; i < 100; i++) {
    huge[`k${i}`] = i;
  }
  const clean = sanitizeSettingsForCloud(huge as unknown as VisualizerSettings);
  assert.equal(Object.keys(clean).length, 80);
});

test('sortProjectsByUpdatedDesc handles Timestamp.toMillis, seconds, and missing timestamps', () => {
  const sorted = sortProjectsByUpdatedDesc([
    { id: 'old', updatedAt: { seconds: 100 } },
    { id: 'none', updatedAt: null, createdAt: null },
    { id: 'newest', updatedAt: { toMillis: () => 500_000 } },
    { id: 'mid', updatedAt: { seconds: 250 } },
  ]);
  assert.deepEqual(
    sorted.map((p) => p.id),
    ['newest', 'mid', 'old', 'none']
  );
});

test('isMissingFirestoreIndexError detects failed-precondition and index message', () => {
  assert.equal(isMissingFirestoreIndexError({ code: 'failed-precondition' }), true);
  assert.equal(
    isMissingFirestoreIndexError(new Error('The query requires an index.')),
    true
  );
  assert.equal(isMissingFirestoreIndexError({ code: 'permission-denied' }), false);
  assert.equal(isMissingFirestoreIndexError(null), false);
});

test('escapeSheetTitleForA1 quotes single apostrophes safely', () => {
  assert.equal(escapeSheetTitleForA1('Lirik'), "'Lirik'");
  assert.equal(escapeSheetTitleForA1("TY's Song"), "'TY''s Song'");
});
