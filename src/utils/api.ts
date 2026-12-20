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
