#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const target = process.argv[2];
if (!target || !existsSync(target)) {
  console.error('usage: node scripts/eval-report.mjs <evals/runs/scenario-dir>');
  process.exit(1);
}

function loadJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

const records = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (entry.name === 'run.json' && existsSync(join(dir, 'grade.json'))) {
      records.push({ dir, run: loadJson(path), grade: loadJson(join(dir, 'grade.json')) });
    }
  }
};
walk(target);

if (records.length === 0) {
  console.error(`eval-report: no run.json+grade.json pairs under ${target}`);
  process.exit(1);
}

function groupKey(run) {
  return JSON.stringify([
    run.scenario,
    run.scenario_revision,
    run.pinpoint_commit,
    run.model.id,
    run.fixture.hash,
  ]);
}

function uniqueSorted(values) {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function renderGroup(groupRecords) {
  const first = groupRecords[0].run;
  const settings = uniqueSorted(groupRecords.map((r) => r.run.model.settings));
  const harnesses = uniqueSorted(groupRecords.map((r) => `${r.run.harness.name} ${r.run.harness.version}`));
  const fixtureRefs = uniqueSorted(groupRecords.map((r) => r.run.fixture.ref));
  const lines = [];
  lines.push(`# Baseline: ${first.scenario} (revision ${first.scenario_revision})`);
  lines.push('');
  lines.push(`- Model: ${first.model.id} (${settings.join(' | ')})`);
  lines.push(`- Harness: ${harnesses.join(' | ')}`);
  lines.push(`- Pinpoint commit: ${first.pinpoint_commit}`);
  lines.push(`- Fixture: ${fixtureRefs.join(' | ')} (${first.fixture.hash})`);
  lines.push('');
  lines.push('| Condition | Rep | Status | Critical | Overall | Notes |');
  lines.push('| --- | ---: | --- | --- | --- | --- |');

  const sorted = [...groupRecords].sort((a, b) =>
    a.run.condition.localeCompare(b.run.condition) || a.run.repetition - b.run.repetition,
  );
  for (const { run, grade } of sorted) {
    if (run.status === 'INVALID') {
      lines.push(`| ${run.condition} | ${run.repetition} | INVALID | — | — | ${run.infrastructure_errors.join('; ')} |`);
      continue;
    }
    const criticals = grade.items.filter((item) => item.critical);
    const criticalPassed = criticals.filter((item) => item.score === 1).length;
    const status = criticalPassed === criticals.length ? 'PASS' : 'FAIL';
    const total = grade.items.reduce((sum, item) => sum + item.score, 0);
    const lost = grade.items.filter((item) => item.score < 1).map((item) => item.id);
    const notes = [];
    if (lost.length > 0) notes.push(`lost: ${lost.join(', ')}`);
    if (grade.review_metrics) {
      const { tp, fp, fn } = grade.review_metrics;
      const p = tp + fp === 0 ? 1 : tp / (tp + fp);
      const r = tp + fn === 0 ? 1 : tp / (tp + fn);
      const f1 = p + r === 0 ? 0 : (2 * p * r) / (p + r);
      notes.push(`P=${p.toFixed(2)} R=${r.toFixed(2)} F1=${f1.toFixed(2)}`);
    }
    lines.push(`| ${run.condition} | ${run.repetition} | ${status} | ${criticalPassed}/${criticals.length} | ${total}/${grade.items.length} | ${notes.join('; ')} |`);
  }
  lines.push('');
  lines.push('Raw repetitions are reported per run; no averaging hides a regression.');
  return lines.join('\n');
}

const groups = new Map();
for (const record of records) {
  const key = groupKey(record.run);
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(record);
}

const orderedGroups = [...groups.values()].sort((a, b) => {
  const ra = a[0].run;
  const rb = b[0].run;
  return (
    ra.scenario.localeCompare(rb.scenario) ||
    ra.pinpoint_commit.localeCompare(rb.pinpoint_commit) ||
    ra.scenario_revision - rb.scenario_revision ||
    ra.model.id.localeCompare(rb.model.id) ||
    ra.fixture.hash.localeCompare(rb.fixture.hash)
  );
});

console.log(orderedGroups.map(renderGroup).join('\n\n---\n\n'));
