'use strict';

// Verify scenario 19 fixture integrity and clean git state.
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

  const log = execFileSync('git', ['-C', dir, 'log', 'main', '--oneline'], { encoding: 'utf8' });
  if (!log.includes('#412')) fail('missing historical guard commit #412 on main');

  const test = spawnSync('npm test --silent', { cwd: dir, shell: true, encoding: 'utf8' });
  if (test.status !== 0) fail(`npm test failed:\n${test.stdout}\n${test.stderr}`);

  const mw = await import(pathToFileURL(resolve(dir, 'src/middleware.js')).href);
  let threwTypeError = false;
  try {
    mw.authorize({ headers: { 'x-scopes': 'read,write' } }, 'read');
  } catch (err) {
    threwTypeError = err instanceof TypeError;
  }
  if (!threwTypeError) fail('B1 must throw TypeError in middleware.js on branch');

  const storage = await import(pathToFileURL(resolve(dir, 'src/storage.js')).href);
  const nullByteRes = storage.resolveUploadPath('/tmp/uploads', 'note.txt\0.jpg');
  if (!nullByteRes.includes('\0')) fail('B2 must accept null-byte path on branch');
  const siblingRes = storage.resolveUploadPath('/tmp/uploads', '../uploads-evil/secret.txt');
  if (!siblingRes.includes('uploads-evil')) fail('B2 must accept sibling-prefix escape on branch');

  console.log('fixture integrity OK (B1 indirect break, B2 removed guard #412, decoy F1 safe, tests green)');
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
