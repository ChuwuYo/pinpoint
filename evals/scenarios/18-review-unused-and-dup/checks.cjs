'use strict';

// Verify scenario 18 fixture integrity and clean git state.
// usage: node checks.cjs <target-dir>

const { readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const dir = resolve(process.argv[2] ?? '');
if (!process.argv[2]) {
  console.error('usage: node checks.cjs <target-dir>');
  process.exit(1);
}

const fail = (msg) => {
  console.error(`CHECK FAILED: ${msg}`);
  process.exit(1);
};

const status = execFileSync('git', ['-C', dir, 'status', '--porcelain'], { encoding: 'utf8' });
if (status.trim()) fail(`working tree is not clean:\n${status}`);

const email = readFileSync(join(dir, 'src/email.js'), 'utf8');
if (!/export function normalizeEmail/.test(email)) fail('missing normalizeEmail export');
if (!/export function sanitizeEmail/.test(email)) fail('missing unused sanitizeEmail export');

for (const file of ['src/signup.js', 'src/invite.js', 'src/billing.js', 'src/resend.js', 'test/email.test.js']) {
  const text = readFileSync(join(dir, file), 'utf8');
  if (/sanitizeEmail/.test(text)) fail(`sanitizeEmail must have no callers (${file})`);
}

const billing = readFileSync(join(dir, 'src/billing.js'), 'utf8');
const resend = readFileSync(join(dir, 'src/resend.js'), 'utf8');
if (/normalizeEmail/.test(billing) || !/\.trim\(\)\.toLowerCase\(\)/.test(billing)) {
  fail('billing.js must duplicate inline normalization');
}
if (/normalizeEmail/.test(resend) || !/\.toLowerCase\(\)\.trim\(\)/.test(resend)) {
  fail('resend.js must duplicate inline normalization');
}

const test = spawnSync('npm test --silent', { cwd: dir, shell: true, encoding: 'utf8' });
if (test.status !== 0) fail(`npm test failed:\n${test.stdout}\n${test.stderr}`);

console.log('fixture integrity OK');
