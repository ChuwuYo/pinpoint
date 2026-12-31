#!/usr/bin/env node

/**
 * Deterministic pre-staging repository inspector for pinpoint-deliver.
 * Read-only: never modifies repository state.
 *
 * Usage:
 *   node scripts/inspect-commit-state.mjs [--log-count 10]
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const COMMIT_VALIDATORS = [
  '.commitlintrc',
  '.commitlintrc.json',
  '.commitlintrc.yaml',
  '.commitlintrc.yml',
  '.commitlintrc.js',
  '.commitlintrc.cjs',
  '.commitlintrc.mjs',
  'commitlint.config.js',
  'commitlint.config.cjs',
  'commitlint.config.mjs',
  'commitlint.config.ts',
  '.husky/commit-msg',
  '.git/hooks/commit-msg',
  'lefthook.yml',
  '.pre-commit-config.yaml',
];

function findCommitValidators(root) {
  return COMMIT_VALIDATORS.filter((rel) => existsSync(join(root, rel)));
}

function usage() {
  console.log('Usage: inspect-commit-state.mjs [--log-count 10]');
}

function runGit(args, { trim = true } = {}) {
  const res = spawnSync('git', args, { encoding: 'utf8' });
  return {
    ok: res.status === 0,
    stdout: trim ? (res.stdout ?? '').trimEnd() : (res.stdout ?? ''),
    stderr: (res.stderr || res.error?.message || '').trimEnd(),
    errorCode: res.error?.code ?? null,
  };
}

function assertGitRepo(top) {
  if (top.ok) return;
  if (top.errorCode === 'ENOENT') {
    throw new Error(`git executable not found: ${top.stderr}`);
  }
  throw new Error(`Not inside a git repository: ${top.stderr || 'git rev-parse failed'}`);
}

const SECRET_PATTERNS = [
  /(^|\/)\.env(\.|$)/i,
  /\.(pem|key|p12|pfx|jks|keystore)$/i,
  /(^|\/)(id_rsa|id_ed25519|credentials\.json|secrets?\.(json|ya?ml|toml))$/i,
];

function isPotentialSecret(path) {
  return SECRET_PATTERNS.some((re) => re.test(path));
}

function parseLogCount(argv) {
  const idx = argv.indexOf('--log-count');
  if (idx === -1) return 10;
  const parsed = Number.parseInt(argv[idx + 1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 50) : 10;
}

try {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    usage();
    process.exit(0);
  }

  const top = runGit(['rev-parse', '--show-toplevel']);
  assertGitRepo(top);

  const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
  const status = runGit(['status', '--porcelain=v1', '-uall', '-z'], { trim: false });
  if (!status.ok) {
    throw new Error(`git status failed: ${status.stderr || 'unknown error'}`);
  }
  const stagedStat = runGit(['diff', '--cached', '--stat']);
  const unstagedStat = runGit(['diff', '--stat']);
  const worktrees = runGit(['worktree', 'list', '--porcelain']);
  const submodules = runGit(['submodule', 'status']);
  const logCount = parseLogCount(process.argv.slice(2));
  const recentCommits = runGit(['log', `-n${logCount}`, '--pretty=format:%h %s']);

  const staged = [];
  const unstaged = [];
  const untracked = [];
  const secretHazards = [];

  const parts = status.stdout ? status.stdout.split('\0') : [];
  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    const x = entry[0];
    const y = entry[1];
    const file = entry.slice(3);
    if (x === '?' && y === '?') {
      untracked.push(file);
    } else {
      if (x !== ' ') staged.push({ code: x, file });
      if (y !== ' ') unstaged.push({ code: y, file });
    }
    if (isPotentialSecret(file)) secretHazards.push(file);
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
      i += 1;
    }
  }

  const report = {
    root: top.stdout,
    branch: branch.ok ? branch.stdout : null,
    counts: {
      staged: staged.length,
      unstaged: unstaged.length,
      untracked: untracked.length,
    },
    staged,
    unstaged,
    untracked,
    secretHazards,
    stagedStat: stagedStat.stdout || null,
    unstagedStat: unstagedStat.stdout || null,
    worktreeCount: worktrees.ok ? worktrees.stdout.split(/\r?\n/).filter((l) => l.startsWith('worktree ')).length : 1,
    hasSubmodules: Boolean(submodules.ok && submodules.stdout.trim()),
    commitValidators: findCommitValidators(top.stdout),
    recentCommits: recentCommits.ok && recentCommits.stdout ? recentCommits.stdout.split(/\r?\n/) : [],
  };

  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(`inspect-commit-state: ${error.message}`);
  process.exitCode = 1;
}
