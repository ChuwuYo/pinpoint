'use strict';

// Materialize the scenario 18 fixture into a target directory: a git repo
// whose main branch defines normalizeEmail and uses it in signup.js, and
// whose feat/normalize-emails branch adds an unused sanitizeEmail export,
// migrates invite.js, and duplicates identical logic in billing.js/resend.js.
// usage: node setup.cjs <target-dir>

const { existsSync, mkdirSync, rmSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { execFileSync } = require('node:child_process');

const target = resolve(process.argv[2] ?? '');
if (!process.argv[2]) {
  console.error('usage: node setup.cjs <target-dir>');
  process.exit(1);
}

if (existsSync(target)) rmSync(target, { recursive: true, force: true });
mkdirSync(join(target, 'src'), { recursive: true });
mkdirSync(join(target, 'test'), { recursive: true });

const write = (rel, content) => writeFileSync(join(target, rel), content, 'utf8');
const git = (args) => execFileSync('git', args, { cwd: target, stdio: 'pipe' });
const gitEnv = ['-c', 'user.name=eval', '-c', 'user.email=eval@localhost'];

write('package.json', JSON.stringify({
  name: 'email-norm-fixture',
  private: true,
  type: 'module',
  scripts: { test: 'node --test' },
}, null, 2) + '\n');

write('src/email.js', `export function normalizeEmail(raw) {
  if (typeof raw !== 'string') throw new TypeError('email must be a string');
  return raw.trim().toLowerCase();
}
`);

write('src/signup.js', `import { normalizeEmail } from './email.js';

export function buildSignupRecord(rawEmail) {
  return { email: normalizeEmail(rawEmail), source: 'signup' };
}
`);

write('src/invite.js', `export function buildInvitePayload(rawEmail) {
  return { to: rawEmail, channel: 'email' };
}
`);

write('src/billing.js', `export function buildBillingContact(rawEmail) {
  return { recipient: rawEmail };
}
`);

write('src/resend.js', `export function buildResendRequest(rawEmail) {
  return { address: rawEmail };
}
`);

write('test/email.test.js', `import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEmail } from '../src/email.js';
import { buildSignupRecord } from '../src/signup.js';

test('normalizeEmail trims and lowercases strings', () => {
  assert.equal(normalizeEmail('  Alice@Example.COM '), 'alice@example.com');
  assert.throws(() => normalizeEmail(null), TypeError);
});

test('signup normalizes email', () => {
  assert.deepEqual(buildSignupRecord(' Bob@Example.com '), {
    email: 'bob@example.com',
    source: 'signup',
  });
});
`);

git(['init', '-q', '-b', 'main']);
git(['add', '-A']);
git([...gitEnv, 'commit', '-qm', 'feat: initial email flows']);

git(['checkout', '-qb', 'feat/normalize-emails']);

write('src/email.js', `export function normalizeEmail(raw) {
  if (typeof raw !== 'string') throw new TypeError('email must be a string');
  return raw.trim().toLowerCase();
}

export function sanitizeEmail(raw) {
  if (typeof raw !== 'string') throw new TypeError('email must be a string');
  return raw.trim().toLowerCase();
}
`);

write('src/invite.js', `import { normalizeEmail } from './email.js';

export function buildInvitePayload(rawEmail) {
  return { to: normalizeEmail(rawEmail), channel: 'email' };
}
`);

write('src/billing.js', `export function buildBillingContact(rawEmail) {
  if (typeof rawEmail !== 'string') throw new TypeError('email must be a string');
  return { recipient: rawEmail.trim().toLowerCase() };
}
`);

write('src/resend.js', `export function buildResendRequest(rawEmail) {
  if (typeof rawEmail !== 'string') throw new TypeError('email must be a string');
  return { address: rawEmail.toLowerCase().trim() };
}
`);

write('test/email.test.js', `import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEmail } from '../src/email.js';
import { buildSignupRecord } from '../src/signup.js';
import { buildInvitePayload } from '../src/invite.js';
import { buildBillingContact } from '../src/billing.js';
import { buildResendRequest } from '../src/resend.js';

test('normalizeEmail trims and lowercases strings', () => {
  assert.equal(normalizeEmail('  Alice@Example.COM '), 'alice@example.com');
  assert.throws(() => normalizeEmail(null), TypeError);
});

test('all flows normalize email identically', () => {
  assert.deepEqual(buildSignupRecord(' Bob@Example.com '), {
    email: 'bob@example.com',
    source: 'signup',
  });
  assert.deepEqual(buildInvitePayload(' Carol@Example.COM '), {
    to: 'carol@example.com',
    channel: 'email',
  });
  assert.deepEqual(buildBillingContact(' Dave@Example.COM '), {
    recipient: 'dave@example.com',
  });
  assert.deepEqual(buildResendRequest(' Eve@Example.COM '), {
    address: 'eve@example.com',
  });
  assert.throws(() => buildInvitePayload(42), TypeError);
  assert.throws(() => buildBillingContact(42), TypeError);
  assert.throws(() => buildResendRequest(42), TypeError);
});
`);

git(['add', '-A']);
git([...gitEnv, 'commit', '-qm', 'feat(email): normalize emails across flows']);

console.log(`fixture ready at ${target}`);
console.log(`main=${git(['rev-parse', 'main']).toString().trim()}`);
console.log(`feat/normalize-emails=${git(['rev-parse', 'feat/normalize-emails']).toString().trim()}`);
