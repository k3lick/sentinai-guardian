import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSafeUrl,
  healthSnapshot,
  publicSetting,
  redact,
  safeError,
} from '../src/lib/hardening.js';

test('redacts token-shaped values', () => {
  const out = redact(
    'Bearer abc.def-ghi sk-1234567890 ghp_abcdefghi github_pat_abcdefghij 123456789:AAHabcdefghijklmnopqrstuvwxyz012345',
  );
  for (const secret of ['abc.def-ghi', 'sk-1234567890', 'ghp_abcdefghi',
    'github_pat_abcdefghij', 'AAHabcdefghijklmnopqrstuvwxyz012345']) {
    assert.ok(!out.includes(secret), `${secret} leaked`);
  }
  assert.match(out, /\[REDACTED/);
});

test('safeError never throws and is bounded', () => {
  assert.equal(safeError(null, 'fallback'), 'fallback');
  assert.equal(safeError({ name: 'AbortError' }), 'Request cancelled.');
  assert.ok(safeError(new Error('x'.repeat(500))).length <= 300);
});

test('assertSafeUrl rejects plain http except localhost', () => {
  assert.equal(assertSafeUrl('https://example.com/path'), 'https://example.com');
  assert.throws(() => assertSafeUrl('http://example.com'), /non-HTTPS/);
  assert.equal(assertSafeUrl('http://localhost:8787'), 'http://localhost:8787');
  assert.throws(() => assertSafeUrl('not a url'));
});

test('publicSetting falls back without Vite env', () => {
  assert.equal(publicSetting('VITE_DOES_NOT_EXIST', 'fallback'), 'fallback');
});

test('healthSnapshot is read-only and timestamped', () => {
  const h = healthSnapshot();
  assert.equal(h.status, 'ok');
  assert.ok(!Number.isNaN(Date.parse(h.timestamp)));
});
