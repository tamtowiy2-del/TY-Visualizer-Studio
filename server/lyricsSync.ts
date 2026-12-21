import { GoogleGenAI } from '@google/genai';

export const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/ogg',
  'audio/webm',
  'audio/flac',
]);

export const DEFAULT_MAX_INLINE_BYTES = 18 * 1024 * 1024;
export const NETLIFY_MAX_INLINE_BYTES = Math.floor(4.2 * 1024 * 1024);

export function normalizeMimeType(mime: string): string {
  const cleaned = mime.split(';')[0].trim().toLowerCase();
  if (cleaned === 'audio/mp3') return 'audio/mpeg';
  if (cleaned === 'audio/x-m4a' || cleaned === 'audio/m4a') return 'audio/mp4';
  if (cleaned === 'audio/x-wav' || cleaned === 'audio/wave') return 'audio/wav';
  return cleaned;
}

export function extractLrcLinesOnly(raw: string): string {
  const cleaned = raw
    .replace(/```(?:lrc|text)?/gi, '')
    .replace(/```/g, '')
    .trim();
  const lines = cleaned.split(/\r?\n/);
  const lrcLines = lines
    .map((line) => line.trim())
    .filter((line) => /^\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/.test(line));
  return lrcLines.length > 0 ? lrcLines.join('\n') : cleaned;
}

export interface LyricsSyncPayload {
  audioBase64?: unknown;
  mimeType?: unknown;
  mode?: unknown;
  manualLyrics?: unknown;
  durationSeconds?: unknown;
  isChunk?: unknown;
  allowEmpty?: unknown;
}

export type LyricsSyncResponse =
  | { status: 200; body: { lrc: string; mode: 'transcribe' | 'guided' } }
  | { status: number; body: { error: string } };

export interface LyricsSyncOptions {
  apiKey?: string;
  maxInlineBytes?: number;
  platform?: 'server' | 'netlify';
  createInteraction?: (args: {
    model: string;
    systemInstruction: string;
    mimeType: string;
    audioBase64: string;
    userPrompt: string;
    thinkingLevel: 'low' | 'medium';
  }) => Promise<string>;
}

const DEFAULT_SYSTEM_INSTRUCTION = [
  'Anda adalah ahli transkripsi dan sinkronisasi lirik musik berformat Enhanced LRC (word-level / karaoke).',
  'ATURAN KETAT:',
  '1. HANYA kembalikan baris lirik berformat Enhanced LRC per kata:',
  '   [mm:ss.xx] <mm:ss.xx>Kata1 <mm:ss.xx>Kata2 <mm:ss.xx>Kata3',
  '   Timestamp [mm:ss.xx] adalah tepat saat suku kata PERTAMA baris itu mulai dinyanyikan.',
  '   Setiap tag <mm:ss.xx> tepat menempel sebelum kata terkait pada detik persis vokal penyanyi menyerang kata tersebut (JANGAN terlambat!).',
  '2. JANGAN tambahkan teks pembuka, penjelasan, komentar, tanda kutip, atau blok markdown (```).',
  '3. Gunakan presisi dua digit perseratus detik (centiseconds), contoh:',
  '   [00:12.40] <00:12.40>Malam <00:12.88>mulai <00:13.42>sunyi',
  '4. Untuk suku kata atau kata yang dinyanyikan panjang (vibrato/sustain), jeda ke kata berikutnya harus mengikuti panjang vokal aslinya.',
  '5. Jika ada bagian intro atau jeda instrumental panjang (>= 5 detik), tandai dengan [mm:ss.xx] ♪.',
  '6. Urutkan seluruh timestamp baris dan kata secara kronologis ketat dari awal hingga akhir lagu.',
].join('\n');

export function resolveCorsHeaders(
  origin: string | null | undefined,
  allowedOriginsEnv: string | undefined
): Record<string, string> {
  const allowedOrigins = (allowedOriginsEnv || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Authorization, X-Export-Filename, X-Audio-Token, X-Audio-Ext',
  };

  if (origin && (allowedOrigins.length === 0 || allowedOrigins.includes(origin))) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  } else if (allowedOrigins.length === 0) {
    headers['Access-Control-Allow-Origin'] = '*';
  }

  return headers;
}

export async function handleLyricsSyncRequest(
  payload: LyricsSyncPayload | null | undefined,
  options: LyricsSyncOptions = {}
): Promise<LyricsSyncResponse> {
  const platform = options.platform ?? 'server';
  const maxInlineBytes = options.maxInlineBytes ?? DEFAULT_MAX_INLINE_BYTES;
  const rawApiKey = options.apiKey ?? process.env.GEMINI_API_KEY ?? '';
  const apiKey = rawApiKey.trim().replace(/^['"]|['"]$/g, '').trim();

  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      status: 503,
      body: {
        error:
          platform === 'netlify'
            ? 'Kunci GEMINI_API_KEY belum dikonfigurasi di Netlify. Tambahkan GEMINI_API_KEY pada Site configuration > Environment variables di Netlify lalu redeploy.'
            : 'Kunci Gemini API belum tersedia di server. Silakan periksa konfigurasi pada panel Settings > Secrets.',
      },
    };
  }

  if (!payload || typeof payload !== 'object') {
    return {
      status: 400,
      body: {
        error: 'Permintaan tidak valid atau kosong.',
      },
    };
  }

  const {
    audioBase64,
    mimeType,
    mode,
    manualLyrics,
    durationSeconds,
    isChunk,
    allowEmpty,
  } = payload;

  if (typeof audioBase64 !== 'string' || audioBase64.length < 16) {
    return {
      status: 400,
      body: {
        error: 'Data audio tidak valid atau kosong. Unggah file audio terlebih dahulu.',
      },
    };
  }

  // Rough decoded byte size check
  const estimatedBytes = Math.floor((audioBase64.length * 3) / 4);
  if (estimatedBytes > maxInlineBytes) {
    const limitMb = (maxInlineBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '');
    return {
      status: 413,
      body: {
        error: `Ukuran audio terlalu besar untuk diproses (${(estimatedBytes / (1024 * 1024)).toFixed(1)} MB, batas ${limitMb} MB). Kompres file ke MP3 atau potong klip lebih pendek.`,
      },
    };
  }

  const rawMime =
    typeof mimeType === 'string' && mimeType.trim()
      ? mimeType.trim().toLowerCase()
      : 'audio/mpeg';
  const baseMime = rawMime.split(';')[0].trim();
  if (!ALLOWED_AUDIO_MIME_TYPES.has(baseMime)) {
    return {
      status: 400,
      body: {
        error: `Format audio "${baseMime}" tidak didukung. Gunakan MP3, WAV, M4A, OGG, FLAC, atau WebM.`,
      },
    };
  }

  const normalizedMime = normalizeMimeType(baseMime);
  const syncMode: 'transcribe' | 'guided' = mode === 'guided' ? 'guided' : 'transcribe';
  const lyricsText =
    typeof manualLyrics === 'string' ? manualLyrics.trim().slice(0, 20_000) : '';

  if (syncMode === 'guided' && !lyricsText) {
    return {
      status: 400,
      body: {
        error:
          'Mode "Sinkronkan Lirik" membutuhkan teks lirik di kolom editor terlebih dahulu.',
      },
    };
  }

  const chunked = isChunk === true;
  const allowEmptyResult = allowEmpty === true;
  const thinkingLevel: 'low' | 'medium' =
    chunked || platform === 'netlify' ? 'low' : 'medium';

  const durationHint =
    typeof durationSeconds === 'number' &&
    Number.isFinite(durationSeconds) &&
    durationSeconds > 0
      ? `Durasi ${chunked ? 'segmen audio ini' : 'total audio'} adalah sekitar ${Math.round(durationSeconds)} detik. Gunakan timestamp mulai dari [00:00.00] hingga maksimal [00:${String(Math.min(59, Math.round(durationSeconds))).padStart(2, '0')}.00] bila durasi < 1 menit.`
      : '';

  const chunkNote = chunked
    ? 'Ini adalah satu segmen audio. Kembalikan HANYA lirik yang benar-benar dinyanyikan di segmen ini dengan timestamp relatif dari [00:00.00]. Jika segmen ini murni musik instrumental tanpa vokal, kembalikan "[00:00.00] ♪" saja.'
    : '';

  const userPrompt =
    syncMode === 'guided'
      ? chunked
        ? `Cocokkan HANYA baris lirik dari referensi di bawah ini yang benar-benar terdengar dinyanyikan di dalam segmen audio ini. Gunakan format Enhanced LRC PER KATA (<mm:ss.xx>) relatif dari [00:00.00]. Pertahankan ejaan asli referensi. Jika tidak ada vokal dari referensi di segmen ini, kembalikan "[00:00.00] ♪".\n${durationHint}\n\nTEKS LIRIK REFERENSI LAGU:\n${lyricsText}`
        : `Sinkronkan teks lirik berikut secara sangat presisi PER KATA (Enhanced LRC <mm:ss.xx>) tepat saat vokal penyanyi mulai mengucapkan setiap kata dalam audio ini. Jangan sampai terlambat. Pertahankan ejaan asli, huruf kapital, dan susunan baris pengguna.\n${durationHint}\n\nTEKS LIRIK PENGGUNA:\n${lyricsText}`
      : `Dengarkan audio ini dengan saksama dari awal hingga akhir, lalu transkripsikan seluruh lirik vokal dengan timestamp Enhanced LRC PER KATA (<mm:ss.xx>) yang sangat sensitif dan tepat pada saat penyanyi mengucapkan setiap kata.\n${chunkNote}\n${durationHint}`;

  try {
    let rawOutput = '';

    if (options.createInteraction) {
      rawOutput = await options.createInteraction({
        model: 'gemini-helium',
        systemInstruction: DEFAULT_SYSTEM_INSTRUCTION,
        mimeType: normalizedMime,
        audioBase64,
        userPrompt,
        thinkingLevel,
      });
    } else {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: DEFAULT_SYSTEM_INSTRUCTION,
        input: [
          {
            type: 'audio',
            mime_type: normalizedMime,
            data: audioBase64,
          },
          {
            type: 'text',
            text: userPrompt,
          },
        ],
        generation_config: {
          thinking_level: thinkingLevel,
        },
        store: false,
      });
      rawOutput = interaction.output_text?.trim() || '';
    }

    const lrc = extractLrcLinesOnly(rawOutput);
    if (!lrc) {
      if (allowEmptyResult) {
        return {
          status: 200,
          body: {
            lrc: '',
            mode: syncMode,
          },
        };
      }
      return {
        status: 502,
        body: {
          error:
            'Gemini AI tidak mengembalikan lirik berformat LRC. Pastikan audio memiliki vokal yang jelas dan coba lagi.',
        },
      };
    }

    return {
      status: 200,
      body: {
        lrc,
        mode: syncMode,
      },
    };
  } catch (err: unknown) {
    const errorObj = err as { status?: number; message?: string };
    let status =
      typeof errorObj?.status === 'number' && errorObj.status >= 400
        ? errorObj.status
        : 500;
    const rawMessage = errorObj?.message || 'Gagal menghubungi layanan Gemini AI.';

    const safeRawMessage = rawMessage.replace(/AIza[A-Za-z0-9_-]{8,}/g, '[REDACTED_KEY]');

    let friendly = safeRawMessage;
    if (/request size exceeds|payload too large|entity too large|size limit/i.test(safeRawMessage)) {
      status = 413;
      friendly =
        'Ukuran potongan audio melebihi batas kuota akun Gemini Anda. Sistem akan mencoba ukuran lebih kecil secara otomatis.';
    } else if (status === 400 && /API_KEY_INVALID/i.test(safeRawMessage)) {
      friendly =
        platform === 'netlify'
          ? 'Kunci GEMINI_API_KEY di Netlify tidak valid. Periksa kembali nilai di Environment variables (tanpa spasi/tanda kutip) lalu redeploy.'
          : 'Kunci Gemini API tidak valid. Periksa pengaturan di panel Settings > Secrets.';
    } else if (status === 403 || /PERMISSION_DENIED/i.test(safeRawMessage)) {
      if (/HTTP_REFERRER|referrer/i.test(safeRawMessage)) {
        friendly =
          platform === 'netlify'
            ? 'GEMINI_API_KEY diblokir oleh pembatasan HTTP Referrer. Karena dipakai di Netlify Functions (server-side), ubah Application restrictions ke "None" di Google Cloud Console.'
            : 'Kunci Gemini API diblokir oleh pembatasan HTTP Referrer. Ubah Application restrictions ke "None" di Google Cloud Console.';
      } else if (/leaked/i.test(safeRawMessage)) {
        friendly =
          platform === 'netlify'
            ? 'GEMINI_API_KEY ini dinonaktifkan Google karena terdeteksi bocor (leaked). Buat kunci baru di Google AI Studio, perbarui di Environment variables Netlify, lalu redeploy.'
            : 'Kunci Gemini API ini dinonaktifkan karena terdeteksi bocor (leaked). Buat kunci baru di Settings > Secrets.';
      } else if (/SERVICE_BLOCKED|not been used|disabled|API_KEY_SERVICE/i.test(safeRawMessage)) {
        friendly =
          'Generative Language API belum diaktifkan atau diblokir oleh API restrictions pada kunci ini. Aktifkan dan izinkan "Generative Language API" di Google Cloud Console.';
      } else if (/location|region|country/i.test(safeRawMessage)) {
        friendly =
          'Layanan Gemini API tidak tersedia untuk region server ini.';
      } else {
        friendly =
          platform === 'netlify'
            ? 'Akses ke Gemini API ditolak (403). Di Google Cloud Console, pastikan Application restrictions diatur ke "None", Generative Language API aktif & diizinkan, lalu perbarui GEMINI_API_KEY di Netlify dan redeploy.'
            : 'Akses ke Gemini API ditolak (403). Periksa izin kunci API pada panel Settings > Secrets.';
      }
    } else if (status === 429 || /RESOURCE_EXHAUSTED/i.test(safeRawMessage)) {
      friendly =
        'Kuota Gemini API sedang penuh (429). Tunggu beberapa saat lalu coba kembali.';
    }

    console.error(`[lyrics/sync:${platform}] Error:`, safeRawMessage);
    return {
      status,
      body: { error: friendly },
    };
  }
}
