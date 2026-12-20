import type { LyricLine, VisualizerSettings } from '../types/studio';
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

export class SheetsAuthError extends Error {
  constructor(message = 'Sesi Google Sheets berakhir. Silakan hubungkan ulang akun Google.') {
    super(message);
    this.name = 'SheetsAuthError';
  }
}

async function fetchGoogleApi(url: string, accessToken: string, init?: RequestInit): Promise<Response> {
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

function escapeSheetTitleForA1(sheetTitle: string): string {
  return `'${sheetTitle.replace(/'/g, "''")}'`;
}

export async function listUserSpreadsheets(accessToken: string): Promise<SpreadsheetSummary[]> {
  const q = encodeURIComponent(
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime)');
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=30&orderBy=modifiedTime%20desc&fields=${fields}`;
  const res = await fetchGoogleApi(url, accessToken);
  if (!res.ok) {
    throw new Error('Gagal memuat daftar spreadsheet dari Google Drive.');
  }
  const data = (await res.json()) as { files?: SpreadsheetSummary[] };
  return data.files || [];
}

export async function fetchSpreadsheetTabs(
  accessToken: string,
  spreadsheetId: string
): Promise<{ title: string; tabs: SheetTabInfo[] }> {
  const fields = encodeURIComponent('properties.title,sheets.properties(sheetId,title)');
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=${fields}`;
  const res = await fetchGoogleApi(url, accessToken);
  if (!res.ok) {
    throw new Error('Gagal membaca daftar tab di Google Sheet tersebut.');
  }
  const data = (await res.json()) as {
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };
  const tabs: SheetTabInfo[] = (data.sheets || [])
    .map((s) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || '',
    }))
    .filter((t) => Boolean(t.title));
  return {
    title: data.properties?.title || 'Spreadsheet',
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
    throw new Error('Gagal membuat spreadsheet baru di Google Sheets.');
  }
  const created = (await createRes.json()) as {
    spreadsheetId: string;
    spreadsheetUrl: string;
  };

  await writeProjectValuesToTabs(accessToken, created.spreadsheetId, 'Lirik', settings, lyrics, 'Metadata');

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl: created.spreadsheetUrl,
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
  const lyricRows: string[][] = [
    ['Timestamp', 'Teks Lirik', 'Enhanced LRC (Per-Kata)'],
    ...lyrics.map((line) => [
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
      ['Judul Lagu', settings.songTitle],
      ['Artis / Penyanyi', settings.artistName],
      ['Watermark', settings.watermark],
      ['Rasio Aspek', settings.aspectRatio],
      ['Mode Visualizer', settings.mode],
      ['Animasi Lirik', settings.lyricAnimation],
      ['Offset Vokal (ms)', String(settings.lyricTimingOffsetMs ?? 60)],
      ['Respons Vokal Real-Time', settings.lyricVocalSync ? 'Aktif' : 'Nonaktif'],
      ['Font Lirik', settings.lyricFont],
      ['Partikel Aktif', settings.particleTypes.join(', ')],
      ['Diperbarui', new Date().toISOString()],
    ];
    dataPayload.push({
      range: `${escapeSheetTitleForA1(metadataTabTitle)}!A1:B${metaRows.length}`,
      values: metaRows,
    });
  }

  // Clear lyrics range first so leftover rows from longer previous lyric lists don't linger
  const clearUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${escapeSheetTitleForA1(lyricsTabTitle)}!A1:C1000`)}:clear`;
  await fetchGoogleApi(clearUrl, accessToken, { method: 'POST' });

  const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`;
  const res = await fetchGoogleApi(updateUrl, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: dataPayload,
    }),
  });
  if (!res.ok) {
    throw new Error('Gagal menyimpan data ke Google Sheet.');
  }
}

export async function importLyricsFromSheetTab(
  accessToken: string,
  spreadsheetId: string,
  tabTitle: string
): Promise<LyricLine[]> {
  const range = `${escapeSheetTitleForA1(tabTitle)}!A1:C500`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`;
  const res = await fetchGoogleApi(url, accessToken);
  if (!res.ok) {
    throw new Error('Gagal membaca baris lirik dari Google Sheet.');
  }
  const data = (await res.json()) as { values?: string[][] };
  const rows = data.values || [];
  if (rows.length === 0) return [];

  // Skip header row if it looks like our header or generic Timestamp/Teks columns
  const startIdx =
    rows[0] &&
    /timestamp|waktu|time/i.test(String(rows[0][0] || ''))
      ? 1
      : 0;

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
