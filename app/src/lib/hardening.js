/**
 * Frontend hardening helpers — config, timeouts, redaction, safe errors.
 *
 * This app has no server of its own: persistence is localStorage and the
 * only network peers are the Cloudflare device-flow relay and api.github.com.
 * These helpers keep that surface small and predictable.
 */

const ENV = (typeof import.meta !== 'undefined' && import.meta.env) || {};

const REDACTIONS = [
  [/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]'],
  [/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_SK]'],
  [/\bghp_[A-Za-z0-9]{8,}\b/g, '[REDACTED_GHP]'],
  [/\bgithub_pat_[A-Za-z0-9_]{8,}\b/g, '[REDACTED_GITHUB_PAT]'],
  [/\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/g, '[REDACTED_TOKEN]'],
];

/** Remove token-shaped values from any text before it is shown or stored. */
export function redact(value) {
  let s = String(value ?? '');
  for (const [re, repl] of REDACTIONS) s = s.replace(re, repl);
  return s;
}

/** Turn an unknown thrown value into a short, redacted, user-safe message. */
export function safeError(err, fallback = 'Something went wrong.') {
  if (err && err.name === 'AbortError') return 'Request cancelled.';
  const msg = err && err.message ? err.message : String(err || '');
  return redact(msg).slice(0, 300) || fallback;
}

/** Reject non-https (or localhost) relay/profile origins early. */
export function assertSafeUrl(raw, { allowHttpLocalhost = true } = {}) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Invalid endpoint URL.');
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(allowHttpLocalhost && local)) {
    throw new Error(`Refusing non-HTTPS endpoint: ${url.origin}`);
  }
  return url.origin;
}

/**
 * fetch() with a hard timeout. An optional caller signal (e.g. a cancel
 * button) is honoured and combined with the timeout.
 */
export async function fetchWithTimeout(input, init = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const caller = init.signal;
  const onAbort = () => controller.abort();
  if (caller) {
    if (caller.aborted) controller.abort();
    else caller.addEventListener('abort', onAbort, { once: true });
  }
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (caller) caller.removeEventListener('abort', onAbort);
  }
}

/** Read a public Vite env var with a safe fallback (never a secret). */
export function publicSetting(name, fallback) {
  const v = ENV[name];
  return typeof v === 'string' && v.trim() ? v.trim() : fallback;
}

export const FETCH_TIMEOUT_MS = (() => {
  const n = Number(publicSetting('VITE_FETCH_TIMEOUT_MS', '15000'));
  return Number.isFinite(n) && n >= 1000 && n <= 120000 ? n : 15000;
})();

/** No server: a simple, read-only snapshot for a status/debug panel. */
export function healthSnapshot() {
  return {
    status: 'ok',
    timestamp: new Date().toISOString(),
    storage: typeof localStorage !== 'undefined' ? 'localStorage' : 'unavailable',
  };
}
