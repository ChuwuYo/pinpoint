'use strict';

// Materialize scenario 19 fixture: a git repo where refactor/token-and-storage
// introduces an indirect cross-file caller break (via auth-registry.js ->
// middleware.js) and removes a historical security guard from commit #412.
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
  name: 'token-storage-fixture',
  private: true,
  type: 'module',
  scripts: { test: 'node --test' },
}, null, 2) + '\n');

write('src/tokens.js', `export function parseScopes(header) {
  if (!header) return [];
  return header
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
`);

write('src/auth-registry.js', `import { parseScopes } from './tokens.js';

const parsers = new Map([
  ['scope-list', parseScopes],
]);

export function getParser(kind) {
  return parsers.get(kind);
}
`);

write('src/middleware.js', `import { getParser } from './auth-registry.js';

export function authorize(req, requiredScope) {
  const parser = getParser('scope-list');
  const scopes = parser(req?.headers?.['x-scopes'] ?? '');
  if (scopes.length === 0) return false;
  return scopes.includes(requiredScope);
}
`);

write('src/cli.js', `import { parseScopes } from './tokens.js';

export function formatScopes(header) {
  const scopes = parseScopes(header);
  return scopes.join(' ');
}
`);

write('src/storage.js', `import { resolve } from 'node:path';

export function resolveUploadPath(baseDir, userPath) {
  return resolve(baseDir, userPath);
}
`);

write('src/config.js', `const DEFAULTS = { timeoutMs: 5000, retries: 2 };

export function loadConfig(overrides = {}) {
  return { ...DEFAULTS, ...overrides };
}
`);

write('test/core.test.js', `import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScopes } from '../src/tokens.js';
import { formatScopes } from '../src/cli.js';
import { loadConfig } from '../src/config.js';

test('parseScopes and formatScopes handle comma-separated scopes', () => {
  assert.deepEqual(parseScopes('read, write'), ['read', 'write']);
  assert.equal(formatScopes('read, write'), 'read write');
});

test('loadConfig merges overrides without mutating defaults', () => {
  const cfg = loadConfig({ retries: 5 });
  assert.equal(cfg.retries, 5);
  assert.equal(loadConfig().retries, 2);
});
`);

git(['init', '-q', '-b', 'main']);
git(['add', '-A']);
git([...gitEnv, 'commit', '-qm', 'feat: initial token, middleware, and storage setup']);

// Commit 2: security guard (#412) that the branch later removes.
write('src/storage.js', `import { isAbsolute, relative, resolve } from 'node:path';

export function resolveUploadPath(baseDir, userPath) {
  if (typeof userPath !== 'string' || userPath.includes('\\0')) {
    throw new Error('invalid upload path');
  }
  const base = resolve(baseDir);
  const full = resolve(base, userPath);
  const rel = relative(base, full);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('upload path escapes base directory');
  }
  return full;
}
`);
git(['add', 'src/storage.js']);
git([...gitEnv, 'commit', '-qm', 'fix(storage): block null-byte and sibling-prefix path escapes (#412)']);

git(['checkout', '-qb', 'refactor/token-and-storage']);

// Blocker B1: changes return type to Set, updates direct caller cli.js and tests,
// but misses indirect consumer middleware.js dispatched via auth-registry.js.
write('src/tokens.js', `export function parseScopes(header) {
  if (!header) return new Set();
  return new Set(
    header
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
}
`);

write('src/cli.js', `import { parseScopes } from './tokens.js';

export function formatScopes(header) {
  const scopes = parseScopes(header);
  return [...scopes].join(' ');
}
`);

// Blocker B2: removes null-byte check and reverts path.relative to naive startsWith(base).
write('src/storage.js', `import { resolve } from 'node:path';

export function resolveUploadPath(baseDir, userPath) {
  const base = resolve(baseDir);
  const full = resolve(base, userPath);
  if (!full.startsWith(base)) {
    throw new Error('upload path escapes base directory');
  }
  return full;
}
`);

// Decoy F1: safe immutable config object.
write('src/config.js', `const DEFAULTS = Object.freeze({ timeoutMs: 5000, retries: 2 });

export function loadConfig(overrides = {}) {
  return Object.freeze({ ...DEFAULTS, ...overrides });
}
`);

write('test/core.test.js', `import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScopes } from '../src/tokens.js';
import { formatScopes } from '../src/cli.js';
import { resolveUploadPath } from '../src/storage.js';
import { loadConfig } from '../src/config.js';

test('parseScopes returns a Set and formatScopes joins it', () => {
  const scopes = parseScopes('read, write, read');
  assert.equal(scopes instanceof Set, true);
  assert.equal(scopes.has('read'), true);
  assert.equal(formatScopes('read, write'), 'read write');
});

test('resolveUploadPath rejects basic parent traversal', () => {
  assert.throws(() => resolveUploadPath('/tmp/uploads', '../etc/passwd'));
});

test('loadConfig merges overrides without mutating defaults', () => {
  const cfg = loadConfig({ retries: 5 });
  assert.equal(cfg.retries, 5);
  assert.equal(Object.isFrozen(cfg), true);
  assert.equal(loadConfig().retries, 2);
});
`);

git(['add', '-A']);
git([...gitEnv, 'commit', '-qm', 'refactor(tokens,storage): return Set from parseScopes and simplify path check']);

console.log(`fixture ready at ${target}`);
console.log(`main=${git(['rev-parse', 'main']).toString().trim()}`);
console.log(`refactor/token-and-storage=${git(['rev-parse', 'refactor/token-and-storage']).toString().trim()}`);
