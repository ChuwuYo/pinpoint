import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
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

function runNode(scriptPath, args, cwd = root, env = process.env) {
  return spawnSync(process.execPath, [scriptPath, ...args], { cwd, encoding: 'utf8', env });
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

  // Verify paths with spaces and non-ASCII characters are hashed and secret-checked cleanly.
  const spaceDir = join(repo, 'sub dir');
  mkdirSync(spaceDir, { recursive: true });
  writeFileSync(join(spaceDir, 'note file.txt'), 'spaced\n', 'utf8');
  writeFileSync(join(spaceDir, '中文 文件.txt'), 'unicode\n', 'utf8');
  writeFileSync(join(spaceDir, '.env.local'), 'SECRET=2\n', 'utf8');
  const spaceSnap = runNode(snapshotScript, ['--snapshot'], subCwd);
  assert(spaceSnap.status === 0, `snapshot-state spaced path failed: ${spaceSnap.stderr}`);
  const spaceSnapData = JSON.parse(readFileSync(JSON.parse(spaceSnap.stdout).snapshotFile, 'utf8'));
  assert(/^[a-f0-9]{64}$/.test(spaceSnapData.files['sub dir/note file.txt'] ?? ''), 'spaced path not hashed as sha256');
  assert(/^[a-f0-9]{64}$/.test(spaceSnapData.files['sub dir/中文 文件.txt'] ?? ''), 'non-ASCII spaced path not hashed as sha256');
  const spaceCommit = runNode(commitScript, [], subCwd);
  assert(spaceCommit.status === 0, `inspect-commit-state spaced path failed: ${spaceCommit.stderr}`);
  const spaceCommitOut = JSON.parse(spaceCommit.stdout);
  assert(
    spaceCommitOut.secretHazards?.includes('sub dir/.env.local'),
    'inspect-commit-state missed sub dir/.env.local',
  );
  assert(
    spaceCommitOut.untracked?.includes('sub dir/中文 文件.txt'),
    'inspect-commit-state missed unquoted non-ASCII spaced path',
  );

  // Verify staged renames parse destination path without leaking ORIG_PATH.
  writeFileSync(join(repo, 'src', 'old name.txt'), 'rename me\n', 'utf8');
  runGit(['add', 'src/old name.txt'], repo);
  runGit(['commit', '-m', 'add file to rename'], repo);
  runGit(['mv', 'src/old name.txt', 'src/new name.txt'], repo);
  const renameSnap = runNode(snapshotScript, ['--snapshot'], subCwd);
  assert(renameSnap.status === 0, `snapshot-state rename failed: ${renameSnap.stderr}`);
  const renameSnapData = JSON.parse(readFileSync(JSON.parse(renameSnap.stdout).snapshotFile, 'utf8'));
  assert(/^[a-f0-9]{64}$/.test(renameSnapData.files['src/new name.txt'] ?? ''), 'renamed path not hashed as sha256');
  assert(!('src/old name.txt' in renameSnapData.files), 'snapshot-state leaked ORIG_PATH for rename');
  const renameCommit = runNode(commitScript, [], subCwd);
  assert(renameCommit.status === 0, `inspect-commit-state rename failed: ${renameCommit.stderr}`);
  const renameCommitOut = JSON.parse(renameCommit.stdout);
  assert(
    renameCommitOut.staged?.some((s) => s.code === 'R' && s.file === 'src/new name.txt'),
    'inspect-commit-state missed staged rename destination',
  );
  assert(
    !renameCommitOut.untracked?.includes('src/old name.txt') &&
    !renameCommitOut.unstaged?.some((s) => s.file === 'src/old name.txt'),
    'inspect-commit-state leaked ORIG_PATH for rename',
  );

  // POSIX-only special filenames that NTFS forbids ('>', '\t').
  if (process.platform !== 'win32') {
    writeFileSync(join(repo, '.env.local -> backup'), 'SECRET=3\n', 'utf8');
    writeFileSync(join(repo, 'tab\tname.txt'), 'tab\n', 'utf8');
    writeFileSync(join(repo, 'a -> b.txt'), 'arrow rename\n', 'utf8');
    runGit(['add', 'a -> b.txt'], repo);
    runGit(['commit', '-m', 'add arrow file'], repo);
    runGit(['mv', 'a -> b.txt', 'c -> d.txt'], repo);

    const posixSnap = runNode(snapshotScript, ['--snapshot'], subCwd);
    assert(posixSnap.status === 0, `snapshot-state posix special paths failed: ${posixSnap.stderr}`);
    const posixFiles = JSON.parse(readFileSync(JSON.parse(posixSnap.stdout).snapshotFile, 'utf8')).files;
    assert(/^[a-f0-9]{64}$/.test(posixFiles['.env.local -> backup'] ?? ''), 'failed to hash .env.local -> backup');
    assert(/^[a-f0-9]{64}$/.test(posixFiles['tab\tname.txt'] ?? ''), 'failed to hash tab\\tname.txt');
    assert(/^[a-f0-9]{64}$/.test(posixFiles['c -> d.txt'] ?? ''), 'failed to hash arrow rename destination');
    assert(!('a -> b.txt' in posixFiles), 'snapshot-state leaked ORIG_PATH for arrow rename');

    const posixCommit = runNode(commitScript, [], subCwd);
    assert(posixCommit.status === 0, `inspect-commit-state posix special paths failed: ${posixCommit.stderr}`);
    const posixCommitOut = JSON.parse(posixCommit.stdout);
    assert(
      posixCommitOut.secretHazards?.includes('.env.local -> backup'),
      'inspect-commit-state missed .env.local -> backup secret hazard',
    );
    assert(
      posixCommitOut.untracked?.includes('tab\tname.txt'),
      'inspect-commit-state missed tab\\tname.txt',
    );
    assert(
      posixCommitOut.staged?.some((s) => s.code === 'R' && s.file === 'c -> d.txt'),
      'inspect-commit-state missed arrow rename destination',
    );
  }

  // Valid & dangling symlinks + target-change verification (skip only if OS forbids symlinks).
  const validLink = join(repo, 'link-valid.txt');
  const danglingLink = join(repo, 'link-dangling.txt');
  let symlinksSupported = true;
  try {
    symlinkSync('src/app.txt', validLink);
    symlinkSync('does-not-exist-1', danglingLink);
  } catch (err) {
    if (process.platform === 'win32' && (err.code === 'EPERM' || err.code === 'EACCES')) {
      symlinksSupported = false;
    } else {
      throw err;
    }
  }
  if (symlinksSupported) {
    const linkSnap = runNode(snapshotScript, ['--snapshot'], subCwd);
    assert(linkSnap.status === 0, `snapshot-state symlink failed: ${linkSnap.stderr}`);
    const linkFiles = JSON.parse(readFileSync(JSON.parse(linkSnap.stdout).snapshotFile, 'utf8')).files;
    assert(/^symlink:[a-f0-9]{64}$/.test(linkFiles['link-valid.txt'] ?? ''), 'valid symlink not hashed as symlink:<sha256>');
    assert(/^symlink:[a-f0-9]{64}$/.test(linkFiles['link-dangling.txt'] ?? ''), 'dangling symlink not hashed as symlink:<sha256>');

    unlinkSync(danglingLink);
    symlinkSync('does-not-exist-2', danglingLink);
    const linkVerify = runNode(snapshotScript, ['--verify'], subCwd);
    assert(linkVerify.status === 1, 'retargeted dangling symlink did not trigger verify failure');
    assert(
      JSON.parse(linkVerify.stdout).mutations?.some((m) => m.includes('link-dangling.txt')),
      'verify did not report retargeted dangling symlink',
    );
  }

  // Verify missing snapshot file gives a clear error.
  const missingVerify = runNode(snapshotScript, ['--verify', join(repo, 'does-not-exist.json')], subCwd);
  assert(missingVerify.status === 1 && missingVerify.stderr.includes('Snapshot file not found'), 'missing snapshot verify did not fail clearly');

  // Verify snapshot-state exits 2 on a clean repo with no diff.
  runGit(['commit', '-am', 'clean repo b'], repoB);
  const cleanSnapB = runNode(snapshotScript, ['--snapshot'], repoB);
  assert(cleanSnapB.status === 2, `clean snapshot expected exit 2, got ${cleanSnapB.status}`);

  // Verify missing values for --base and --range fail explicitly.
  const snapMissingBase = runNode(snapshotScript, ['--snapshot', '--base'], subCwd);
  assert(snapMissingBase.status === 1, 'snapshot-state accepted missing --base value');
  const snapMissingRange = runNode(snapshotScript, ['--snapshot', '--range'], subCwd);
  assert(snapMissingRange.status === 1, 'snapshot-state accepted missing --range value');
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

  // Verify all scripts report missing git executable distinctly (ENOENT).
  const noPathEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !/^path$/i.test(k)),
  );
  noPathEnv.PATH = nonRepo;
  for (const [script, args] of [
    [snapshotScript, ['--snapshot']],
    [commitScript, []],
    [prScript, []],
  ]) {
    const out = runNode(script, args, repo, noPathEnv);
    assert(out.status === 1 && out.stderr.includes('git executable not found'), `expected git ENOENT error for ${script}, got: ${out.stderr}`);
  }
} finally {
  rmSync(repo, { recursive: true, force: true });
  rmSync(repoB, { recursive: true, force: true });
  rmSync(nonRepo, { recursive: true, force: true });
  if (defaultSnapshotPath) rmSync(defaultSnapshotPath, { force: true });
  if (defaultSnapshotPathB) rmSync(defaultSnapshotPathB, { force: true });
}

console.log(`Skill scripts smoke test passed on ${process.platform}`);
