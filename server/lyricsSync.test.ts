import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractLrcLinesOnly,
  extractUpstreamErrorDetails,
  handleLyricsSyncRequest,
  NETLIFY_MAX_INLINE_BYTES,
  normalizeMimeType,
  resolveCorsHeaders,
} from './lyricsSync';
import netlifyHandler from '../netlify/functions/lyrics-sync.mts';

const SAMPLE_B64 = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');

test('normalizeMimeType and extractLrcLinesOnly clean inputs accurately', () => {
  assert.equal(normalizeMimeType('audio/mp3; codecs=mp3'), 'audio/mpeg');
  assert.equal(normalizeMimeType('audio/x-m4a'), 'audio/mp4');
  assert.equal(normalizeMimeType('audio/x-wav'), 'audio/wav');

  const raw = '```lrc\nBerikut liriknya:\n[00:05.10] <00:05.10>Halo <00:05.50>dunia\n[00:08.00] Malam\n```';
  assert.equal(
    extractLrcLinesOnly(raw),
    '[00:05.10] <00:05.10>Halo <00:05.50>dunia\n[00:08.00] Malam'
  );
});

test('handleLyricsSyncRequest validates API key, payload size, MIME type, and guided text', async () => {
  const missingKey = await handleLyricsSyncRequest(
    { audioBase64: SAMPLE_B64, mimeType: 'audio/mpeg' },
    { apiKey: '', platform: 'netlify' }
  );
  assert.equal(missingKey.status, 503);
  assert.ok('error' in missingKey.body && /Netlify/i.test(missingKey.body.error));

  const emptyAudio = await handleLyricsSyncRequest(
    { audioBase64: 'short', mimeType: 'audio/mpeg' },
    { apiKey: 'test-key' }
  );
  assert.equal(emptyAudio.status, 400);

  const badMime = await handleLyricsSyncRequest(
    { audioBase64: SAMPLE_B64, mimeType: 'application/pdf' },
    { apiKey: 'test-key' }
  );
  assert.equal(badMime.status, 400);

  const guidedNoText = await handleLyricsSyncRequest(
    { audioBase64: SAMPLE_B64, mimeType: 'audio/mpeg', mode: 'guided', manualLyrics: '  ' },
    { apiKey: 'test-key' }
  );
  assert.equal(guidedNoText.status, 400);

  const tooBig = await handleLyricsSyncRequest(
    { audioBase64: 'A'.repeat(Math.ceil(((NETLIFY_MAX_INLINE_BYTES + 1024) * 4) / 3)), mimeType: 'audio/mpeg' },
    { apiKey: 'test-key', maxInlineBytes: NETLIFY_MAX_INLINE_BYTES, platform: 'netlify' }
  );
  assert.equal(tooBig.status, 413);
});

test('handleLyricsSyncRequest returns structured LRC, handles chunk flags, and normalizes tier size errors to 413', async () => {
  let seenThinkingLevel = '';
  const ok = await handleLyricsSyncRequest(
    {
      audioBase64: SAMPLE_B64,
      mimeType: 'audio/mp3',
      mode: 'transcribe',
      durationSeconds: 24,
      isChunk: true,
    },
    {
      apiKey: 'test-key',
      createInteraction: async ({ thinkingLevel }) => {
        seenThinkingLevel = thinkingLevel;
        return '```lrc\n[00:01.20] <00:01.20>Kau <00:01.60>pergi\n```';
      },
    }
  );
  assert.equal(ok.status, 200);
  assert.equal(seenThinkingLevel, 'low');
  assert.deepEqual(ok.body, {
    lrc: '[00:01.20] <00:01.20>Kau <00:01.60>pergi',
    mode: 'transcribe',
  });

  const empty = await handleLyricsSyncRequest(
    { audioBase64: SAMPLE_B64, mimeType: 'audio/mpeg' },
    {
      apiKey: 'test-key',
      createInteraction: async () => '   ',
    }
  );
  assert.equal(empty.status, 502);

  const emptyAllowed = await handleLyricsSyncRequest(
    { audioBase64: SAMPLE_B64, mimeType: 'audio/mpeg', allowEmpty: true, isChunk: true },
    {
      apiKey: 'test-key',
      createInteraction: async () => '   ',
    }
  );
  assert.equal(emptyAllowed.status, 200);
  assert.deepEqual(emptyAllowed.body, { lrc: '', mode: 'transcribe' });

  const tierLimit = await handleLyricsSyncRequest(
    { audioBase64: SAMPLE_B64, mimeType: 'audio/wav' },
    {
      apiKey: 'test-key',
      createInteraction: async () => {
        const err = new Error('400 Request size exceeds the allowed limit for your account tier.') as Error & { status: number };
        err.status = 400;
        throw err;
      },
    }
  );
  assert.equal(tierLimit.status, 413);
});

test('resolveCorsHeaders handles allowlist and open defaults', () => {
  const open = resolveCorsHeaders('https://example.netlify.app', '');
  assert.equal(open['Access-Control-Allow-Origin'], 'https://example.netlify.app');

  const restrictedAllow = resolveCorsHeaders(
    'https://app.netlify.app',
    'https://app.netlify.app,https://other.example'
  );
  assert.equal(restrictedAllow['Access-Control-Allow-Origin'], 'https://app.netlify.app');

  const restrictedDeny = resolveCorsHeaders('https://evil.example', 'https://app.netlify.app');
  assert.equal(restrictedDeny['Access-Control-Allow-Origin'], undefined);
});

test('Netlify function always returns valid JSON responses (never empty body on errors)', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;

    const optionsRes = await netlifyHandler(
      new Request('https://demo.netlify.app/api/lyrics/sync', { method: 'OPTIONS' })
    );
    assert.equal(optionsRes.status, 204);

    const getRes = await netlifyHandler(
      new Request('https://demo.netlify.app/api/lyrics/sync', { method: 'GET' })
    );
    assert.equal(getRes.status, 405);
    const getJson = (await getRes.json()) as { error?: string };
    assert.ok(getJson.error);

    const emptyPost = await netlifyHandler(
      new Request('https://demo.netlify.app/api/lyrics/sync', { method: 'POST', body: '' })
    );
    assert.equal(emptyPost.status, 400);
    const emptyJson = (await emptyPost.json()) as { error?: string };
    assert.ok(emptyJson.error);

    const badJsonPost = await netlifyHandler(
      new Request('https://demo.netlify.app/api/lyrics/sync', {
        method: 'POST',
        body: '{invalid',
      })
    );
    assert.equal(badJsonPost.status, 400);
    const badJson = (await badJsonPost.json()) as { error?: string };
    assert.ok(badJson.error);

    const missingKeyPost = await netlifyHandler(
      new Request('https://demo.netlify.app/api/lyrics/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64: SAMPLE_B64, mimeType: 'audio/mpeg' }),
      })
    );
    assert.equal(missingKeyPost.status, 503);
    const missingKeyJson = (await missingKeyPost.json()) as { error?: string };
    assert.match(missingKeyJson.error ?? '', /GEMINI_API_KEY/);
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }
});

test('handleLyricsSyncRequest diagnoses 403 reasons accurately and never leaks key fragments', async () => {
  const quotedEmpty = await handleLyricsSyncRequest(
    { audioBase64: SAMPLE_B64, mimeType: 'audio/mpeg' },
    { apiKey: '  ""  ', platform: 'netlify' }
  );
  assert.equal(quotedEmpty.status, 503);

  const referrerErr = await handleLyricsSyncRequest(
    { audioBase64: SAMPLE_B64, mimeType: 'audio/mpeg' },
    {
      apiKey: ' "test-key" ',
      platform: 'netlify',
      createInteraction: async () => {
        const err = new Error('403 API_KEY_HTTP_REFERRER_BLOCKED AIzaSySecret123456') as Error & { status: number };
        err.status = 403;
        throw err;
      },
    }
  );
  assert.equal(referrerErr.status, 403);
  assert.ok('error' in referrerErr.body);
  assert.match(referrerErr.body.error, /HTTP Referrer/i);
  assert.doesNotMatch(referrerErr.body.error, /AIzaSy/);

  const leakedErr = await handleLyricsSyncRequest(
    { audioBase64: SAMPLE_B64, mimeType: 'audio/mpeg' },
    {
      apiKey: 'test-key',
      platform: 'netlify',
      createInteraction: async () => {
        const err = new Error('403 PERMISSION_DENIED: Your API key was reported as leaked.') as Error & { status: number };
        err.status = 403;
        throw err;
      },
    }
  );
  assert.equal(leakedErr.status, 403);
  assert.ok('error' in leakedErr.body && /leaked|bocor/i.test(leakedErr.body.error));

  const apiBlockedErr = await handleLyricsSyncRequest(
    { audioBase64: SAMPLE_B64, mimeType: 'audio/mpeg' },
    {
      apiKey: 'test-key',
      platform: 'netlify',
      createInteraction: async () => {
        const err = new Error('403 API_KEY_SERVICE_BLOCKED') as Error & { status: number };
        err.status = 403;
        throw err;
      },
    }
  );
  assert.equal(apiBlockedErr.status, 403);
  assert.ok('error' in apiBlockedErr.body && /Generative Language API/i.test(apiBlockedErr.body.error));
});

test('extractUpstreamErrorDetails parses real Google error JSON from @google/genai err.body instead of httpMeta', async () => {
  const details = extractUpstreamErrorDetails({
    status: 400,
    message: '400 API error occurred: {"httpMeta":{"response":{},"request":{}}}',
    body: JSON.stringify([
      {
        error: {
          code: 400,
          message: 'API key not valid. Please pass a valid API key. AIzaSyRealSecret999',
          status: 'INVALID_ARGUMENT',
          details: [{ reason: 'API_KEY_INVALID' }],
        },
      },
    ]),
  });
  assert.equal(details.status, 400);
  assert.equal(details.grpcStatus, 'INVALID_ARGUMENT');
  assert.deepEqual(details.reasons, ['API_KEY_INVALID']);
  assert.doesNotMatch(details.message, /httpMeta/);
  assert.doesNotMatch(details.message, /AIzaSy/);

  const fallback = extractUpstreamErrorDetails({
    status: 400,
    message: '400 API error occurred: {"httpMeta":{"response":{},"request":{}}}',
  });
  assert.doesNotMatch(fallback.message, /httpMeta/);

  const invalidKeyRes = await handleLyricsSyncRequest(
    { audioBase64: SAMPLE_B64, mimeType: 'audio/wav' },
    {
      apiKey: 'test-key',
      platform: 'netlify',
      createInteraction: async () => {
        const err = new Error('400 API error occurred: {"httpMeta":{"response":{},"request":{}}}') as Error & {
          status: number;
          body: string;
        };
        err.status = 400;
        err.body = JSON.stringify([
          {
            error: {
              code: 400,
              message: 'API key not valid.',
              status: 'INVALID_ARGUMENT',
              details: [{ reason: 'API_KEY_INVALID' }],
            },
          },
        ]);
        throw err;
      },
    }
  );
  assert.equal(invalidKeyRes.status, 400);
  assert.ok('error' in invalidKeyRes.body && /tidak valid/i.test(invalidKeyRes.body.error));
});


