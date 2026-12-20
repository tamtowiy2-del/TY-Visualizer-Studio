import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_NAME,
  BACKGROUND_PRESETS,
  DEFAULT_SETTINGS,
  FONT_FAMILY_MAP,
  FONT_OPTIONS,
  LYRIC_ANIMATION_OPTIONS,
  PARTICLE_OPTIONS,
  STUDIO_PRESETS,
} from './presets';
import {
  ALL_THEMES,
  DARK_THEMES,
  getThemeById,
  getThemesByMode,
  LIGHT_THEMES,
} from './themes';

test('app branding defaults to TY Visualizer Studio', () => {
  assert.equal(APP_NAME, 'TY Visualizer Studio');
  assert.equal(DEFAULT_SETTINGS.watermark, 'TY Visualizer Studio');
  assert.equal(DEFAULT_SETTINGS.songTitle, 'Kepergianmu');
  assert.equal(DEFAULT_SETTINGS.artistName, 'TY');
});

test('studio catalog includes >=10 quick presets covering 10 distinct visualizer modes', () => {
  assert.ok(STUDIO_PRESETS.length >= 10, `Expected >=10 presets, got ${STUDIO_PRESETS.length}`);
  const ids = new Set(STUDIO_PRESETS.map((p) => p.id));
  assert.equal(ids.size, STUDIO_PRESETS.length, 'Preset IDs must be unique');

  const modes = new Set(STUDIO_PRESETS.map((p) => p.settings.mode));
  assert.equal(modes.size, 10, `Expected 10 visualizer modes across presets, got ${modes.size}`);

  const bgIds = new Set(BACKGROUND_PRESETS.map((b) => b.id));
  const fontKeys = new Set(FONT_OPTIONS.map((f) => f.value));
  for (const preset of STUDIO_PRESETS) {
    if (preset.settings.bgPreset) {
      assert.ok(bgIds.has(preset.settings.bgPreset), `Invalid bgPreset in ${preset.id}`);
    }
    if (preset.settings.titleFont) {
      assert.ok(fontKeys.has(preset.settings.titleFont), `Invalid titleFont in ${preset.id}`);
    }
    if (preset.settings.artistFont) {
      assert.ok(fontKeys.has(preset.settings.artistFont), `Invalid artistFont in ${preset.id}`);
    }
    if (preset.settings.lyricFont) {
      assert.ok(fontKeys.has(preset.settings.lyricFont), `Invalid lyricFont in ${preset.id}`);
    }
  }
});

test('atmospheric background presets equal 10 unique options', () => {
  assert.equal(BACKGROUND_PRESETS.length, 10);
  const ids = new Set(BACKGROUND_PRESETS.map((b) => b.id));
  assert.equal(ids.size, 10);
});

test('font catalog provides >=15 fonts mapped cleanly to CSS font stacks', () => {
  assert.ok(FONT_OPTIONS.length >= 15, `Expected >=15 fonts, got ${FONT_OPTIONS.length}`);
  for (const opt of FONT_OPTIONS) {
    assert.ok(
      typeof FONT_FAMILY_MAP[opt.value] === 'string' && FONT_FAMILY_MAP[opt.value].length > 3,
      `Missing font stack for ${opt.value}`
    );
  }
});

test('theme system provides >=6 dark and >=6 light unique color palettes', () => {
  assert.ok(DARK_THEMES.length >= 6);
  assert.ok(LIGHT_THEMES.length >= 6);
  assert.equal(new Set(ALL_THEMES.map((t) => t.id)).size, ALL_THEMES.length);
  assert.equal(getThemesByMode('dark').length, DARK_THEMES.length);
  assert.equal(getThemesByMode('light').length, LIGHT_THEMES.length);
  assert.equal(getThemeById('non-existent').id, DARK_THEMES[0].id);
  assert.equal(getThemeById('light-cyan').mode, 'light');
});

test('lyric animations include >=10 unique modes including karaoke', () => {
  assert.ok(
    LYRIC_ANIMATION_OPTIONS.length >= 10,
    `Expected >=10 lyric animations, got ${LYRIC_ANIMATION_OPTIONS.length}`
  );
  const values = new Set(LYRIC_ANIMATION_OPTIONS.map((o) => o.value));
  assert.equal(values.size, LYRIC_ANIMATION_OPTIONS.length);
  assert.ok(values.has('karaoke'), 'Expected karaoke lyric animation');
});

test('particle catalog includes >=8 unique types and presets reference valid particles', () => {
  assert.ok(
    PARTICLE_OPTIONS.length >= 8,
    `Expected >=8 particle types, got ${PARTICLE_OPTIONS.length}`
  );
  const validParticles = new Set(PARTICLE_OPTIONS.map((p) => p.id));
  assert.equal(validParticles.size, PARTICLE_OPTIONS.length);
  assert.ok(
    DEFAULT_SETTINGS.particleTypes.length >= 1,
    'DEFAULT_SETTINGS.particleTypes must not be empty'
  );
  for (const pt of DEFAULT_SETTINGS.particleTypes) {
    assert.ok(validParticles.has(pt), `Invalid default particleType: ${pt}`);
  }
  for (const preset of STUDIO_PRESETS) {
    if (preset.settings.particleTypes) {
      for (const pt of preset.settings.particleTypes) {
        assert.ok(validParticles.has(pt), `Invalid particleType ${pt} in ${preset.id}`);
      }
    }
  }
});

