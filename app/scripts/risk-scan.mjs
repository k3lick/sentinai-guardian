#!/usr/bin/env node
/**
 * Report-only risk scan for the SentinAI frontend.
 *
 * Usage: node scripts/risk-scan.mjs [root...] [--json-out FILE]
 * Flags eval/new Function, raw HTML injection, document.write, hardcoded
 * secrets, non-TLS endpoints and disabled TLS checks. Never edits files.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'android']);
const PATTERNS = [
  [/\beval\s*\(/, 'high', 'eval'],
  [/\bnew\s+Function\s*\(/, 'high', 'new_function'],
  [/\bdangerouslySetInnerHTML\b/, 'high', 'dangerous_html'],
  [/\bdocument\.write\s*\(/, 'medium', 'document_write'],
  [/\binnerHTML\s*=/, 'medium', 'inner_html'],
  [/(AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/, 'high', 'hardcoded_secret'],
  [/\b(?:api[_-]?key|secret|password)\s*[:=]\s*['"][^'"]{8,}['"]/i, 'high', 'hardcoded_secret'],
  [/\bverify\s*:\s*false\b/, 'medium', 'tls_verify_disabled'],
  [/http:\/\/(?!localhost|127\.0\.0\.1)/, 'medium', 'plain_http'],
  [/localStorage\.setItem\([^)]*\btoken\b/i, 'low', 'token_in_local_storage'],
];

function redact(line) {
  return line
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_SK]')
    .replace(/\bghp_[A-Za-z0-9]{8,}\b/g, '[REDACTED_GHP]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{8,}\b/g, '[REDACTED_GITHUB_PAT]');
}

function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (/\.(jsx?|mjs|tsx?)$/.test(name)) yield p;
  }
}

const args = process.argv.slice(2);
const jsonIdx = args.indexOf('--json-out');
const jsonOut = jsonIdx >= 0 ? args.splice(jsonIdx, 2)[1] : null;
const roots = args.length ? args : ['src'];
const findings = [];

for (const root of roots) {
  for (const file of walk(root)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      for (const [re, severity, label] of PATTERNS) {
        if (re.test(line)) {
          findings.push({
            file: relative(process.cwd(), file),
            line: i + 1,
            severity,
            label,
            quote: redact(line.trim()).slice(0, 180),
          });
        }
      }
    });
  }
}

const report = {
  command: 'risk-scan',
  timestamp: new Date().toISOString(),
  roots,
  findings,
};
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 2) + '\n');

for (const f of findings) {
  console.log(`${f.severity.padEnd(6)} ${f.file}:${f.line} ${f.label}: ${f.quote}`);
}
console.log(`${findings.length} finding(s); report only — no files changed`);
process.exit(findings.some((f) => f.severity === 'high') ? 1 : 0);
