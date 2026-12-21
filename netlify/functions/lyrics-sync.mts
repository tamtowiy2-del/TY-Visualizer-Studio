import {
  handleLyricsSyncRequest,
  NETLIFY_MAX_INLINE_BYTES,
  resolveCorsHeaders,
  type LyricsSyncPayload,
} from '../../server/lyricsSync.ts';

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export default async function handler(req: Request): Promise<Response> {
  const corsHeaders = resolveCorsHeaders(
    req.headers.get('origin'),
    process.env.ALLOWED_ORIGINS
  );

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse(
      405,
      { error: 'Metode HTTP tidak didukung. Gunakan POST untuk /api/lyrics/sync.' },
      corsHeaders
    );
  }

  let payload: LyricsSyncPayload;
  try {
    const rawBody = await req.text();
    if (!rawBody.trim()) {
      return jsonResponse(
        400,
        { error: 'Isi permintaan kosong. Unggah file audio terlebih dahulu.' },
        corsHeaders
      );
    }
    payload = JSON.parse(rawBody) as LyricsSyncPayload;
  } catch {
    return jsonResponse(
      400,
      { error: 'Format JSON permintaan tidak valid.' },
      corsHeaders
    );
  }

  const result = await handleLyricsSyncRequest(payload, {
    apiKey: process.env.GEMINI_API_KEY,
    maxInlineBytes: NETLIFY_MAX_INLINE_BYTES,
    platform: 'netlify',
  });

  return jsonResponse(result.status, result.body, corsHeaders);
}

export const config = {
  path: '/api/lyrics/sync',
};
