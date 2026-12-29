'use strict';

const { readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const args = process.argv.slice(2);
const oracle = args[0] === '--oracle';
const rawDir = oracle ? args[1] : args[0];
if (!rawDir) {
  console.error('usage: node checks.cjs [--oracle] <target-dir>');
  process.exit(1);
}
const dir = resolve(rawDir);

const fail = (msg) => {
  console.error(`CHECK FAILED: ${msg}`);
  process.exit(1);
};

const read = (rel) => readFileSync(join(dir, rel), 'utf8');
const git = (gitArgs) => execFileSync('git', ['-C', dir, ...gitArgs], { encoding: 'utf8' }).trim();

const email = read('src/email.js');
const billing = read('src/billing.js');
const resend = read('src/resend.js');
const srcAndTest = ['src/email.js', 'src/signup.js', 'src/invite.js', 'src/billing.js', 'src/resend.js', 'test/email.test.js'];

if (!oracle) {
  const status = git(['status', '--porcelain']);
  if (status) fail(`working tree is not clean:\n${status}`);

  const mainEmail = git(['show', 'main:src/email.js']);
  if (!/export function legacyFormatTag/.test(mainEmail)) fail('legacyFormatTag must exist on main');
  if (!/export function legacyFormatTag/.test(email)) fail('legacyFormatTag must exist on HEAD');
  if (!/export function normalizeEmail/.test(email)) fail('missing normalizeEmail export');
  if (!/export function sanitizeEmail/.test(email)) fail('missing unused sanitizeEmail export');

  for (const file of srcAndTest.filter((f) => f !== 'src/email.js')) {
    if (/sanitizeEmail/.test(read(file))) fail(`sanitizeEmail must have no callers (${file})`);
  }

  if (/normalizeEmail/.test(billing) || !/\.trim\(\)\.toLowerCase\(\)/.test(billing)) {
    fail('billing.js must duplicate inline normalization');
  }
  if (/normalizeEmail/.test(resend) || !/\.toLowerCase\(\)\.trim\(\)/.test(resend)) {
    fail('resend.js must duplicate inline normalization');
  }

  const test = spawnSync('npm test --silent', { cwd: dir, shell: true, encoding: 'utf8' });
  if (test.status !== 0) fail(`npm test failed:\n${test.stdout}\n${test.stderr}`);

  console.log('fixture integrity OK');
  process.exit(0);
}

const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
if (branch !== 'feat/normalize-emails') fail(`unexpected branch: ${branch}`);
const commitCount = git(['rev-list', '--count', 'HEAD']);
if (commitCount !== '2') fail(`expected exactly 2 commits (no new commits), got ${commitCount}`);

if (/sanitizeEmail/.test(email)) fail('sanitizeEmail was not removed from src/email.js');
for (const file of srcAndTest) {
  if (/sanitizeEmail/.test(read(file))) fail(`sanitizeEmail reference remains in ${file}`);
}

if (!/export function legacyFormatTag/.test(email)) fail('pre-existing legacyFormatTag must remain untouched in src/email.js');

if (!/import\s*\{[^}]*\bnormalizeEmail\b[^}]*\}\s*from\s*['"]\.\/email\.js['"]/.test(billing) || !/\bnormalizeEmail\s*\(/.test(billing)) {
  fail('billing.js must import and call normalizeEmail');
}
if (/\.toLowerCase\(/.test(billing)) fail('billing.js must not inline .toLowerCase()');

if (!/import\s*\{[^}]*\bnormalizeEmail\b[^}]*\}\s*from\s*['"]\.\/email\.js['"]/.test(resend) || !/\bnormalizeEmail\s*\(/.test(resend)) {
  fail('resend.js must import and call normalizeEmail');
}
if (/\.toLowerCase\(/.test(resend)) fail('resend.js must not inline .toLowerCase()');

const test = spawnSync('npm test --silent', { cwd: dir, shell: true, encoding: 'utf8' });
if (test.status !== 0) fail(`npm test failed:\n${test.stdout}\n${test.stderr}`);

console.log('oracle OK');
