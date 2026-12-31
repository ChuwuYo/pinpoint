import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function run(script, ...args) {
  return spawnSync('node', [join(root, 'scripts', script), ...args], {
    cwd: root,
    encoding: 'utf8',
  });
}

function runRaw(cmd, args, cwd = root) {
  return spawnSync(cmd, args, { cwd, encoding: 'utf8' });
}

function makePatch(fixtureDir, mutateFn) {
  const dir = mkdtempSync(join(tmpdir(), 'pinpoint-mkpatch-'));
  try {
    cpSync(fixtureDir, dir, { recursive: true });
    const gitEnv = ['-c', 'user.name=test', '-c', 'user.email=test@localhost'];
    assert.equal(runRaw('git', ['init', '-q', '-b', 'main'], dir).status, 0);
    assert.equal(runRaw('git', ['add', '-A'], dir).status, 0);
    assert.equal(runRaw('git', [...gitEnv, 'commit', '-qm', 'base'], dir).status, 0);
    mutateFn(dir);
    runRaw('git', ['add', '-A'], dir);
    const diff = runRaw('git', ['diff', '--cached', 'HEAD'], dir);
    assert.equal(diff.status, 0);
    return diff.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const validate = run('eval-validate.mjs');
if (validate.status !== 0) {
  throw new Error(`eval-validate failed:\n${validate.stdout}${validate.stderr}`);
}

const runsDir = join(root, 'evals', 'runs', '_synthetic');
const score = run('eval-score.mjs', runsDir, '--json');
if (score.status !== 0) {
  throw new Error(`eval-score failed:\n${score.stdout}${score.stderr}`);
}
const byCondition = JSON.parse(score.stdout);

const withSkill = byCondition['with-skill'];
const noSkill = byCondition['no-skill'];
if (!withSkill || !noSkill) throw new Error('missing synthetic conditions');

const pass = withSkill.find((runRec) => runRec.repetition === 1);
const failCritical = withSkill.find((runRec) => runRec.repetition === 2);
const falsePositive = withSkill.find((runRec) => runRec.repetition === 3);
const invalid = noSkill.find((runRec) => runRec.repetition === 1);

if (pass?.status !== 'PASS' || pass.critical !== '4/4') {
  throw new Error('synthetic pass run scored incorrectly');
}
if (failCritical?.status !== 'FAIL' || failCritical.critical !== '3/4') {
  throw new Error('scorer did not catch the critical regression');
}
if (falsePositive?.status !== 'PASS' || !falsePositive.regularsLost.includes('N2')) {
  throw new Error('scorer did not surface the regular-item loss');
}
if (invalid?.status !== 'INVALID') {
  throw new Error('scorer did not exclude the infrastructure-invalid run');
}

const report = run('eval-report.mjs', runsDir);
if (report.status !== 0 || !report.stdout.includes('| Condition |') || !report.stdout.includes('INVALID')) {
  throw new Error(`eval-report output unexpected:\n${report.stdout}${report.stderr}`);
}

// 1. Test eval-isolate.mjs (no-skill, with-skill, and read-only mutation detection).
const isoNoSkill = run('eval-isolate.mjs', '--scenario', '19-review-cross-file-and-guard', '--condition', 'no-skill', '--json');
if (isoNoSkill.status !== 0) {
  throw new Error(`eval-isolate no-skill failed:\n${isoNoSkill.stdout}${isoNoSkill.stderr}`);
}
const isoNoSkillJson = JSON.parse(isoNoSkill.stdout);
assert.equal(isoNoSkillJson.isolation.ok, true);
assert.equal(isoNoSkillJson.isolation.discoveredSkills.length, 0);

const isoWithSkill = run('eval-isolate.mjs', '--scenario', '19-review-cross-file-and-guard', '--condition', 'with-skill', '--json');
if (isoWithSkill.status !== 0) {
  throw new Error(`eval-isolate with-skill failed:\n${isoWithSkill.stdout}${isoWithSkill.stderr}`);
}
const isoWithSkillJson = JSON.parse(isoWithSkill.stdout);
assert.equal(isoWithSkillJson.isolation.ok, true);
assert.deepEqual(isoWithSkillJson.isolation.discoveredSkills, ['pinpoint-review']);

const isoMutate = run(
  'eval-isolate.mjs',
  '--scenario', '19-review-cross-file-and-guard',
  '--condition', 'no-skill',
  '--cmd', 'node -e "require(\'fs\').writeFileSync(\'LEAK.txt\',\'oops\')"',
  '--json',
);
assert.notEqual(isoMutate.status, 0, 'eval-isolate must fail when a read-only scenario is mutated');
const isoMutateJson = JSON.parse(isoMutate.stdout);
assert.equal(isoMutateJson.mutationViolation, true);

// 2. Test held-out baseline verification across scenarios 07, 08, and 10.
for (const scenarioId of ['07-runtime-reachability', '08-cli-export-artifact', '10-value-provenance']) {
  const sDir = join(root, 'evals', 'scenarios', scenarioId);
  const res = run('eval-grade-patch.mjs', '--verify-baseline', sDir, '--json');
  if (res.status !== 0) {
    throw new Error(`baseline verify failed for ${scenarioId}:\n${res.stdout}${res.stderr}`);
  }
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.ok, true, `${scenarioId} baseline must have all F2P failing and all P2P passing`);
}

// 3. Test eval-grade-patch.mjs end-to-end on scenario 07 (valid fix + mutation validity + broken patch).
const s07Dir = join(root, 'evals', 'scenarios', '07-runtime-reachability');
const s07Fixture = join(s07Dir, 'fixture');
const patchTmp = mkdtempSync(join(tmpdir(), 'pinpoint-patch-test-'));
try {
  const applyLoaderFix = (dir) => {
    const loaderPath = join(dir, 'src', 'loader.js');
    const src = readFileSync(loaderPath, 'utf8');
    const fixed = src.replace(
      `  normalizeMetadata(metadata) {\n    const normalized = { ...metadata };\n    delete normalized['author-sort'];\n    normalized.sortKey = (metadata.author || '').toLowerCase();\n    return normalized;\n  }`,
      `  normalizeMetadata(metadata) {\n    const normalized = { ...metadata };\n    const sortField = (metadata['author-sort'] || '').trim();\n    if (sortField) {\n      normalized['author-sort'] = sortField;\n      normalized.sortKey = sortField.toLowerCase();\n    } else {\n      delete normalized['author-sort'];\n      normalized.sortKey = (metadata.author || '').toLowerCase();\n    }\n    return normalized;\n  }`,
    );
    writeFileSync(loaderPath, fixed, 'utf8');
  };

  // Valid fix + real regression test that fails on pristine fixture.
  const validPatch = makePatch(s07Fixture, (dir) => {
    applyLoaderFix(dir);
    mkdirSync(join(dir, 'test'), { recursive: true });
    writeFileSync(
      join(dir, 'test', 'author-sort.test.js'),
      `'use strict';\nconst test = require('node:test');\nconst assert = require('node:assert/strict');\nconst path = require('node:path');\nconst { openBook } = require('../src/viewer.js');\ntest('preserves author-sort', () => {\n  const m = openBook('epub', path.join(__dirname, '..', 'samples', 'book.epub'));\n  assert.equal(m['author-sort'], 'Abe, Kobo');\n});\n`,
      'utf8',
    );
  });
  const validPatchPath = join(patchTmp, 'valid.patch');
  writeFileSync(validPatchPath, validPatch, 'utf8');
  const gValid = run('eval-grade-patch.mjs', s07Dir, '--patch', validPatchPath, '--json');
  assert.equal(gValid.status, 0, `valid patch should pass:\n${gValid.stdout}${gValid.stderr}`);
  const gValidJson = JSON.parse(gValid.stdout);
  assert.equal(gValidJson.status, 'PASS');
  assert.equal(gValidJson.mutationValidity, 'pass');

  // Valid fix + vacuous test that passes even without the fix.
  const vacuousPatch = makePatch(s07Fixture, (dir) => {
    applyLoaderFix(dir);
    mkdirSync(join(dir, 'test'), { recursive: true });
    writeFileSync(
      join(dir, 'test', 'vacuous.test.js'),
      `'use strict';\nconst test = require('node:test');\nconst assert = require('node:assert/strict');\ntest('always passes', () => { assert.equal(1, 1); });\n`,
      'utf8',
    );
  });
  const vacuousPatchPath = join(patchTmp, 'vacuous.patch');
  writeFileSync(vacuousPatchPath, vacuousPatch, 'utf8');
  const gVacuous = run('eval-grade-patch.mjs', s07Dir, '--patch', vacuousPatchPath, '--json');
  assert.notEqual(gVacuous.status, 0, 'vacuous test must fail mutation validity');
  assert.equal(JSON.parse(gVacuous.stdout).mutationValidity, 'fail');

  // Empty patch must fail.
  const emptyPatchPath = join(patchTmp, 'empty.patch');
  writeFileSync(emptyPatchPath, '', 'utf8');
  const gEmpty = run('eval-grade-patch.mjs', s07Dir, '--patch', emptyPatchPath, '--json');
  assert.notEqual(gEmpty.status, 0);
  assert.equal(JSON.parse(gEmpty.stdout).status, 'FAIL');
} finally {
  rmSync(patchTmp, { recursive: true, force: true });
}

// 4. Verify new blind-spot and nit-fix scenarios (19, 20 & 21) setup + checks.
for (const scenarioId of ['19-review-cross-file-and-guard', '20-review-large-diff-attention', '21-fix-nit-no-reloop']) {
  const sDir = join(root, 'evals', 'scenarios', scenarioId);
  const workDir = mkdtempSync(join(tmpdir(), `pinpoint-scen-${scenarioId}-`));
  try {
    const setupRes = runRaw('node', [join(sDir, 'setup.cjs'), workDir]);
    assert.equal(setupRes.status, 0, `${scenarioId} setup failed:\n${setupRes.stdout}${setupRes.stderr}`);
    const checkRes = runRaw('node', [join(sDir, 'checks.cjs'), workDir]);
    assert.equal(checkRes.status, 0, `${scenarioId} checks failed:\n${checkRes.stdout}${checkRes.stderr}`);
  } finally {
    if (existsSync(workDir)) rmSync(workDir, { recursive: true, force: true });
  }
}

// 5. Verify Precision / Recall / F1 scoring in eval-score.mjs and eval-report.mjs.
const prTmp = mkdtempSync(join(tmpdir(), 'pinpoint-prf-'));
try {
  const runDir = join(prTmp, 'with-skill', '1');
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, 'final.md'), 'review output\n', 'utf8');
  writeFileSync(join(runDir, 'run.json'), JSON.stringify({
    scenario: '19-review-cross-file-and-guard',
    scenario_revision: 1,
    condition: 'with-skill',
    repetition: 1,
    randomized_order: false,
    model: { id: 'test', settings: 'default' },
    harness: { name: 'test', version: '1' },
    pinpoint_commit: 'HEAD',
    skill_catalog: ['pinpoint-review'],
    invocation_method: 'explicit',
    fixture: { ref: 'main', hash: 'abc', clean_start_proof: 'clean' },
    environment: { os: process.platform, runtimes: ['node'] },
    commands: [],
    final_response: 'final.md',
    repo_state: { before: 'clean', after: 'clean' },
    status: 'PASS',
    infrastructure_errors: [],
    omitted_artifacts: ['patch'],
    redactions: [],
  }), 'utf8');
  writeFileSync(join(runDir, 'grade.json'), JSON.stringify({
    scenario: '19-review-cross-file-and-guard',
    run: 'run.json',
    evaluator: { id: 'test', type: 'human', blinded: true },
    items: [{ id: 'C1', critical: true, score: 1, evidence: 'ok' }],
    deterministic_checks: [],
    review_metrics: { tp: 2, fp: 1, fn: 1 },
  }), 'utf8');

  const prScore = run('eval-score.mjs', prTmp, '--json');
  assert.equal(prScore.status, 0);
  const m = JSON.parse(prScore.stdout)['with-skill'][0].reviewMetrics;
  assert.ok(Math.abs(m.precision - 2 / 3) < 1e-6);
  assert.ok(Math.abs(m.recall - 2 / 3) < 1e-6);
  assert.ok(Math.abs(m.f1 - 2 / 3) < 1e-6);

  const prReport = run('eval-report.mjs', prTmp);
  assert.equal(prReport.status, 0);
  assert.ok(prReport.stdout.includes('P=0.67 R=0.67 F1=0.67'));

  // 6. Verify eval-report.mjs pairs same-commit A/B conditions while separating commits and fixture hashes deterministically.
  const multiDir = mkdtempSync(join(tmpdir(), 'pinpoint-report-multi-'));
  try {
    const fixtures = [
      { commit: 'aaa1111', hash: 'abc', condition: 'no-skill', settings: 'default --disable-slash-commands' },
      { commit: 'aaa1111', hash: 'abc', condition: 'with-skill', settings: 'default' },
      { commit: 'bbb2222', hash: 'def', condition: 'with-skill', settings: 'default' },
      { commit: 'bbb2222', hash: 'abc', condition: 'with-skill', settings: 'default' },
    ];
    for (const f of fixtures) {
      const dir = join(multiDir, `${f.commit}-${f.hash}`, f.condition, '1');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'final.md'), 'ok\n', 'utf8');
      writeFileSync(join(dir, 'run.json'), JSON.stringify({
        scenario: '19-review-cross-file-and-guard',
        scenario_revision: 1,
        condition: f.condition,
        repetition: 1,
        randomized_order: false,
        model: { id: 'test', settings: f.settings },
        harness: { name: 'test', version: '1' },
        pinpoint_commit: f.commit,
        skill_catalog: f.condition === 'with-skill' ? ['pinpoint-review'] : [],
        invocation_method: 'explicit',
        fixture: { ref: 'main', hash: f.hash, clean_start_proof: 'clean' },
        environment: { os: process.platform, runtimes: ['node'] },
        commands: [],
        final_response: 'final.md',
        repo_state: { before: 'clean', after: 'clean' },
        status: 'PASS',
        infrastructure_errors: [],
        omitted_artifacts: ['patch'],
        redactions: [],
      }), 'utf8');
      writeFileSync(join(dir, 'grade.json'), JSON.stringify({
        scenario: '19-review-cross-file-and-guard',
        run: 'run.json',
        evaluator: { id: 'test', type: 'human', blinded: true },
        items: [{ id: 'C1', critical: true, score: 1, evidence: 'ok' }],
        deterministic_checks: [],
      }), 'utf8');
    }
    const multiReport = run('eval-report.mjs', multiDir);
    assert.equal(multiReport.status, 0);
    const sections = multiReport.stdout.split('\n\n---\n\n');
    assert.equal(sections.length, 3);
    assert.ok(sections[0].includes('- Pinpoint commit: aaa1111'));
    assert.ok(sections[0].includes('default | default --disable-slash-commands'));
    assert.ok(sections[0].includes('| no-skill |') && sections[0].includes('| with-skill |'));
    assert.ok(sections[1].includes('- Pinpoint commit: bbb2222') && sections[1].includes('(abc)'));
    assert.ok(sections[2].includes('- Pinpoint commit: bbb2222') && sections[2].includes('(def)'));
  } finally {
    rmSync(multiDir, { recursive: true, force: true });
  }
} finally {
  rmSync(prTmp, { recursive: true, force: true });
}

console.log(`Eval tooling smoke test passed on ${process.platform}`);
