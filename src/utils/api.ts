/**
 * Resolves backend API URLs cleanly for both local/AI Studio same-origin deploys
 * and decoupled static frontend hosts like Netlify (via VITE_API_BASE_URL).
 */
export function getApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const rawBase =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
      ? String(import.meta.env.VITE_API_BASE_URL)
      : '';
  const trimmedBase = rawBase.trim().replace(/\/+$/, '');
  return trimmedBase ? `${trimmedBase}${normalizedPath}` : normalizedPath;
}

/**
 * Returns candidate endpoints for /api/lyrics/sync.
 * When VITE_API_BASE_URL is empty (same-origin / Netlify), falls back to the
 * default Netlify Functions path if /api/lyrics/sync is not rewritten by the host.
 */
export function getLyricsSyncEndpoints(): string[] {
  const rawBase =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
      ? String(import.meta.env.VITE_API_BASE_URL).trim()
      : '';
  if (rawBase) {
    return [getApiUrl('/api/lyrics/sync')];
  }
  return ['/api/lyrics/sync', '/.netlify/functions/lyrics-sync'];
}

export interface SafeJsonResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  rawText: string;
  isHtml: boolean;
  parseFailed: boolean;
}

export function isRequestSizeError(status: number, message: string): boolean {
  if (status === 413) return true;
  return /request size exceeds|payload too large|entity too large|body.*too large|size limit/i.test(
    message
  );
}

/**
 * Safely reads a Fetch Response as JSON without throwing "Unexpected end of JSON input"
 * when a host/proxy (e.g. Netlify SPA fallback, 404/405/502/504) returns an empty or HTML body.
 */
export async function safeReadJson<T = Record<string, unknown>>(
  res: Pick<Response, 'ok' | 'status' | 'text'> & { headers?: Pick<Headers, 'get'> }
): Promise<SafeJsonResult<T>> {
  const rawText = await res.text().catch(() => '');
  const trimmed = rawText.trim();
  const contentType = res.headers?.get('content-type')?.toLowerCase() ?? '';
  const isHtml =
    contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html');

  if (!trimmed) {
    return {
      ok: res.ok,
      status: res.status,
      data: null,
      rawText,
      isHtml,
      parseFailed: true,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return {
      ok: res.ok,
      status: res.status,
      data: parsed,
      rawText,
      isHtml: false,
      parseFailed: false,
    };
  } catch {
    return {
      ok: res.ok,
      status: res.status,
      data: null,
      rawText,
      isHtml,
      parseFailed: true,
    };
  }
}

export function formatApiErrorMessage(
  result: SafeJsonResult<{ error?: string }>,
  fallbackMessage: string
): string {
  const serverError = result.data?.error;
  if (typeof serverError === 'string' && serverError.trim()) {
    if (isRequestSizeError(result.status, serverError)) {
      return 'Ukuran potongan audio melebihi batas kuota akun Gemini Anda. Coba potong klip audio lebih pendek atau gunakan file MP3 lebih kecil.';
    }
    return serverError.trim();
  }

  if (result.status === 413) {
    return 'Ukuran audio terlalu besar untuk diproses server. Coba gunakan file lebih kecil atau potong durasi lagu.';
  }

  if (result.status === 502 || result.status === 504) {
    return 'Server membutuhkan waktu terlalu lama saat memproses audio (timeout). Coba lagi dengan potongan audio yang lebih pendek.';
  }

  if (result.status === 404 || result.status === 405 || result.isHtml) {
    return 'Endpoint Transkripsi AI (/api/lyrics/sync) belum aktif di server hosting. Deploy Netlify melalui Git (agar folder netlify/functions ikut ter-build) dan pastikan GEMINI_API_KEY diatur di Environment variables.';
  }

  if (result.status === 503) {
    return 'Layanan AI sedang belum siap. Pastikan GEMINI_API_KEY sudah diatur di Environment variables hosting lalu redeploy.';
  }

  if (result.parseFailed) {
    return result.status >= 400
      ? `Permintaan gagal (HTTP ${result.status}) dan server tidak mengirim respons JSON.`
      : 'Server mengirim respons kosong atau tidak valid. Pastikan endpoint /api/lyrics/sync aktif dan coba lagi.';
  }

  return fallbackMessage;
}
