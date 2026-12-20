import type { LyricAnimation, LyricLine, LyricWord } from '../types/studio';
import { clamp } from './studioMath';

let lyricCounter = 1;

function nextId(): string {
  lyricCounter += 1;
  return `lyr-${lyricCounter}-${Date.now().toString(36)}`;
}

function parseTimestampParts(minsStr: string, secsStr: string, fracRaw = '0'): number {
  const mins = Number.parseInt(minsStr, 10);
  const secs = Number.parseInt(secsStr, 10);
  const frac =
    fracRaw.length === 1
      ? Number.parseInt(fracRaw, 10) / 10
      : fracRaw.length === 2
        ? Number.parseInt(fracRaw, 10) / 100
        : Number.parseInt(fracRaw.slice(0, 3), 10) / 1000;
  return Number((mins * 60 + secs + frac).toFixed(2));
}

function formatWordTag(seconds: number): string {
  return formatLrcTimestamp(seconds).replace(/^\[/, '<').replace(/\]$/, '>');
}

export function formatLrcTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const secs = Math.floor(rem);
  const hundredths = Math.round((rem - secs) * 100);
  if (hundredths >= 100) {
    const carried = secs + 1;
    if (carried >= 60) {
      return `[${String(mins + 1).padStart(2, '0')}:00.00]`;
    }
    return `[${String(mins).padStart(2, '0')}:${String(carried).padStart(2, '0')}.00]`;
  }
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}]`;
}

/**
 * Parses inline Enhanced LRC word tags like:
 * "<00:12.40>Malam <00:12.88>mulai <00:13.42>sunyi"
 * Also handles untagged leading word before the first <...> tag.
 */
function parseEnhancedWords(content: string, lineTime: number): {
  cleanText: string;
  words?: LyricWord[];
} {
  const wordTagRegex = /<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>/g;
  const matches = [...content.matchAll(wordTagRegex)];
  if (matches.length === 0) {
    return { cleanText: content.trim() };
  }

  const words: LyricWord[] = [];
  // Capture optional untagged text before the very first <...> tag
  const leadingRaw = content.slice(0, matches[0].index ?? 0).trim();
  if (leadingRaw) {
    const leadingTokens = leadingRaw.split(/\s+/).filter(Boolean);
    const firstTagTime = parseTimestampParts(matches[0][1], matches[0][2], matches[0][3] || '0');
    const span = Math.max(0.12, firstTagTime - lineTime);
    leadingTokens.forEach((tok, idx) => {
      words.push({
        time: Number((lineTime + (idx / leadingTokens.length) * span).toFixed(2)),
        text: tok,
      });
    });
  }

  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const startIdx = (m.index ?? 0) + m[0].length;
    const endIdx = i + 1 < matches.length ? (matches[i + 1].index ?? content.length) : content.length;
    const rawSegment = content.slice(startIdx, endIdx).trim();
    if (!rawSegment) continue;

    const wordTime = parseTimestampParts(m[1], m[2], m[3] || '0');
    const tokens = rawSegment.split(/\s+/).filter(Boolean);
    if (tokens.length === 1) {
      words.push({ time: wordTime, text: tokens[0] });
    } else {
      const nextTime =
        i + 1 < matches.length
          ? parseTimestampParts(matches[i + 1][1], matches[i + 1][2], matches[i + 1][3] || '0')
          : wordTime + tokens.length * 0.38;
      const segSpan = Math.max(0.16, nextTime - wordTime);
      tokens.forEach((tok, idx) => {
        words.push({
          time: Number((wordTime + (idx / tokens.length) * segSpan).toFixed(2)),
          text: tok,
        });
      });
    }
  }

  if (words.length === 0) {
    return { cleanText: content.replace(wordTagRegex, '').trim() };
  }

  words.sort((a, b) => a.time - b.time);
  return {
    cleanText: words.map((w) => w.text).join(' '),
    words,
  };
}

export function parseLrc(rawText: string): LyricLine[] {
  if (!rawText || !rawText.trim()) return [];

  const lines = rawText.split(/\r?\n/);
  const timestampRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  const parsed: LyricLine[] = [];
  let hasAnyTimestamp = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^\[(ar|ti|al|by|offset|length|re|ve):.*\]$/i.test(line)) {
      continue;
    }

    const matches = [...line.matchAll(timestampRegex)];
    if (matches.length > 0) {
      hasAnyTimestamp = true;
      const rawContent = line.replace(timestampRegex, '').trim();
      for (const match of matches) {
        const time = parseTimestampParts(match[1], match[2], match[3] || '0');
        const { cleanText, words } = parseEnhancedWords(rawContent, time);
        const shiftDelta =
          words && words.length > 0 && matches.length > 1
            ? time - words[0].time
            : 0;
        const alignedWords =
          words && words.length > 0
            ? words.map((w) => ({
                ...w,
                time: Number(Math.max(0, w.time + shiftDelta).toFixed(2)),
              }))
            : undefined;
        parsed.push({
          id: nextId(),
          time,
          text: cleanText || '♪',
          words: alignedWords,
        });
      }
    }
  }

  if (hasAnyTimestamp) {
    return parsed.sort((a, b) => a.time - b.time);
  }

  // Fallback for plain text lyrics (assign gentle default spacing of 4 seconds)
  return lines
    .map((line) => line.trim())
    .filter(Boolean)
    .map((text, idx) => ({
      id: nextId(),
      time: idx * 4,
      text,
    }));
}

export function serializeLrc(lines: LyricLine[]): string {
  return [...lines]
    .sort((a, b) => a.time - b.time)
    .map((line) => {
      if (line.words && line.words.length > 0) {
        const enhanced = line.words
          .map((w) => `${formatWordTag(w.time)}${w.text}`)
          .join(' ');
        return `${formatLrcTimestamp(line.time)} ${enhanced}`;
      }
      return `${formatLrcTimestamp(line.time)} ${line.text}`;
    })
    .join('\n');
}

function shiftLineWords(words: LyricWord[] | undefined, deltaSeconds: number): LyricWord[] | undefined {
  if (!words || words.length === 0) return undefined;
  return words.map((w) => ({
    ...w,
    time: Number(Math.max(0, w.time + deltaSeconds).toFixed(2)),
    endTime:
      w.endTime !== undefined
        ? Number(Math.max(0, w.endTime + deltaSeconds).toFixed(2))
        : undefined,
  }));
}

export function shiftLyricLine(
  lines: LyricLine[],
  id: string,
  deltaSeconds: number
): LyricLine[] {
  const updated = lines.map((line) => {
    if (line.id !== id) return line;
    const nextTime = Number(Math.max(0, line.time + deltaSeconds).toFixed(2));
    const actualDelta = nextTime - line.time;
    return {
      ...line,
      time: nextTime,
      words: shiftLineWords(line.words, actualDelta),
    };
  });
  return updated.sort((a, b) => a.time - b.time);
}

export function shiftAllLyrics(
  lines: LyricLine[],
  deltaSeconds: number
): LyricLine[] {
  return lines
    .map((line) => {
      const nextTime = Number(Math.max(0, line.time + deltaSeconds).toFixed(2));
      const actualDelta = nextTime - line.time;
      return {
        ...line,
        time: nextTime,
        words: shiftLineWords(line.words, actualDelta),
      };
    })
    .sort((a, b) => a.time - b.time);
}

export function tapSyncLyricLine(
  lines: LyricLine[],
  id: string,
  currentTime: number
): LyricLine[] {
  const safeTime = Number(clamp(currentTime, 0, 36000).toFixed(2));
  return lines
    .map((line) => {
      if (line.id !== id) return line;
      const actualDelta = safeTime - line.time;
      return {
        ...line,
        time: safeTime,
        words: shiftLineWords(line.words, actualDelta),
      };
    })
    .sort((a, b) => a.time - b.time);
}

export function parseLrcTimestampInput(raw: string): number | null {
  const cleaned = raw.trim().replace(/^\[|\]$/g, '');
  if (!cleaned) return null;
  const mmss = cleaned.match(/^(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?$/);
  if (mmss) {
    const mins = Number.parseInt(mmss[1], 10);
    const secs = Number.parseInt(mmss[2], 10);
    if (secs >= 60) return null;
    const fracRaw = mmss[3] || '0';
    const frac =
      fracRaw.length === 1
        ? Number.parseInt(fracRaw, 10) / 10
        : fracRaw.length === 2
          ? Number.parseInt(fracRaw, 10) / 100
          : Number.parseInt(fracRaw.slice(0, 3), 10) / 1000;
    return Number(clamp(mins * 60 + secs + frac, 0, 36000).toFixed(2));
  }
  const asSeconds = Number(cleaned.replace(',', '.'));
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Number(clamp(asSeconds, 0, 36000).toFixed(2));
  }
  return null;
}

export function updateLyricLine(
  lines: LyricLine[],
  id: string,
  patch: { text?: string; time?: number }
): LyricLine[] {
  const updated = lines.map((line) => {
    if (line.id !== id) return line;
    const nextTime =
      patch.time !== undefined
        ? Number(clamp(patch.time, 0, 36000).toFixed(2))
        : line.time;
    const timeDelta = nextTime - line.time;
    const nextText = patch.text !== undefined ? patch.text : line.text;

    let nextWords = shiftLineWords(line.words, timeDelta);
    if (patch.text !== undefined && nextWords && nextWords.length > 0) {
      const tokens = nextText.trim().split(/\s+/).filter(Boolean);
      if (tokens.length === 0) {
        nextWords = undefined;
      } else if (tokens.length === nextWords.length) {
        // Keep exact per-word timings when only spelling was corrected
        nextWords = nextWords.map((w, idx) => ({ ...w, text: tokens[idx] }));
      } else {
        // Redistribute smoothly across the existing line word span
        const startT = nextWords[0].time;
        const lastWord = nextWords[nextWords.length - 1];
        const endT = Math.max(startT + 0.6, lastWord.endTime ?? lastWord.time + 0.55);
        const span = endT - startT;
        const weights = tokens.map(estimateWordWeight);
        const totalWeight = weights.reduce((acc, v) => acc + v, 0) || 1;
        let cursor = startT;
        nextWords = tokens.map((tok, idx) => {
          const w = { time: Number(cursor.toFixed(2)), text: tok };
          cursor += (weights[idx] / totalWeight) * span;
          return w;
        });
      }
    }

    return { ...line, time: nextTime, text: nextText, words: nextWords };
  });
  return patch.time !== undefined
    ? updated.sort((a, b) => a.time - b.time)
    : updated;
}

export function addLyricLine(
  lines: LyricLine[],
  timeSeconds: number,
  text = 'Baris lirik baru'
): { lines: LyricLine[]; addedId: string } {
  const id = nextId();
  const safeTime = Number(clamp(timeSeconds, 0, 36000).toFixed(2));
  const nextLines = [...lines, { id, time: safeTime, text }].sort(
    (a, b) => a.time - b.time
  );
  return { lines: nextLines, addedId: id };
}

export function findActiveLyricIndex(
  lines: LyricLine[],
  currentTime: number
): number {
  if (lines.length === 0) return -1;
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].time <= currentTime) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

export interface TimedWord {
  text: string;
  start: number; // seconds
  end: number; // seconds
  isExact: boolean;
}

/**
 * Estimates relative singing duration weight for a word in Indonesian/English.
 * Uses vowel-cluster syllable approximation + brief breath weight after punctuation.
 */
export function estimateWordWeight(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-zà-öø-ÿ]/gi, '');
  if (!clean) return 0.45;
  const vowelClusters = clean.match(/[aiueoy]+/gi);
  const syllables = Math.max(1, vowelClusters ? vowelClusters.length : 1);
  const lenBonus = Math.min(0.9, clean.length * 0.06);
  const pauseBonus = /[,;:.!?—-]$/.test(word.trim()) ? 0.5 : 0;
  return syllables * 0.95 + lenBonus + pauseBonus;
}

/**
 * Builds word-level start/end timings for any lyric line.
 * Uses exact Enhanced LRC timestamps when available; otherwise uses
 * syllable-weighted singing spans capped tightly so karaoke never lags or drags.
 */
export function buildTimedWords(
  line: LyricLine,
  lineDuration: number
): TimedWord[] {
  const safeDuration = Math.max(0.45, lineDuration);

  if (line.words && line.words.length > 0) {
    const lineEnd = line.time + safeDuration;
    return line.words.map((w, idx) => {
      const nextWord = line.words![idx + 1];
      const fallbackWordEnd = nextWord
        ? Math.max(w.time + 0.08, nextWord.time)
        : Math.min(lineEnd, w.time + Math.max(0.32, estimateWordWeight(w.text) * 0.44));
      const end = w.endTime !== undefined
        ? Math.max(w.time + 0.08, w.endTime)
        : fallbackWordEnd;
      return {
        text: w.text,
        start: w.time,
        end: Math.max(w.time + 0.08, end),
        isExact: true,
      };
    });
  }

  const tokens = line.text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const weights = tokens.map(estimateWordWeight);
  const totalWeight = weights.reduce((acc, v) => acc + v, 0) || 1;
  // Cap active singing span tightly so highlight finishes as singer finishes phrase
  // instead of dragging slowly across long instrumental tails.
  const naturalPhraseDuration = totalWeight * 0.34;
  const activeSpan = clamp(
    Math.min(safeDuration * 0.9, naturalPhraseDuration * 1.15),
    Math.min(safeDuration * 0.85, 0.45),
    safeDuration * 0.92
  );

  let cursor = line.time;
  return tokens.map((token, idx) => {
    const dur = (weights[idx] / totalWeight) * activeSpan;
    const start = cursor;
    const end = start + Math.max(0.08, dur);
    cursor = end;
    return { text: token, start, end, isExact: false };
  });
}

export interface LyricWordProgress {
  words: TimedWord[];
  activeWordIndex: number;
  activeWordProgress: number; // 0..1 within active word
  charProgress: number; // 0..1 across full line character length
  isWordExact: boolean;
}

export function getLyricWordProgress(
  lines: LyricLine[],
  activeIndex: number,
  currentTime: number
): LyricWordProgress {
  if (activeIndex < 0 || activeIndex >= lines.length) {
    return {
      words: [],
      activeWordIndex: -1,
      activeWordProgress: 0,
      charProgress: 0,
      isWordExact: false,
    };
  }
  const line = lines[activeIndex];
  const next = lines[activeIndex + 1];
  const lineDuration = next ? Math.max(0.5, next.time - line.time) : 6;
  const words = buildTimedWords(line, lineDuration);
  if (words.length === 0) {
    return {
      words: [],
      activeWordIndex: -1,
      activeWordProgress: 0,
      charProgress: 0,
      isWordExact: false,
    };
  }

  let activeWordIndex = -1;
  let activeWordProgress = 0;

  if (currentTime < words[0].start) {
    activeWordIndex = -1;
    activeWordProgress = 0;
  } else {
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (currentTime >= w.start && currentTime < w.end) {
        activeWordIndex = i;
        activeWordProgress = clamp((currentTime - w.start) / Math.max(0.06, w.end - w.start), 0, 1);
        break;
      }
      if (currentTime >= w.end) {
        activeWordIndex = i;
        activeWordProgress = 1;
      }
    }
  }

  // Convert word index + intra-word progress into character progress (0..1)
  const totalChars = words.reduce((acc, w, idx) => acc + w.text.length + (idx > 0 ? 1 : 0), 0) || 1;
  let coveredChars = 0;
  if (activeWordIndex >= 0) {
    for (let i = 0; i < activeWordIndex; i++) {
      coveredChars += words[i].text.length + 1;
    }
    coveredChars += words[activeWordIndex].text.length * activeWordProgress;
  }

  return {
    words,
    activeWordIndex,
    activeWordProgress,
    charProgress: clamp(coveredChars / totalChars, 0, 1),
    isWordExact: words[0].isExact,
  };
}

export function getLyricTransitionProgress(
  lines: LyricLine[],
  activeIndex: number,
  currentTime: number,
  animationMode?: LyricAnimation
): {
  opacity: number;
  elapsed: number;
  remaining: number;
  lineDuration: number;
  lineProgress: number;
} {
  if (activeIndex < 0 || activeIndex >= lines.length) {
    return { opacity: 0, elapsed: 0, remaining: 0, lineDuration: 0, lineProgress: 0 };
  }
  const current = lines[activeIndex];
  const next = lines[activeIndex + 1];
  const elapsed = Math.max(0, currentTime - current.time);
  const lineDuration = next ? Math.max(0.5, next.time - current.time) : 6;
  const remaining = Math.max(0, lineDuration - elapsed);
  const lineProgress = clamp(elapsed / lineDuration, 0, 1);

  // Ultra-snappy fade-in so sung words never lag behind vocal attack
  const fadeInDuration = animationMode === 'karaoke' ? 0.06 : 0.12;
  const fadeOutDuration = animationMode === 'karaoke' ? 0.1 : 0.14;

  let opacity = 1;
  if (elapsed < fadeInDuration) {
    opacity = elapsed / fadeInDuration;
  } else if (next && remaining < fadeOutDuration) {
    opacity = remaining / fadeOutDuration;
  } else if (!next && elapsed > 6.5) {
    opacity = Math.max(0, 1 - (elapsed - 6.5) / 1.2);
  }

  return {
    opacity: clamp(opacity, 0, 1),
    elapsed,
    remaining,
    lineDuration,
    lineProgress,
  };
}

export function downloadLrcFile(lines: LyricLine[], filename: string): void {
  const content = serializeLrc(lines);
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const safeBase = filename.replace(/\.[^/.]+$/, '').trim() || 'lirik-studio';
  anchor.href = url;
  anchor.download = `${safeBase}.lrc`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
