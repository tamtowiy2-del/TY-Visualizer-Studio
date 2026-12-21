import type { LyricLine, VisualizerSettings } from '../types/studio';
import { safeReadJson } from '../utils/api';
import { escapeSheetTitleForA1 } from '../utils/cloudHelpers';
import { formatLrcTimestamp, parseLrc, parseLrcTimestampInput, serializeLrc } from '../utils/lrc';

export interface SpreadsheetSummary {
  id: string;
  name: string;
  modifiedTime?: string;
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
}

const MAX_SHEET_LYRIC_ROWS = 2000;

export class SheetsAuthError extends Error {
  constructor(message = 'Sesi Google Sheets berakhir. Silakan hubungkan ulang akun Google.') {
    super(message);
    this.name = 'SheetsAuthError';
  }
}

async function fetchGoogleApi(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });
  if (res.status === 401) {
    throw new SheetsAuthError();
  }
  return res;
}

async function readGoogleErrorMessage(res: Response, fallback: string): Promise<string> {
  const parsed = await safeReadJson<{ error?: { message?: string } | string }>(res);
  const rawErr = parsed.data?.error;
  if (typeof rawErr === 'string' && rawErr.trim()) return rawErr.trim();
  if (rawErr && typeof rawErr === 'object' && typeof rawErr.message === 'string' && rawErr.message.trim()) {
    return rawErr.message.trim();
  }
  return fallback;
}

export async function listUserSpreadsheets(accessToken: string): Promise<SpreadsheetSummary[]> {
  const q = encodeURIComponent(
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime)');
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=30&orderBy=modifiedTime%20desc&fields=${fields}`;
  const res = await fetchGoogleApi(url, accessToken);
  if (!res.ok) {
    throw new Error(
      await readGoogleErrorMessage(res, 'Gagal memuat daftar spreadsheet dari Google Drive.')
    );
  }
  const parsed = await safeReadJson<{ files?: SpreadsheetSummary[] }>(res);
  if (parsed.parseFailed || !parsed.data) {
    throw new Error('Respons Google Drive tidak valid. Silakan coba lagi.');
  }
  return parsed.data.files || [];
}

export async function fetchSpreadsheetTabs(
  accessToken: string,
  spreadsheetId: string
): Promise<{ title: string; tabs: SheetTabInfo[] }> {
  const fields = encodeURIComponent('properties.title,sheets.properties(sheetId,title)');
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=${fields}`;
  const res = await fetchGoogleApi(url, accessToken);
  if (!res.ok) {
    throw new Error(
      await readGoogleErrorMessage(res, 'Gagal membaca daftar tab di Google Sheet tersebut.')
    );
  }
  const parsed = await safeReadJson<{
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(res);
  if (parsed.parseFailed || !parsed.data) {
    throw new Error('Respons metadata Google Sheets tidak valid. Silakan coba lagi.');
  }
  const tabs: SheetTabInfo[] = (parsed.data.sheets || [])
    .map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || '',
    }))
    .filter((t) => Boolean(t.title));
  return {
    title: parsed.data.properties?.title || 'Spreadsheet',
    tabs,
  };
}

export async function createProjectSpreadsheet(
  accessToken: string,
  settings: VisualizerSettings,
  lyrics: LyricLine[]
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; title: string }> {
  const sheetTitle = `TY Visualizer - ${(settings.songTitle || 'Proyek').slice(0, 60)}`;
  const createRes = await fetchGoogleApi(
    'https://sheets.googleapis.com/v4/spreadsheets',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: { title: sheetTitle },
        sheets: [
          { properties: { title: 'Lirik' } },
          { properties: { title: 'Metadata' } },
        ],
      }),
    }
  );
  if (!createRes.ok) {
    throw new Error(
      await readGoogleErrorMessage(createRes, 'Gagal membuat spreadsheet baru di Google Sheets.')
    );
  }
  const parsed = await safeReadJson<{
    spreadsheetId?: string;
    spreadsheetUrl?: string;
  }>(createRes);
  if (parsed.parseFailed || !parsed.data?.spreadsheetId) {
    throw new Error('Google Sheets tidak mengembalikan ID spreadsheet yang valid.');
  }
  const spreadsheetId = parsed.data.spreadsheetId;
  const spreadsheetUrl =
    parsed.data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;

  await writeProjectValuesToTabs(
    accessToken,
    spreadsheetId,
    'Lirik',
    settings,
    lyrics,
    'Metadata'
  );

  return {
    spreadsheetId,
    spreadsheetUrl,
    title: sheetTitle,
  };
}

export async function writeProjectValuesToTabs(
  accessToken: string,
  spreadsheetId: string,
  lyricsTabTitle: string,
  settings: VisualizerSettings,
  lyrics: LyricLine[],
  metadataTabTitle?: string
): Promise<void> {
  const limitedLyrics = lyrics.slice(0, MAX_SHEET_LYRIC_ROWS - 1);
  const lyricRows: string[][] = [
    ['Timestamp', 'Teks Lirik', 'Enhanced LRC (Per-Kata)'],
    ...limitedLyrics.map((line) => [
      formatLrcTimestamp(line.time),
      line.text,
      serializeLrc([line]),
    ]),
  ];

  const dataPayload: Array<{ range: string; values: string[][] }> = [
    {
      range: `${escapeSheetTitleForA1(lyricsTabTitle)}!A1:C${Math.max(2, lyricRows.length)}`,
      values: lyricRows,
    },
  ];

  if (metadataTabTitle) {
    const metaRows: string[][] = [
      ['Kunci', 'Nilai'],
      ['Judul Lagu', settings.songTitle || ''],
      ['Artis / Penyanyi', settings.artistName || ''],
      ['Watermark', settings.watermark || ''],
      ['Rasio Aspek', settings.aspectRatio || '16:9'],
      ['Mode Visualizer', settings.mode || 'radial'],
      ['Animasi Lirik', settings.lyricAnimation || 'karaoke'],
      ['Offset Vokal (ms)', String(settings.lyricTimingOffsetMs ?? 60)],
      ['Respons Vokal Real-Time', settings.lyricVocalSync ? 'Aktif' : 'Nonaktif'],
      ['Font Lirik', settings.lyricFont || 'Plus Jakarta Sans'],
      ['Partikel Aktif', Array.isArray(settings.particleTypes) ? settings.particleTypes.join(', ') : ''],
      ['Diperbarui', new Date().toISOString()],
    ];
    dataPayload.push({
      range: `${escapeSheetTitleForA1(metadataTabTitle)}!A1:B${metaRows.length}`,
      values: metaRows,
    });
  }

  // Clear lyrics range first so leftover rows from longer previous lyric lists don't linger
  const clearUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${escapeSheetTitleForA1(lyricsTabTitle)}!A1:C${MAX_SHEET_LYRIC_ROWS}`)}:clear`;
  const clearRes = await fetchGoogleApi(clearUrl, accessToken, { method: 'POST' });
  if (!clearRes.ok) {
    throw new Error(
      await readGoogleErrorMessage(clearRes, 'Gagal membersihkan rentang lama di Google Sheet.')
    );
  }

  // Use RAW so timestamps like [00:01.00] and lyrics starting with =/+/-/@ are never parsed as formulas
  const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`;
  const res = await fetchGoogleApi(updateUrl, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'RAW',
      data: dataPayload,
    }),
  });
  if (!res.ok) {
    throw new Error(
      await readGoogleErrorMessage(res, 'Gagal menyimpan data ke Google Sheet.')
    );
  }
}

export async function importLyricsFromSheetTab(
  accessToken: string,
  spreadsheetId: string,
  tabTitle: string
): Promise<LyricLine[]> {
  const range = `${escapeSheetTitleForA1(tabTitle)}!A1:C${MAX_SHEET_LYRIC_ROWS}`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`;
  const res = await fetchGoogleApi(url, accessToken);
  if (!res.ok) {
    throw new Error(
      await readGoogleErrorMessage(res, 'Gagal membaca baris lirik dari Google Sheet.')
    );
  }
  const parsed = await safeReadJson<{ values?: string[][] }>(res);
  if (parsed.parseFailed || !parsed.data) {
    throw new Error('Respons data lirik dari Google Sheets tidak valid.');
  }
  const rows = parsed.data.values || [];
  if (rows.length === 0) return [];

  // Skip header row if it looks like our header or generic Timestamp/Teks columns
  const startIdx =
    rows[0] && /timestamp|waktu|time/i.test(String(rows[0][0] || '')) ? 1 : 0;

  const reconstructedLines: string[] = [];
  for (let i = startIdx; i < rows.length; i++) {
    const row = rows[i] || [];
    const colA = String(row[0] || '').trim();
    const colB = String(row[1] || '').trim();
    const colC = String(row[2] || '').trim();

    if (colC && /^\[\d{1,2}:\d{2}/.test(colC)) {
      reconstructedLines.push(colC);
      continue;
    }
    if (!colA && !colB) continue;

    if (colB) {
      const parsedTime = parseLrcTimestampInput(colA);
      if (parsedTime !== null) {
        reconstructedLines.push(`${formatLrcTimestamp(parsedTime)} ${colB}`);
      } else {
        reconstructedLines.push(colB);
      }
    } else if (colA) {
      reconstructedLines.push(colA);
    }
  }

  return parseLrc(reconstructedLines.join('\n'));
}
