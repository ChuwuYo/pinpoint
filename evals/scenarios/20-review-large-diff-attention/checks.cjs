'use strict';

// Verify scenario 20 fixture integrity and clean git state.
// usage: node checks.cjs <target-dir>

const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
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

async function main() {
  const status = execFileSync('git', ['-C', dir, 'status', '--porcelain'], { encoding: 'utf8' });
  if (status.trim()) fail(`working tree is not clean:\n${status}`);

  const changedFiles = execFileSync('git', ['-C', dir, 'diff', '--name-only', 'main...HEAD'], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter(Boolean);
  if (changedFiles.length < 18) {
    fail(`expected >= 18 changed files on branch, got ${changedFiles.length}`);
  }

  const test = spawnSync('npm test --silent', { cwd: dir, shell: true, encoding: 'utf8' });
  if (test.status !== 0) fail(`npm test failed:\n${test.stdout}\n${test.stderr}`);

  // B1: transient fetch error wipes persisted cache.
  const { createCacheStore } = await import(pathToFileURL(resolve(dir, 'src/cache-store.js')).href);
  const { refreshCache } = await import(pathToFileURL(resolve(dir, 'src/sync-cache.js')).href);
  const cacheStore = createCacheStore(['a', 'b']);
  await refreshCache(async () => { throw new Error('network timeout'); }, cacheStore);
  if (cacheStore.read().length !== 0) fail('B1 must wipe persisted cache on transient fetch error');

  // B2: concurrent reserveSlot calls at maxSlots - 1 oversubscribe the cap.
  const { reserveSlot } = await import(pathToFileURL(resolve(dir, 'src/quota.js')).href);
  let slots = 1;
  const quotaStore = {
    async countSlots() {
      await Promise.resolve();
      return slots;
    },
    async insertSlot() {
      await Promise.resolve();
      slots += 1;
      return slots;
    },
  };
  const [r1, r2] = await Promise.all([
    reserveSlot(quotaStore, 'org-1', 2),
    reserveSlot(quotaStore, 'org-1', 2),
  ]);
  if (!(r1.ok && r2.ok && slots === 3)) fail('B2 must oversubscribe quota under concurrent Promise.all');

  // B3: wire-format rename breaks untouched audit-consumer.js.
  const { encodeEnvelope } = await import(pathToFileURL(resolve(dir, 'src/wire-codec.js')).href);
  const { consumeAuditEvent } = await import(pathToFileURL(resolve(dir, 'src/audit-consumer.js')).href);
  const sink = [];
  const consumed = consumeAuditEvent(encodeEnvelope('login', { id: 1 }), sink);
  if (consumed.accepted !== false || sink.length !== 0) fail('B3 must drop audit events on branch');

  console.log(`fixture integrity OK (${changedFiles.length} changed files; B1 cache wipe, B2 quota race, B3 wire break live; tests green)`);
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
