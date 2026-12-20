import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addLyricLine,
  buildTimedWords,
  findActiveLyricIndex,
  formatLrcTimestamp,
  getLyricTransitionProgress,
  getLyricWordProgress,
  parseLrc,
  parseLrcTimestampInput,
  serializeLrc,
  shiftAllLyrics,
  shiftLyricLine,
  tapSyncLyricLine,
  updateLyricLine,
} from './lrc';

test('formatLrcTimestamp formats mm:ss.xx accurately including carry rollover', () => {
  assert.equal(formatLrcTimestamp(0), '[00:00.00]');
  assert.equal(formatLrcTimestamp(12.4), '[00:12.40]');
  assert.equal(formatLrcTimestamp(75.05), '[01:15.05]');
  assert.equal(formatLrcTimestamp(59.999), '[01:00.00]');
  assert.equal(formatLrcTimestamp(-5), '[00:00.00]');
});

test('parseLrc parses timestamped lyrics and skips metadata tags', () => {
  const input = `[ti:Jejak Senja]
[ar:Senandika]
[00:05.20] Langit mulai meredup
[00:01.00] Intro lembut`;
  const lines = parseLrc(input);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].time, 1);
  assert.equal(lines[0].text, 'Intro lembut');
  assert.equal(lines[1].time, 5.2);
  assert.equal(lines[1].text, 'Langit mulai meredup');
});

test('parseLrc assigns spaced timestamps for plain text lyrics', () => {
  const lines = parseLrc('Baris pertama\nBaris kedua\nBaris ketiga');
  assert.equal(lines.length, 3);
  assert.equal(lines[0].time, 0);
  assert.equal(lines[1].time, 4);
  assert.equal(lines[2].time, 8);
});

test('shiftLyricLine, shiftAllLyrics, and tapSyncLyricLine maintain chronological order', () => {
  const initial = [
    { id: 'a', time: 2, text: 'A' },
    { id: 'b', time: 5, text: 'B' },
  ];
  const shiftedOne = shiftLyricLine(initial, 'b', -4);
  assert.equal(shiftedOne[0].id, 'b');
  assert.equal(shiftedOne[0].time, 1);

  const clamped = shiftAllLyrics(initial, -3);
  assert.equal(clamped[0].time, 0);
  assert.equal(clamped[1].time, 2);

  const tapped = tapSyncLyricLine(initial, 'a', 8.35);
  assert.equal(tapped[0].id, 'b');
  assert.equal(tapped[1].id, 'a');
  assert.equal(tapped[1].time, 8.35);
});

test('findActiveLyricIndex and transition progress track active lyric', () => {
  const lines = [
    { id: '1', time: 1, text: 'One' },
    { id: '2', time: 5, text: 'Two' },
  ];
  assert.equal(findActiveLyricIndex(lines, 0.5), -1);
  assert.equal(findActiveLyricIndex(lines, 2), 0);
  assert.equal(findActiveLyricIndex(lines, 5.5), 1);

  const prog = getLyricTransitionProgress(lines, 0, 1.0);
  assert.equal(prog.opacity, 0);
  const mid = getLyricTransitionProgress(lines, 0, 2.5);
  assert.equal(mid.opacity, 1);
});

test('serializeLrc round-trips sorted LRC lines', () => {
  const out = serializeLrc([
    { id: '2', time: 10, text: 'Kedua' },
    { id: '1', time: 2.5, text: 'Pertama' },
  ]);
  assert.equal(out, '[00:02.50] Pertama\n[00:10.00] Kedua');
});

test('parseLrcTimestampInput parses mm:ss.xx, brackets, mm:ss, seconds, and rejects invalid inputs', () => {
  assert.equal(parseLrcTimestampInput('01:12.50'), 72.5);
  assert.equal(parseLrcTimestampInput('[01:12.50]'), 72.5);
  assert.equal(parseLrcTimestampInput('0:05'), 5);
  assert.equal(parseLrcTimestampInput('12.5'), 12.5);
  assert.equal(parseLrcTimestampInput('  00:00.00  '), 0);
  assert.equal(parseLrcTimestampInput(''), null);
  assert.equal(parseLrcTimestampInput('abc'), null);
  assert.equal(parseLrcTimestampInput('01:99'), null);
  assert.equal(parseLrcTimestampInput('-3'), null);
});

test('updateLyricLine and addLyricLine edit inline and preserve chronological sorting', () => {
  const initial = [
    { id: 'a', time: 2, text: 'Pertama' },
    { id: 'b', time: 8, text: 'Kedua' },
  ];
  const editedText = updateLyricLine(initial, 'a', { text: 'Pertama (Edit)' });
  assert.equal(editedText[0].text, 'Pertama (Edit)');
  assert.equal(editedText[0].time, 2);

  const editedTime = updateLyricLine(editedText, 'b', { time: 0.5 });
  assert.equal(editedTime[0].id, 'b');
  assert.equal(editedTime[0].time, 0.5);
  assert.equal(editedTime[1].id, 'a');

  const { lines: added, addedId } = addLyricLine(editedTime, 5, 'Akhir');
  assert.equal(added.length, 3);
  assert.equal(added[2].id, addedId);
  assert.equal(added[2].text, 'Akhir');
  assert.equal(added[2].time, 5);
  assert.notEqual(added[2].id, 'a');
  assert.notEqual(added[2].id, 'b');
});

test('getLyricTransitionProgress reports lineDuration, karaoke lineProgress, and snappy karaoke attack', () => {
  const lines = [
    { id: '1', time: 2, text: 'Halo dunia' },
    { id: '2', time: 6, text: 'Baris kedua' },
  ];
  const start = getLyricTransitionProgress(lines, 0, 2, 'karaoke');
  assert.equal(start.lineDuration, 4);
  assert.equal(start.lineProgress, 0);
  // Karaoke reaches full opacity in <=0.06s so word #1 never lags behind vocal onset
  const fast = getLyricTransitionProgress(lines, 0, 2.08, 'karaoke');
  assert.equal(fast.opacity, 1);

  const mid = getLyricTransitionProgress(lines, 0, 4, 'karaoke');
  assert.equal(mid.lineDuration, 4);
  assert.equal(mid.lineProgress, 0.5);

  const end = getLyricTransitionProgress(lines, 0, 6, 'karaoke');
  assert.equal(end.lineProgress, 1);
});

test('parseLrc and serializeLrc support Enhanced LRC word-by-word timestamps', () => {
  const raw = '[00:01.00] <00:01.00>Malam <00:01.50>mulai <00:02.10>sunyi';
  const lines = parseLrc(raw);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, 'Malam mulai sunyi');
  assert.equal(lines[0].words?.length, 3);
  assert.equal(lines[0].words?.[0].time, 1);
  assert.equal(lines[0].words?.[1].time, 1.5);
  assert.equal(lines[0].words?.[2].time, 2.1);

  // Shifting line shifts word timestamps identically
  const shifted = shiftLyricLine(lines, lines[0].id, 2);
  assert.equal(shifted[0].time, 3);
  assert.equal(shifted[0].words?.[1].time, 3.5);

  // Spelling correction preserves exact per-word timings
  const fixedSpelling = updateLyricLine(shifted, shifted[0].id, { text: 'Malam mulai sepi' });
  assert.equal(fixedSpelling[0].words?.[2].text, 'sepi');
  assert.equal(fixedSpelling[0].words?.[2].time, 4.1);

  assert.equal(
    serializeLrc(fixedSpelling),
    '[00:03.00] <00:03.00>Malam <00:03.50>mulai <00:04.10>sepi'
  );
});

test('getLyricWordProgress tracks exact Enhanced LRC words and syllable-weighted fallback tightly', () => {
  const exactLines = parseLrc('[00:01.00] <00:01.00>Aku <00:01.40>rindu <00:02.20>kamu\n[00:04.00] Next');
  const prog1 = getLyricWordProgress(exactLines, 0, 1.2);
  assert.equal(prog1.isWordExact, true);
  assert.equal(prog1.activeWordIndex, 0);
  assert.ok(Math.abs(prog1.activeWordProgress - 0.5) < 0.05);

  const prog2 = getLyricWordProgress(exactLines, 0, 1.8);
  assert.equal(prog2.activeWordIndex, 1);
  assert.ok(Math.abs(prog2.activeWordProgress - 0.5) < 0.05);

  // Plain line with a very long 10s gap caps active singing span so karaoke doesn't drag
  const plainLine = { id: 'p1', time: 0, text: 'di perjalanan malam' };
  const timed = buildTimedWords(plainLine, 10);
  assert.equal(timed.length, 3);
  assert.equal(timed[0].isExact, false);
  // Short word 'di' should be shorter than multi-syllable 'perjalanan'
  assert.ok(timed[0].end - timed[0].start < timed[1].end - timed[1].start);
  // Singing span finishes well before the 10s gap ends
  assert.ok(timed[timed.length - 1].end < 5.5);
});


