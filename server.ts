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
import {
  DEFAULT_MAX_INLINE_BYTES,
  handleLyricsSyncRequest,
  resolveCorsHeaders,
  type LyricsSyncPayload,
} from './server/lyricsSync.ts';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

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
  app.use('/api', (req: Request, res: Response, next) => {
    const corsHeaders = resolveCorsHeaders(req.headers.origin, process.env.ALLOWED_ORIGINS);
    for (const [key, value] of Object.entries(corsHeaders)) {
      res.setHeader(key, value);
    }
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
    const result = await handleLyricsSyncRequest(req.body as LyricsSyncPayload, {
      apiKey: process.env.GEMINI_API_KEY,
      maxInlineBytes: DEFAULT_MAX_INLINE_BYTES,
      platform: 'server',
    });
    res.status(result.status).json(result.body);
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
