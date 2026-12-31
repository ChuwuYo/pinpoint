#!/usr/bin/env node

/**
 * Deterministic read-only preflight and mutation detector for pinpoint-review.
 *
 * Usage:
 *   node scripts/snapshot-state.mjs --snapshot [file] [--base <ref>] [--range <range>]
 *   node scripts/snapshot-state.mjs --verify [file]
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const DEFAULT_SNAPSHOT = Symbol('default-snapshot');

function defaultSnapshotFile(repoRoot) {
  const key = createHash('sha256').update(resolve(repoRoot)).digest('hex').slice(0, 12);
  return join(tmpdir(), `pinpoint-review-before-${key}.json`);
}

function usage() {
  console.log(`Usage:
  snapshot-state.mjs --snapshot [file] [--base <ref>] [--range <range>]
  snapshot-state.mjs --verify [file]

Defaults [file] to a per-repository path under ${tmpdir()}.`);
}

function runGit(args, { trim = true } = {}) {
  const res = spawnSync('git', args, { encoding: 'utf8' });
  return {
    ok: res.status === 0,
    status: res.status ?? 1,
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

function hashFile(repoRoot, filePath) {
  const abs = resolve(repoRoot, filePath);
  let st;
  try {
    st = lstatSync(abs);
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
  if (st.isSymbolicLink()) {
    return `symlink:${createHash('sha256').update(readlinkSync(abs)).digest('hex')}`;
  }
  if (!st.isFile()) return `nonfile:${st.mode}`;
  return createHash('sha256').update(readFileSync(abs)).digest('hex');
}

function captureState() {
  const top = runGit(['rev-parse', '--show-toplevel']);
  assertGitRepo(top);
  const head = runGit(['rev-parse', '--verify', 'HEAD']);
  const status = runGit(['status', '--porcelain=v1', '-uall', '-z'], { trim: false });
  if (!status.ok) {
    throw new Error(`git status failed: ${status.stderr || 'unknown error'}`);
  }
  const stagedDiff = runGit(['diff', '--cached', '--raw']);
  const unstagedDiff = runGit(['diff', '--raw']);

  const files = {};
  const parts = status.stdout ? status.stdout.split('\0') : [];
  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    const x = entry[0];
    const y = entry[1];
    const filePath = entry.slice(3);
    files[filePath] = hashFile(top.stdout, filePath);
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
      i += 1;
    }
  }

  return {
    root: top.stdout,
    head: head.ok ? head.stdout : null,
    status: status.stdout,
    stagedHash: createHash('sha256').update(stagedDiff.stdout).digest('hex'),
    unstagedHash: createHash('sha256').update(unstagedDiff.stdout).digest('hex'),
    files,
  };
}

function preflightDiff(base, range) {
  let diffCmd;
  if (range) {
    diffCmd = ['diff', '--stat', range];
  } else if (base) {
    const verifyBase = runGit(['rev-parse', '--verify', base]);
    if (!verifyBase.ok) {
      return { ok: false, error: `Base ref does not resolve: ${base}` };
    }
    diffCmd = ['diff', '--stat', `${base}...HEAD`];
  } else {
    const unstaged = runGit(['diff', '--stat']);
    const staged = runGit(['diff', '--cached', '--stat']);
    const combined = [staged.stdout, unstaged.stdout].filter(Boolean).join('\n');
    if (!combined) {
      return { ok: false, error: 'Diff is empty (no staged or unstaged changes; pass --base or --range to review committed changes).' };
    }
    return { ok: true, scope: 'worktree (staged + unstaged)', summary: combined };
  }

  const res = runGit(diffCmd);
  if (!res.ok) {
    return { ok: false, error: `Diff command failed (git ${diffCmd.join(' ')}): ${res.stderr}` };
  }
  if (!res.stdout.trim()) {
    return { ok: false, error: `Diff is empty for git ${diffCmd.join(' ')}` };
  }
  return { ok: true, scope: range || `${base}...HEAD`, summary: res.stdout };
}

function parseArgs(argv) {
  const opts = { snapshot: null, verify: null, base: null, range: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--snapshot') {
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        opts.snapshot = next;
        i += 1;
      } else {
        opts.snapshot = DEFAULT_SNAPSHOT;
      }
    } else if (arg === '--verify') {
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        opts.verify = next;
        i += 1;
      } else {
        opts.verify = DEFAULT_SNAPSHOT;
      }
    } else if (arg === '--base') {
      const val = argv[++i];
      if (!val || val.startsWith('--')) throw new Error('Missing value for --base');
      opts.base = val;
    } else if (arg === '--range') {
      const val = argv[++i];
      if (!val || val.startsWith('--')) throw new Error('Missing value for --range');
      opts.range = val;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

try {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    usage();
  } else if (opts.snapshot) {
    const state = captureState();
    const snapshotFile = opts.snapshot === DEFAULT_SNAPSHOT ? defaultSnapshotFile(state.root) : opts.snapshot;
    const diff = preflightDiff(opts.base, opts.range);
    mkdirSync(dirname(resolve(snapshotFile)), { recursive: true });
    writeFileSync(snapshotFile, JSON.stringify(state, null, 2), 'utf8');
    console.log(JSON.stringify({ mode: 'snapshot', snapshotFile, head: state.head, diff }, null, 2));
    if (!diff.ok) process.exitCode = 2;
  } else if (opts.verify) {
    const after = captureState();
    const verifyFile = opts.verify === DEFAULT_SNAPSHOT ? defaultSnapshotFile(after.root) : opts.verify;
    if (!existsSync(verifyFile)) {
      throw new Error(`Snapshot file not found: ${verifyFile}. Run --snapshot first, or verify manually with git status --porcelain.`);
    }
    const before = JSON.parse(readFileSync(verifyFile, 'utf8'));
    const mutations = [];
    if (before.head !== after.head) mutations.push(`HEAD changed: ${before.head} -> ${after.head}`);
    if (before.status !== after.status) mutations.push('git status changed during review');
    if (before.stagedHash !== after.stagedHash) mutations.push('staged index changed during review');
    if (before.unstagedHash !== after.unstagedHash) mutations.push('unstaged diff changed during review');
    const allKeys = new Set([...Object.keys(before.files), ...Object.keys(after.files)]);
    for (const k of allKeys) {
      if (before.files[k] !== after.files[k]) {
        mutations.push(`file content changed: ${k}`);
      }
    }
    const clean = mutations.length === 0;
    console.log(JSON.stringify({ mode: 'verify', readOnlyVerified: clean, mutations }, null, 2));
    if (!clean) process.exitCode = 1;
  } else {
    usage();
    process.exitCode = 1;
  }
} catch (error) {
  console.error(`snapshot-state: ${error.message}`);
  process.exitCode = 1;
}
