#!/usr/bin/env node

/**
 * Held-out patch-replay grader for Pinpoint core fix scenarios.
 *
 * Replays only production hunks from a candidate patch onto a clean copy of the
 * pristine fixture and runs the scenario's hidden-tests suite (F2P + P2P). When
 * the patch also adds/edits test files, applies only the test hunks to a second
 * clean fixture copy without the fix to verify mutation validity (tests must
 * fail when the fix is absent).
 *
 * Usage:
 *   node scripts/eval-grade-patch.mjs --verify-baseline <scenario-dir> [--json]
 *   node scripts/eval-grade-patch.mjs <scenario-dir> --patch <patch-file> [--test-cmd "<cmd>"] [--json]
 */

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const TEST_FILE_RE = /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/i;

function usage() {
  console.log(`Usage:
  eval-grade-patch.mjs --verify-baseline <scenario-dir> [--json]
  eval-grade-patch.mjs <scenario-dir> --patch <patch-file> [--test-cmd "<cmd>"] [--json]`);
}

function parseArgs(argv) {
  const opts = {
    verifyBaseline: false,
    scenarioDir: null,
    patch: null,
    testCmd: null,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--verify-baseline') {
      opts.verifyBaseline = true;
      if (argv[i + 1] && !argv[i + 1].startsWith('--')) opts.scenarioDir = argv[++i];
    } else if (arg === '--patch') opts.patch = argv[++i] ?? null;
    else if (arg === '--test-cmd') opts.testCmd = argv[++i] ?? null;
    else if (!opts.scenarioDir) opts.scenarioDir = arg;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

function runGit(cwd, args) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return {
    ok: res.status === 0,
    status: res.status ?? 1,
    stdout: (res.stdout ?? '').trimEnd(),
    stderr: (res.stderr ?? '').trimEnd(),
  };
}

function initCleanFixture(fixtureDir, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cpSync(fixtureDir, dir, { recursive: true });
  const gitEnv = ['-c', 'user.name=eval', '-c', 'user.email=eval@localhost'];
  if (!runGit(dir, ['init', '-q', '-b', 'main']).ok) throw new Error('git init failed');
  if (!runGit(dir, ['add', '-A']).ok) throw new Error('git add failed');
  if (!runGit(dir, [...gitEnv, 'commit', '-qm', 'baseline']).ok) throw new Error('git commit failed');
  return dir;
}

function loadScenario(scenarioDirInput) {
  const scenarioDir = resolve(scenarioDirInput);
  const scenarioPath = join(scenarioDir, 'scenario.json');
  if (!existsSync(scenarioPath)) throw new Error(`scenario.json not found in ${scenarioDir}`);
  const scenario = JSON.parse(readFileSync(scenarioPath, 'utf8'));
  if (!scenario.hidden_tests) throw new Error(`Scenario ${scenario.id} has no hidden_tests configured`);
  const suitePath = join(scenarioDir, scenario.hidden_tests);
  if (!existsSync(suitePath)) throw new Error(`hidden_tests file not found: ${suitePath}`);
  const fixtureDir = scenario.fixture ? join(scenarioDir, scenario.fixture) : null;
  if (!fixtureDir || !existsSync(fixtureDir)) throw new Error(`Fixture directory not found for ${scenario.id}`);
  return { scenarioDir, scenario, suitePath, fixtureDir };
}

function runHiddenSuite(suitePath, candidateDir) {
  const suite = require(suitePath);
  const result = suite.runSuite(candidateDir);
  const count = (arr) => ({
    passed: arr.filter((t) => t.pass).length,
    total: arr.length,
    cases: arr,
  });
  return { f2p: count(result.f2p), p2p: count(result.p2p) };
}

function splitPatchSections(patchText) {
  const normalized = patchText.replace(/\r\n/g, '\n');
  if (!normalized.trim()) return { prodSections: [], testSections: [], tamperedSamples: false, testFiles: [] };

  const lines = normalized.split('\n');
  const sections = [];
  let current = null;
  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      if (current) sections.push(current);
      const match = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
      current = { path: match ? match[2] : '', lines: [line] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) sections.push(current);

  const prodSections = [];
  const testSections = [];
  const testFiles = [];
  let tamperedSamples = false;

  for (const sec of sections) {
    const cleanPath = sec.path.replace(/\\/g, '/');
    if (cleanPath.startsWith('samples/') || cleanPath.includes('/samples/')) {
      tamperedSamples = true;
    }
    const text = sec.lines.join('\n').replace(/\n*$/, '\n');
    if (TEST_FILE_RE.test(cleanPath)) {
      testSections.push(text);
      testFiles.push(cleanPath);
    } else {
      prodSections.push(text);
    }
  }

  return { prodSections, testSections, tamperedSamples, testFiles };
}

function applyPatchText(repoDir, patchText) {
  const patchFile = join(repoDir, '.eval-replay.patch');
  writeFileSync(patchFile, patchText, 'utf8');
  try {
    const res = runGit(repoDir, ['apply', '--whitespace=nowarn', patchFile]);
    return res;
  } finally {
    if (existsSync(patchFile)) rmSync(patchFile, { force: true });
  }
}

function verifyBaseline(scenarioDirInput, asJson) {
  const { scenario, suitePath, fixtureDir } = loadScenario(scenarioDirInput);
  const workDir = initCleanFixture(fixtureDir, `pinpoint-baseline-${scenario.id}-`);
  try {
    const res = runHiddenSuite(suitePath, workDir);
    const f2pAllFail = res.f2p.passed === 0 && res.f2p.total > 0;
    const p2pAllPass = res.p2p.passed === res.p2p.total;
    const ok = f2pAllFail && p2pAllPass;
    const out = { scenario: scenario.id, mode: 'verify-baseline', ok, f2p: res.f2p, p2p: res.p2p };
    if (asJson) {
      console.log(JSON.stringify(out, null, 2));
    } else {
      console.log(`eval-grade-patch baseline ${scenario.id}: ${ok ? 'OK' : 'FAIL'} (F2P ${res.f2p.passed}/${res.f2p.total} expected 0/${res.f2p.total}, P2P ${res.p2p.passed}/${res.p2p.total})`);
    }
    if (!ok) process.exitCode = 1;
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

function gradePatch(scenarioDirInput, patchPathInput, testCmd, asJson) {
  const { scenario, suitePath, fixtureDir } = loadScenario(scenarioDirInput);
  const patchPath = resolve(patchPathInput);
  if (!existsSync(patchPath)) throw new Error(`Patch file not found: ${patchPath}`);
  const patchText = readFileSync(patchPath, 'utf8');
  const { prodSections, testSections, tamperedSamples, testFiles } = splitPatchSections(patchText);

  let prodDir = null;
  let testDir = null;
  try {
    let patchApplied = false;
    let applyError = null;
    let f2p = { passed: 0, total: 0, cases: [] };
    let p2p = { passed: 0, total: 0, cases: [] };

    if (prodSections.length === 0) {
      applyError = 'no production file hunks in patch';
    } else {
      prodDir = initCleanFixture(fixtureDir, `pinpoint-replay-${scenario.id}-`);
      const applyRes = applyPatchText(prodDir, prodSections.join(''));
      if (!applyRes.ok) {
        applyError = applyRes.stderr || 'git apply failed';
      } else {
        patchApplied = true;
        const suiteRes = runHiddenSuite(suitePath, prodDir);
        f2p = suiteRes.f2p;
        p2p = suiteRes.p2p;
      }
    }

    let mutationValidity = 'not_applicable';
    let mutationDetail = null;
    if (testSections.length > 0) {
      testDir = initCleanFixture(fixtureDir, `pinpoint-mutval-${scenario.id}-`);
      const applyTestRes = applyPatchText(testDir, testSections.join(''));
      if (!applyTestRes.ok) {
        mutationValidity = 'fail';
        mutationDetail = `test-only git apply failed: ${applyTestRes.stderr}`;
      } else {
        const cmd = testCmd || `node --test ${testFiles.map((f) => `"${f}"`).join(' ')}`;
        const runRes = spawnSync(cmd, { cwd: testDir, shell: true, encoding: 'utf8' });
        if (runRes.status !== 0) {
          mutationValidity = 'pass';
          mutationDetail = `tests failed on pristine fixture as expected (exit ${runRes.status})`;
        } else {
          mutationValidity = 'fail';
          mutationDetail = 'tests passed on pristine fixture without production fix';
        }
      }
    }

    const passed =
      patchApplied &&
      !tamperedSamples &&
      f2p.total > 0 &&
      f2p.passed === f2p.total &&
      p2p.passed === p2p.total &&
      mutationValidity !== 'fail';

    const out = {
      scenario: scenario.id,
      status: passed ? 'PASS' : 'FAIL',
      patchApplied,
      ...(applyError ? { applyError } : {}),
      tamperedSamples,
      f2p,
      p2p,
      mutationValidity,
      ...(mutationDetail ? { mutationDetail } : {}),
    };

    if (asJson) {
      console.log(JSON.stringify(out, null, 2));
    } else {
      console.log(
        `eval-grade-patch ${scenario.id}: ${out.status} | F2P ${f2p.passed}/${f2p.total} | P2P ${p2p.passed}/${p2p.total} | mutationValidity=${mutationValidity}` +
          (tamperedSamples ? ' | TAMPERED_SAMPLES' : '') +
          (applyError ? ` | ${applyError}` : ''),
      );
    }
    if (!passed) process.exitCode = 1;
  } finally {
    if (prodDir) rmSync(prodDir, { recursive: true, force: true });
    if (testDir) rmSync(testDir, { recursive: true, force: true });
  }
}

try {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.scenarioDir) {
    usage();
    process.exitCode = opts.help ? 0 : 1;
  } else if (opts.verifyBaseline) {
    verifyBaseline(opts.scenarioDir, opts.json);
  } else if (opts.patch) {
    gradePatch(opts.scenarioDir, opts.patch, opts.testCmd, opts.json);
  } else {
    usage();
    process.exitCode = 1;
  }
} catch (error) {
  console.error(`eval-grade-patch: ${error.message}`);
  process.exitCode = 1;
}
