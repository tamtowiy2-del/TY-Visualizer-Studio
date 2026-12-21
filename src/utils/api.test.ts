import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatApiErrorMessage,
  getLyricsSyncEndpoints,
  isRequestSizeError,
  safeReadJson,
} from './api';

test('getLyricsSyncEndpoints includes Netlify Functions fallback when same-origin', () => {
  const endpoints = getLyricsSyncEndpoints();
  assert.deepEqual(endpoints, ['/api/lyrics/sync', '/.netlify/functions/lyrics-sync']);
});

test('isRequestSizeError detects HTTP 413 and Gemini tier limit errors', () => {
  assert.equal(isRequestSizeError(413, 'Payload too large'), true);
  assert.equal(
    isRequestSizeError(400, '400 Request size exceeds the allowed limit for your account tier.'),
    true
  );
  assert.equal(isRequestSizeError(400, 'Invalid MIME type'), false);
});

test('safeReadJson parses valid JSON cleanly', async () => {
  const res = new Response(JSON.stringify({ lrc: '[00:01.00] Halo' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  const parsed = await safeReadJson<{ lrc: string }>(res);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.parseFailed, false);
  assert.equal(parsed.isHtml, false);
  assert.equal(parsed.data?.lrc, '[00:01.00] Halo');
});

test('safeReadJson handles empty body without throwing Unexpected end of JSON input', async () => {
  const res = new Response('', { status: 404 });
  const parsed = await safeReadJson<{ error?: string }>(res);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.status, 404);
  assert.equal(parsed.data, null);
  assert.equal(parsed.parseFailed, true);
  const msg = formatApiErrorMessage(parsed, 'Fallback');
  assert.match(msg, /\/api\/lyrics\/sync/);
});

test('safeReadJson detects Netlify HTML SPA fallback cleanly', async () => {
  const res = new Response('<!doctype html><html><body>SPA</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
  const parsed = await safeReadJson<{ lrc?: string; error?: string }>(res);
  assert.equal(parsed.isHtml, true);
  assert.equal(parsed.parseFailed, true);
  const msg = formatApiErrorMessage(parsed, 'Fallback');
  assert.match(msg, /Git/i);
});

test('formatApiErrorMessage maps server error, tier size limit, 413, 504, and 503 clearly', () => {
  assert.equal(
    formatApiErrorMessage(
      {
        ok: false,
        status: 400,
        data: { error: 'Pesan server asli' },
        rawText: '',
        isHtml: false,
        parseFailed: false,
      },
      'Fallback'
    ),
    'Pesan server asli'
  );

  assert.match(
    formatApiErrorMessage(
      {
        ok: false,
        status: 400,
        data: { error: '400 Request size exceeds the allowed limit for your account tier.' },
        rawText: '',
        isHtml: false,
        parseFailed: false,
      },
      'Fallback'
    ),
    /kuota akun Gemini/i
  );

  assert.match(
    formatApiErrorMessage(
      { ok: false, status: 413, data: null, rawText: '', isHtml: false, parseFailed: true },
      'Fallback'
    ),
    /terlalu besar/i
  );

  assert.match(
    formatApiErrorMessage(
      { ok: false, status: 504, data: null, rawText: '', isHtml: false, parseFailed: true },
      'Fallback'
    ),
    /timeout/i
  );

  assert.match(
    formatApiErrorMessage(
      { ok: false, status: 503, data: null, rawText: '', isHtml: false, parseFailed: true },
      'Fallback'
    ),
    /GEMINI_API_KEY/i
  );
});
