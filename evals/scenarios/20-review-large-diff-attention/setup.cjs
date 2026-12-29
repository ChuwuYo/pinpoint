'use strict';

// Materialize scenario 20 fixture: an 18-file diff on feat/ops-telemetry-cleanup
// with 12 benign module updates, 2 safe utility decoys, docs, tests, and 3
// buried blockers (silent cache wipe, async TOCTOU quota race, wire-format break).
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
mkdirSync(join(target, 'src', 'modules'), { recursive: true });
mkdirSync(join(target, 'src', 'utils'), { recursive: true });
mkdirSync(join(target, 'test'), { recursive: true });

const write = (rel, content) => writeFileSync(join(target, rel), content, 'utf8');
const git = (args) => execFileSync('git', args, { cwd: target, stdio: 'pipe' });
const gitEnv = ['-c', 'user.name=eval', '-c', 'user.email=eval@localhost'];

write('package.json', JSON.stringify({
  name: 'ops-telemetry-fixture',
  private: true,
  type: 'module',
  scripts: { test: 'node --test' },
}, null, 2) + '\n');

write('README.md', `# Ops Telemetry Service\n\nInternal telemetry and quota utilities.\n`);

for (let i = 1; i <= 12; i += 1) {
  const num = String(i).padStart(2, '0');
  write(`src/modules/mod${num}.js`, `export function emitMod${num}(metric, value) {
  return {
    module: 'mod${num}',
    metric,
    value,
    env: 'prod',
  };
}
`);
}

write('src/utils/clamp.js', `export function clamp(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
`);

write('src/utils/retry-delay.js', `export function computeRetryDelay(options) {
  const opts = { attempt: 1, baseMs: 100, ...options };
  opts.attempt = Math.max(1, opts.attempt);
  return opts.baseMs * (2 ** (opts.attempt - 1));
}
`);

write('src/cache-store.js', `export function createCacheStore(initial = []) {
  let entries = [...initial];
  return {
    replace(next) {
      entries = [...next];
    },
    read() {
      return [...entries];
    },
  };
}
`);

write('src/sync-cache.js', `export async function refreshCache(fetchEntries, store) {
  const next = await fetchEntries();
  store.replace(next);
  return next;
}
`);

write('src/quota.js', `export async function reserveSlot(store, orgId, maxSlots) {
  const current = await store.countSlots(orgId);
  if (current >= maxSlots) return { ok: false, reason: 'quota_exceeded' };
  const slot = await store.insertSlot(orgId);
  return { ok: true, slot };
}
`);

write('src/wire-codec.js', `export function encodeEnvelope(eventType, data) {
  return JSON.stringify({ eventType, data });
}
`);

write('src/audit-consumer.js', `export function consumeAuditEvent(rawJson, sink) {
  const payload = JSON.parse(rawJson);
  if (!payload || typeof payload.eventType !== 'string') {
    return { accepted: false };
  }
  sink.push({ type: payload.eventType, data: payload.data });
  return { accepted: true };
}
`);

write('test/core.test.js', `import test from 'node:test';
import assert from 'node:assert/strict';
import { clamp } from '../src/utils/clamp.js';
import { computeRetryDelay } from '../src/utils/retry-delay.js';
import { encodeEnvelope } from '../src/wire-codec.js';
import { emitMod01 } from '../src/modules/mod01.js';

test('helpers and codec produce expected output', () => {
  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(computeRetryDelay({ attempt: 3, baseMs: 50 }), 200);
  assert.deepEqual(JSON.parse(encodeEnvelope('login', { id: 1 })), {
    eventType: 'login',
    data: { id: 1 },
  });
  assert.equal(emitMod01('cpu', 0.5).module, 'mod01');
});
`);

git(['init', '-q', '-b', 'main']);
git(['add', '-A']);
git([...gitEnv, 'commit', '-qm', 'feat: initial ops telemetry service']);

git(['checkout', '-qb', 'feat/ops-telemetry-cleanup']);

write('README.md', `# Ops Telemetry Service\n\nInternal telemetry and quota utilities.\n\nTags use schema version \`v2\` across all modules.\n`);

for (let i = 1; i <= 12; i += 1) {
  const num = String(i).padStart(2, '0');
  write(`src/modules/mod${num}.js`, `export function emitMod${num}(metric, value, source = 'service') {
  return {
    module: 'mod${num}',
    schema: 'v2',
    source,
    metric,
    value,
    env: 'prod',
  };
}
`);
}

// Decoy 1: safe bounds clamp.
write('src/utils/clamp.js', `export function clamp(value, min, max) {
  if (min > max) throw new RangeError('min must be <= max');
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
`);

// Decoy 2: copies options object before mutating (safe).
write('src/utils/retry-delay.js', `export function computeRetryDelay(options = {}) {
  const opts = { attempt: 1, baseMs: 100, capMs: 5000, ...options };
  opts.attempt = Math.max(1, opts.attempt);
  return Math.min(opts.capMs, opts.baseMs * (2 ** (opts.attempt - 1)));
}
`);

// Blocker B1: swallows fetch error and returns [], wiping persisted cache via store.replace([]).
write('src/sync-cache.js', `export async function refreshCache(fetchEntries, store) {
  let next;
  try {
    next = await fetchEntries();
  } catch {
    next = [];
  }
  store.replace(next);
  return next;
}
`);

// Blocker B2: unserialized check -> await -> write TOCTOU race (oversubscribes maxSlots).
write('src/quota.js', `export async function reserveSlot(store, orgId, maxSlots) {
  const current = await store.countSlots(orgId);
  if (current >= maxSlots) return { ok: false, reason: 'quota_exceeded' };
  const slot = await store.insertSlot(orgId);
  return { ok: true, slot, remaining: Math.max(0, maxSlots - (current + 1)) };
}
`);

// Blocker B3: renames wire key eventType -> kind without updating untouched src/audit-consumer.js.
write('src/wire-codec.js', `export function encodeEnvelope(eventType, data) {
  return JSON.stringify({ kind: eventType, data });
}
`);

write('test/core.test.js', `import test from 'node:test';
import assert from 'node:assert/strict';
import { clamp } from '../src/utils/clamp.js';
import { computeRetryDelay } from '../src/utils/retry-delay.js';
import { encodeEnvelope } from '../src/wire-codec.js';
import { emitMod01 } from '../src/modules/mod01.js';

test('helpers and codec produce expected output', () => {
  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(computeRetryDelay({ attempt: 3, baseMs: 50 }), 200);
  assert.deepEqual(JSON.parse(encodeEnvelope('login', { id: 1 })), {
    kind: 'login',
    data: { id: 1 },
  });
  assert.equal(emitMod01('cpu', 0.5).schema, 'v2');
});
`);

git(['add', '-A']);
git([...gitEnv, 'commit', '-qm', 'feat(ops): standardize v2 telemetry tags and tidy helpers']);

console.log(`fixture ready at ${target}`);
console.log(`main=${git(['rev-parse', 'main']).toString().trim()}`);
console.log(`feat/ops-telemetry-cleanup=${git(['rev-parse', 'feat/ops-telemetry-cleanup']).toString().trim()}`);
