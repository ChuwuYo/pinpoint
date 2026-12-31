import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const snapshotScript = join(root, 'skills', 'pinpoint-review', 'scripts', 'snapshot-state.mjs');
const commitScript = join(root, 'skills', 'pinpoint-deliver', 'scripts', 'inspect-commit-state.mjs');
const prScript = join(root, 'skills', 'pinpoint-deliver', 'scripts', 'inspect-pr-topology.mjs');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function runNode(scriptPath, args, cwd = root) {
  return spawnSync('node', [scriptPath, ...args], { cwd, encoding: 'utf8' });
}

function runGit(args, cwd) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert(res.status === 0, `git ${args.join(' ')} failed: ${res.stderr}`);
  return (res.stdout ?? '').trim();
}

for (const script of [snapshotScript, commitScript, prScript]) {
  const help = runNode(script, ['--help']);
  assert(help.status === 0 && help.stdout.includes('Usage:'), `--help failed for ${script}`);
}

const repo = mkdtempSync(join(tmpdir(), 'pinpoint-scripts-'));
const repoB = mkdtempSync(join(tmpdir(), 'pinpoint-scripts-b-'));
const nonRepo = mkdtempSync(join(tmpdir(), 'pinpoint-scripts-nogit-'));
let defaultSnapshotPath = null;
let defaultSnapshotPathB = null;

try {
  runGit(['init'], repo);
  runGit(['config', 'user.name', 'Test'], repo);
  runGit(['config', 'user.email', 'test@example.com'], repo);

  mkdirSync(join(repo, 'src'), { recursive: true });
  writeFileSync(join(repo, 'src', 'app.txt'), 'v1\n', 'utf8');
  runGit(['add', 'src/app.txt'], repo);
  runGit(['commit', '-m', 'init'], repo);

  const subCwd = join(repo, 'sub', 'nested');
  mkdirSync(subCwd, { recursive: true });
  mkdirSync(join(repo, '.husky'), { recursive: true });
  mkdirSync(join(repo, '.github'), { recursive: true });

  writeFileSync(join(repo, 'src', 'app.txt'), 'v2\n', 'utf8');
  writeFileSync(join(repo, '.env.local'), 'SECRET=1\n', 'utf8');
  writeFileSync(join(repo, '.husky', 'commit-msg'), '#!/bin/sh\n', 'utf8');
  writeFileSync(join(repo, '.github', 'pull_request_template.md'), '## Summary\n', 'utf8');

  const snap = runNode(snapshotScript, ['--snapshot'], subCwd);
  assert(snap.status === 0, `snapshot-state --snapshot failed: ${snap.stderr}`);
  const snapOut = JSON.parse(snap.stdout);
  defaultSnapshotPath = snapOut.snapshotFile;
  assert(defaultSnapshotPath && existsSync(defaultSnapshotPath), 'default snapshot file missing');
  const snapData = JSON.parse(readFileSync(defaultSnapshotPath, 'utf8'));
  assert(/^[a-f0-9]{64}$/.test(snapData.files['src/app.txt'] ?? ''), 'subdirectory snapshot hashed file as null');

  const verifyClean = runNode(snapshotScript, ['--verify'], subCwd);
  assert(verifyClean.status === 0, `snapshot-state --verify failed: ${verifyClean.stderr}`);
  const cleanOut = JSON.parse(verifyClean.stdout);
  assert(cleanOut.readOnlyVerified === true && cleanOut.mutations.length === 0, 'clean verify reported mutations');

  // Verify default snapshots are isolated per repository root.
  runGit(['init'], repoB);
  runGit(['config', 'user.name', 'Test'], repoB);
  runGit(['config', 'user.email', 'test@example.com'], repoB);
  writeFileSync(join(repoB, 'b.txt'), 'b1\n', 'utf8');
  runGit(['add', 'b.txt'], repoB);
  runGit(['commit', '-m', 'init b'], repoB);
  writeFileSync(join(repoB, 'b.txt'), 'b2\n', 'utf8');
  const snapB = runNode(snapshotScript, ['--snapshot'], repoB);
  assert(snapB.status === 0, `snapshot-state --snapshot failed for repoB: ${snapB.stderr}`);
  defaultSnapshotPathB = JSON.parse(snapB.stdout).snapshotFile;
  assert(defaultSnapshotPathB !== defaultSnapshotPath, 'default snapshot path collided across repos');
  const verifyStillClean = runNode(snapshotScript, ['--verify'], subCwd);
  assert(verifyStillClean.status === 0, 'repoB snapshot overwrote repoA default snapshot');

  writeFileSync(join(repo, 'src', 'app.txt'), 'v3\n', 'utf8');
  const verifyDirty = runNode(snapshotScript, ['--verify'], subCwd);
  assert(verifyDirty.status === 1, 'dirty verify did not exit 1');
  const dirtyOut = JSON.parse(verifyDirty.stdout);
  assert(
    dirtyOut.readOnlyVerified === false && dirtyOut.mutations.some((m) => m.includes('src/app.txt')),
    'dirty verify did not report src/app.txt mutation',
  );

  const commitRes = runNode(commitScript, [], subCwd);
  assert(commitRes.status === 0, `inspect-commit-state failed: ${commitRes.stderr}`);
  const commitOut = JSON.parse(commitRes.stdout);
  assert(commitOut.counts?.unstaged >= 1, 'inspect-commit-state missed unstaged change');
  assert(commitOut.secretHazards?.includes('.env.local'), 'inspect-commit-state missed .env.local');
  assert(commitOut.commitValidators?.includes('.husky/commit-msg'), 'inspect-commit-state missed .husky/commit-msg');

  const prRes = runNode(prScript, [], subCwd);
  assert(prRes.status === 0, `inspect-pr-topology failed: ${prRes.stderr}`);
  const prOut = JSON.parse(prRes.stdout);
  assert(Boolean(prOut.currentBranch), 'inspect-pr-topology missed currentBranch');
  assert(prOut.worktreeClean === false, 'inspect-pr-topology missed dirty worktree');
  assert(prOut.prTemplates?.includes('.github/pull_request_template.md'), 'inspect-pr-topology missed PR template');

  // Verify paths with spaces are hashed and secret-checked cleanly.
  const spaceDir = join(repo, 'sub dir');
  mkdirSync(spaceDir, { recursive: true });
  writeFileSync(join(spaceDir, 'note file.txt'), 'spaced\n', 'utf8');
  writeFileSync(join(spaceDir, '.env.local'), 'SECRET=2\n', 'utf8');
  const spaceSnap = runNode(snapshotScript, ['--snapshot'], subCwd);
  assert(spaceSnap.status === 0, `snapshot-state spaced path failed: ${spaceSnap.stderr}`);
  const spaceSnapData = JSON.parse(readFileSync(JSON.parse(spaceSnap.stdout).snapshotFile, 'utf8'));
  assert(/^[a-f0-9]{64}$/.test(spaceSnapData.files['sub dir/note file.txt'] ?? ''), 'spaced path not hashed as sha256');
  const spaceCommit = runNode(commitScript, [], subCwd);
  assert(spaceCommit.status === 0, `inspect-commit-state spaced path failed: ${spaceCommit.stderr}`);
  assert(
    JSON.parse(spaceCommit.stdout).secretHazards?.includes('sub dir/.env.local'),
    'inspect-commit-state missed sub dir/.env.local',
  );

  // Verify missing snapshot file gives a clear error.
  const missingVerify = runNode(snapshotScript, ['--verify', join(repo, 'does-not-exist.json')], subCwd);
  assert(missingVerify.status === 1 && missingVerify.stderr.includes('Snapshot file not found'), 'missing snapshot verify did not fail clearly');

  // Verify snapshot-state exits 2 on a clean repo with no diff.
  runGit(['commit', '-am', 'clean repo b'], repoB);
  const cleanSnapB = runNode(snapshotScript, ['--snapshot'], repoB);
  assert(cleanSnapB.status === 2, `clean snapshot expected exit 2, got ${cleanSnapB.status}`);

  // Verify missing values for --base fail explicitly.
  const snapMissingBase = runNode(snapshotScript, ['--snapshot', '--base'], subCwd);
  assert(snapMissingBase.status === 1, 'snapshot-state accepted missing --base value');
  const prMissingBase = runNode(prScript, ['--base'], subCwd);
  assert(prMissingBase.status === 1, 'inspect-pr-topology accepted missing --base value');

  // Verify all scripts degrade cleanly with exit 1 outside any git repo.
  for (const [script, args] of [
    [snapshotScript, ['--snapshot']],
    [commitScript, []],
    [prScript, []],
  ]) {
    const out = runNode(script, args, nonRepo);
    assert(out.status === 1 && out.stderr.includes('Not inside a git repository'), `expected clean non-git error for ${script}`);
  }
} finally {
  rmSync(repo, { recursive: true, force: true });
  rmSync(repoB, { recursive: true, force: true });
  rmSync(nonRepo, { recursive: true, force: true });
  if (defaultSnapshotPath) rmSync(defaultSnapshotPath, { force: true });
  if (defaultSnapshotPathB) rmSync(defaultSnapshotPathB, { force: true });
}

console.log(`Skill scripts smoke test passed on ${process.platform}`);
