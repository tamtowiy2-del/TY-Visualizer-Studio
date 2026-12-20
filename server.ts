import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Shared server-side Gemini client using Interactions API
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_AUDIO_MIME_TYPES = new Set([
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

function normalizeMimeType(mime: string): string {
  const cleaned = mime.split(';')[0].trim().toLowerCase();
  if (cleaned === 'audio/mp3') return 'audio/mpeg';
  if (cleaned === 'audio/x-m4a' || cleaned === 'audio/m4a') return 'audio/mp4';
  if (cleaned === 'audio/x-wav' || cleaned === 'audio/wave') return 'audio/wav';
  return cleaned;
}

function extractLrcLinesOnly(raw: string): string {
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

const TEMP_AUDIO_MAP = new Map<string, { path: string; createdAt: number }>();

function cleanupStaleTempAudio() {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [token, entry] of TEMP_AUDIO_MAP.entries()) {
    if (entry.createdAt < cutoff) {
      TEMP_AUDIO_MAP.delete(token);
      void fsp.unlink(entry.path).catch(() => {});
    }
  }
}

function safeAudioExtension(extHeader: string, mimeType: string): string {
  const cleaned = extHeader.trim().toLowerCase().replace(/[^a-z0-9.]/g, '');
  if (/^\.(mp3|wav|m4a|ogg|flac|webm|aac)$/.test(cleaned)) return cleaned;
  const m = mimeType.toLowerCase();
  if (m.includes('wav')) return '.wav';
  if (m.includes('mp4') || m.includes('m4a')) return '.m4a';
  if (m.includes('ogg')) return '.ogg';
  if (m.includes('flac')) return '.flac';
  if (m.includes('webm')) return '.webm';
  if (m.includes('aac')) return '.aac';
  return '.mp3';
}

async function createServer() {
  const app = express();

  // CORS support so decoupled static deployments (e.g. Netlify) can invoke backend APIs cleanly
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.use('/api', (req: Request, res: Response, next) => {
    const origin = req.headers.origin;
    if (origin && (allowedOrigins.length === 0 || allowedOrigins.includes(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else if (allowedOrigins.length === 0) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Export-Filename, X-Audio-Token, X-Audio-Ext'
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '28mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Upload original source audio once before recording completes so FFmpeg guarantees
  // studio-quality music muxed into every downloaded MP4 (even if browser drops audio track or is muted)
  app.post(
    '/api/export/audio',
    express.raw({
      type: ['audio/*', 'application/octet-stream', 'video/webm'],
      limit: '100mb',
    }),
    async (req: Request, res: Response) => {
      cleanupStaleTempAudio();
      const body = req.body as Buffer | undefined;
      if (!Buffer.isBuffer(body) || body.length < 128) {
        res.status(400).json({ error: 'File audio kosong atau tidak valid.' });
        return;
      }
      const token = crypto.randomBytes(16).toString('hex');
      const ext = safeAudioExtension(
        String(req.headers['x-audio-ext'] || ''),
        String(req.headers['content-type'] || '')
      );
      const audioPath = path.join(os.tmpdir(), `vis-aud-${token}${ext}`);
      try {
        await fsp.writeFile(audioPath, body);
        TEMP_AUDIO_MAP.set(token, { path: audioPath, createdAt: Date.now() });
        res.json({ audioToken: token });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Gagal menyimpan audio sementara.';
        console.error('[export/audio] error:', msg);
        res.status(500).json({ error: 'Gagal menyiapkan audio untuk export MP4.' });
      }
    }
  );

  app.post(
    '/api/export/mp4',
    express.raw({
      type: ['video/*', 'application/octet-stream'],
      limit: '300mb',
    }),
    async (req: Request, res: Response) => {
      const body = req.body as Buffer | undefined;
      if (!Buffer.isBuffer(body) || body.length < 128) {
        res.status(400).json({
          error: 'Data rekaman video kosong atau tidak valid.',
        });
        return;
      }

      const token = crypto.randomBytes(12).toString('hex');
      const tmpDir = os.tmpdir();
      const inputPath = path.join(tmpDir, `vis-in-${token}.webm`);
      const outputPath = path.join(tmpDir, `vis-out-${token}.mp4`);
      const ffmpegBin = process.env.FFMPEG_PATH || 'ffmpeg';

      const audioTokenRaw = String(req.headers['x-audio-token'] || '').trim();
      const tempAudioEntry =
        /^[a-f0-9]{32}$/.test(audioTokenRaw) ? TEMP_AUDIO_MAP.get(audioTokenRaw) : undefined;
      const externalAudioPath = tempAudioEntry?.path;
      const hasExternalAudio = Boolean(externalAudioPath && fs.existsSync(externalAudioPath));
      if (audioTokenRaw && tempAudioEntry) {
        TEMP_AUDIO_MAP.delete(audioTokenRaw);
      }

      const cleanupFiles = () => {
        void fsp.unlink(inputPath).catch(() => {});
        void fsp.unlink(outputPath).catch(() => {});
        if (externalAudioPath) {
          void fsp.unlink(externalAudioPath).catch(() => {});
        }
      };

      try {
        await fsp.writeFile(inputPath, body);

        // Encode universal H.264 (yuv420p) + AAC MP4 with faststart.
        // When the original audio file was uploaded, ALWAYS map video from input 0 and
        // audio directly from input 1 (-shortest) so the downloaded MP4 is guaranteed to contain music!
        const ffmpegArgs = hasExternalAudio && externalAudioPath
          ? [
              '-y',
              '-i',
              inputPath,
              '-i',
              externalAudioPath,
              '-map',
              '0:v:0',
              '-map',
              '1:a:0',
              '-vf',
              'scale=trunc(iw/2)*2:trunc(ih/2)*2',
              '-c:v',
              'libx264',
              '-preset',
              'veryfast',
              '-crf',
              '21',
              '-pix_fmt',
              'yuv420p',
              '-c:a',
              'aac',
              '-b:a',
              '192k',
              '-ar',
              '48000',
              '-shortest',
              '-movflags',
              '+faststart',
              outputPath,
            ]
          : [
              '-y',
              '-i',
              inputPath,
              '-map',
              '0:v:0',
              '-map',
              '0:a:0?',
              '-vf',
              'scale=trunc(iw/2)*2:trunc(ih/2)*2',
              '-c:v',
              'libx264',
              '-preset',
              'veryfast',
              '-crf',
              '21',
              '-pix_fmt',
              'yuv420p',
              '-c:a',
              'aac',
              '-b:a',
              '192k',
              '-ar',
              '48000',
              '-movflags',
              '+faststart',
              outputPath,
            ];

        await execFileAsync(ffmpegBin, ffmpegArgs, {
          timeout: 300_000,
          maxBuffer: 8 * 1024 * 1024,
        });

        const stat = await fsp.stat(outputPath);
        if (stat.size <= 0) {
          throw new Error('Hasil konversi MP4 kosong.');
        }

        const requestedName = String(req.headers['x-export-filename'] || 'visualizer-studio.mp4')
          .replace(/[^a-zA-Z0-9._-]/g, '-')
          .replace(/\.webm$/i, '.mp4');
        const safeName = requestedName.toLowerCase().endsWith('.mp4')
          ? requestedName
          : `${requestedName}.mp4`;

        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Content-Length', String(stat.size));
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);

        const stream = fs.createReadStream(outputPath);
        stream.on('error', (err) => {
          console.error('[export/mp4] stream error:', err.message);
          cleanupFiles();
          if (!res.headersSent) {
            res.status(500).json({ error: 'Gagal mengirim file MP4.' });
          } else {
            res.end();
          }
        });
        stream.on('close', cleanupFiles);
        stream.pipe(res);
      } catch (err: unknown) {
        cleanupFiles();
        const msg = err instanceof Error ? err.message : 'Gagal mengonversi video ke MP4.';
        console.error('[export/mp4] ffmpeg error:', msg);
        res.status(500).json({
          error:
            'Gagal mengonversi rekaman ke format MP4. Coba kurangi durasi atau pilih resolusi 720p.',
        });
      }
    }
  );

  app.post('/api/lyrics/sync', async (req: Request, res: Response) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(503).json({
          error:
            'Kunci Gemini API belum tersedia di server. Silakan periksa konfigurasi pada panel Settings > Secrets.',
        });
        return;
      }

      const { audioBase64, mimeType, mode, manualLyrics, durationSeconds } =
        req.body as {
          audioBase64?: unknown;
          mimeType?: unknown;
          mode?: unknown;
          manualLyrics?: unknown;
          durationSeconds?: unknown;
        };

      if (typeof audioBase64 !== 'string' || audioBase64.length < 16) {
        res.status(400).json({
          error: 'Data audio tidak valid atau kosong. Unggah file audio terlebih dahulu.',
        });
        return;
      }

      // Rough decoded byte size check (limit 18 MB inline audio)
      const estimatedBytes = Math.floor((audioBase64.length * 3) / 4);
      if (estimatedBytes > 18 * 1024 * 1024) {
        res.status(413).json({
          error:
            'Ukuran file audio terlalu besar untuk pemrosesan inline (maksimal ~18 MB). Kompres file ke MP3 128kbps atau potong klip terlebih dahulu.',
        });
        return;
      }

      const rawMime =
        typeof mimeType === 'string' && mimeType.trim()
          ? mimeType.trim().toLowerCase()
          : 'audio/mpeg';
      const baseMime = rawMime.split(';')[0].trim();
      if (!ALLOWED_AUDIO_MIME_TYPES.has(baseMime)) {
        res.status(400).json({
          error: `Format audio "${baseMime}" tidak didukung. Gunakan MP3, WAV, M4A, OGG, FLAC, atau WebM.`,
        });
        return;
      }

      const normalizedMime = normalizeMimeType(baseMime);
      const syncMode = mode === 'guided' ? 'guided' : 'transcribe';
      const lyricsText =
        typeof manualLyrics === 'string' ? manualLyrics.trim() : '';

      if (syncMode === 'guided' && !lyricsText) {
        res.status(400).json({
          error:
            'Mode "Sinkronkan Lirik Saya" membutuhkan teks lirik di kolom editor terlebih dahulu.',
        });
        return;
      }

      const durationHint =
        typeof durationSeconds === 'number' &&
        Number.isFinite(durationSeconds) &&
        durationSeconds > 0
          ? `Durasi total audio adalah sekitar ${Math.round(durationSeconds)} detik.`
          : '';

      const systemInstruction = [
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

      const userPrompt =
        syncMode === 'guided'
          ? `Sinkronkan teks lirik berikut secara sangat presisi PER KATA (Enhanced LRC <mm:ss.xx>) tepat saat vokal penyanyi mulai mengucapkan setiap kata dalam audio ini. Jangan sampai terlambat. Pertahankan ejaan asli, huruf kapital, dan susunan baris pengguna.\n${durationHint}\n\nTEKS LIRIK PENGGUNA:\n${lyricsText}`
          : `Dengarkan audio ini dengan saksama dari awal hingga akhir, lalu transkripsikan seluruh lirik vokal dengan timestamp Enhanced LRC PER KATA (<mm:ss.xx>) yang sangat sensitif dan tepat pada saat penyanyi mengucapkan setiap kata.\n${durationHint}`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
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
          thinking_level: 'medium',
        },
        store: false,
      });

      const rawOutput = interaction.output_text?.trim() || '';
      const lrc = extractLrcLinesOnly(rawOutput);

      if (!lrc) {
        res.status(502).json({
          error:
            'Gemini AI tidak mengembalikan lirik berformat LRC. Pastikan audio memiliki vokal yang jelas dan coba lagi.',
        });
        return;
      }

      res.json({
        lrc,
        mode: syncMode,
      });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      const status =
        typeof errorObj?.status === 'number' && errorObj.status >= 400
          ? errorObj.status
          : 500;
      const rawMessage = errorObj?.message || 'Gagal menghubungi layanan Gemini AI.';

      let friendly = rawMessage;
      if (status === 400 && /API_KEY_INVALID/i.test(rawMessage)) {
        friendly =
          'Kunci Gemini API tidak valid. Periksa pengaturan di panel Settings > Secrets.';
      } else if (status === 403 || /PERMISSION_DENIED/i.test(rawMessage)) {
        friendly =
          'Akses ke Gemini API ditolak. Periksa izin kunci API pada panel Settings > Secrets.';
      } else if (status === 429 || /RESOURCE_EXHAUSTED/i.test(rawMessage)) {
        friendly =
          'Kuota Gemini API sedang penuh (429). Tunggu beberapa saat lalu coba kembali.';
      }

      console.error('[lyrics/sync] Error:', rawMessage);
      res.status(status).json({ error: friendly });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, '.');
    const clientDir = fs.existsSync(path.join(__dirname, 'index.html'))
      ? distDir
      : path.resolve(__dirname, 'dist');
    app.use(express.static(clientDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(clientDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Studio server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
