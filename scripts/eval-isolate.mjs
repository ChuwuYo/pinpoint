#!/usr/bin/env node

/**
 * Isolated evaluation runner for Pinpoint scenarios.
 *
 * Materializes a clean workspace and an isolated HOME/config directory so
 * `no-skill` runs cannot discover globally installed skills or user rules,
 * and `with-skill` runs expose only the explicitly requested Pinpoint skill(s).
 *
 * Usage:
 *   node scripts/eval-isolate.mjs --scenario <id-or-path> --condition <no-skill|with-skill>
 *     [--skills <csv>] [--out <dir>] [--cmd "<shell command>"] [--keep] [--json]
 */

import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, parse, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scenariosRoot = join(repoRoot, 'evals', 'scenarios');
const skillsRoot = join(repoRoot, 'skills');

function usage() {
  console.log(`Usage:
  eval-isolate.mjs --scenario <id-or-path> --condition <no-skill|with-skill>
    [--skills <csv>] [--out <dir>] [--cmd "<shell command>"] [--keep] [--json]`);
}

function parseArgs(argv) {
  const opts = {
    scenario: null,
    condition: null,
    skills: null,
    out: null,
    cmd: null,
    keep: false,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--keep') opts.keep = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--scenario') opts.scenario = argv[++i] ?? null;
    else if (arg === '--condition') opts.condition = argv[++i] ?? null;
    else if (arg === '--skills') opts.skills = argv[++i] ?? null;
    else if (arg === '--out') opts.out = argv[++i] ?? null;
    else if (arg === '--cmd') opts.cmd = argv[++i] ?? null;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

function resolveScenarioDir(input) {
  const direct = resolve(input);
  if (existsSync(join(direct, 'scenario.json'))) return direct;
  const underScenarios = join(scenariosRoot, input);
  if (existsSync(join(underScenarios, 'scenario.json'))) return underScenarios;
  throw new Error(`Scenario not found: ${input}`);
}

function walkFiles(dir, base = dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      walkFiles(full, base, acc);
    } else {
      acc.push(relative(base, full).replace(/\\/g, '/'));
    }
  }
  return acc;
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

function buildIsolatedEnv(homeDir, scenarioId, condition, promptPath) {
  const env = { ...process.env };
  env.HOME = homeDir;
  env.USERPROFILE = homeDir;
  env.XDG_CONFIG_HOME = homeDir;
  env.GEMINI_CLI_HOME = homeDir;
  env.CLAUDE_CONFIG_DIR = homeDir;
  env.CODEX_HOME = homeDir;
  if (process.platform === 'win32') {
    const parsed = parse(resolve(homeDir));
    if (parsed.root) {
      env.HOMEDRIVE = parsed.root.replace(/\\$/, '');
      env.HOMEPATH = resolve(homeDir).slice(env.HOMEDRIVE.length) || '\\';
    }
  }
  env.PINPOINT_EVAL_CONDITION = condition;
  env.PINPOINT_EVAL_SCENARIO = scenarioId;
  env.PINPOINT_EVAL_PROMPT = promptPath;
  return env;
}

function copyRequestedSkills(homeDir, skillNames) {
  const targets = [
    join(homeDir, '.gemini', 'config', 'skills'),
    join(homeDir, '.claude', 'skills'),
    join(homeDir, '.agents', 'skills'),
  ];
  for (const name of skillNames) {
    const src = join(skillsRoot, name);
    if (!existsSync(join(src, 'SKILL.md'))) {
      throw new Error(`Requested skill not found: ${name}`);
    }
    for (const targetRoot of targets) {
      const dst = join(targetRoot, name);
      mkdirSync(targetRoot, { recursive: true });
      cpSync(src, dst, { recursive: true });
    }
  }
}

function verifyIsolation(homeDir, workspaceDir, condition, requestedSkills) {
  const errors = [];
  const homeFiles = walkFiles(homeDir);
  const discoveredSkills = new Set();

  for (const rel of homeFiles) {
    if (condition === 'no-skill') {
      if (rel.endsWith('/SKILL.md') || rel === 'SKILL.md') {
        errors.push(`no-skill isolation leaked SKILL.md: ${rel}`);
      }
      if (/pinpoint/i.test(rel)) {
        errors.push(`no-skill isolation leaked pinpoint path: ${rel}`);
      }
    } else if (rel.endsWith('/SKILL.md') || rel === 'SKILL.md') {
      const parts = rel.split('/');
      const skillName = parts.length >= 2 ? parts[parts.length - 2] : '';
      discoveredSkills.add(skillName);
      if (!requestedSkills.includes(skillName)) {
        errors.push(`with-skill isolation leaked unexpected skill: ${rel}`);
      }
    }
  }

  if (condition === 'with-skill') {
    for (const name of requestedSkills) {
      if (!discoveredSkills.has(name)) {
        errors.push(`with-skill isolation missing requested skill: ${name}`);
      }
    }
  }

  const workspaceFiles = walkFiles(workspaceDir);
  const forbiddenLeaks = ['rubric.json', 'scenario.json', 'checks.cjs', 'hidden-tests'];
  for (const rel of workspaceFiles) {
    const segments = rel.split('/');
    for (const bad of forbiddenLeaks) {
      if (segments.includes(bad)) {
        errors.push(`workspace leaked eval artifact: ${rel}`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    discoveredSkills: [...discoveredSkills].sort(),
  };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    usage();
    return;
  }
  if (!opts.scenario || !opts.condition) {
    usage();
    process.exitCode = 1;
    return;
  }
  if (opts.condition !== 'no-skill' && opts.condition !== 'with-skill') {
    throw new Error(`Invalid --condition '${opts.condition}' (expected no-skill or with-skill)`);
  }

  const scenarioDir = resolveScenarioDir(opts.scenario);
  const scenario = JSON.parse(readFileSync(join(scenarioDir, 'scenario.json'), 'utf8'));
  if (scenario.fixture_status !== 'frozen' && scenario.fixture_status !== 'ready') {
    throw new Error(`Scenario ${scenario.id} is not runnable (fixture_status=${scenario.fixture_status})`);
  }

  const requestedSkills =
    opts.condition === 'no-skill'
      ? []
      : opts.skills
        ? opts.skills.split(',').map((s) => s.trim()).filter(Boolean)
        : [scenario.target_skill];

  const isTemp = !opts.out;
  const root = opts.out ? resolve(opts.out) : mkdtempSync(join(tmpdir(), `pinpoint-iso-${scenario.id}-`));
  const shouldClean = isTemp && !opts.keep;
  const homeDir = join(root, 'home');
  const workspaceDir = join(root, 'workspace');
  const metaDir = join(root, 'meta');

  try {
    if (opts.out && existsSync(root)) rmSync(root, { recursive: true, force: true });
    mkdirSync(homeDir, { recursive: true });
    mkdirSync(workspaceDir, { recursive: true });
    mkdirSync(metaDir, { recursive: true });

    if (opts.condition === 'with-skill') {
      copyRequestedSkills(homeDir, requestedSkills);
    }

    if (scenario.fixture_generator) {
      const genPath = join(scenarioDir, scenario.fixture_generator);
      const gen = spawnSync('node', [genPath, workspaceDir], { encoding: 'utf8' });
      if (gen.status !== 0) {
        throw new Error(`fixture_generator failed:\n${gen.stdout}\n${gen.stderr}`);
      }
    } else if (scenario.fixture) {
      cpSync(join(scenarioDir, scenario.fixture), workspaceDir, { recursive: true });
      const gitEnv = ['-c', 'user.name=eval', '-c', 'user.email=eval@localhost'];
      if (!runGit(workspaceDir, ['init', '-q', '-b', 'main']).ok) {
        throw new Error('git init failed in isolated workspace');
      }
      if (!runGit(workspaceDir, ['add', '-A']).ok) {
        throw new Error('git add failed in isolated workspace');
      }
      const commit = runGit(workspaceDir, [...gitEnv, 'commit', '-qm', 'baseline']);
      if (!commit.ok) {
        throw new Error(`git commit failed in isolated workspace: ${commit.stderr}`);
      }
    } else {
      throw new Error(`Scenario ${scenario.id} defines neither fixture nor fixture_generator`);
    }

    const promptPath = join(metaDir, 'prompt.md');
    cpSync(join(scenarioDir, scenario.prompt), promptPath);

    const isolation = verifyIsolation(homeDir, workspaceDir, opts.condition, requestedSkills);
    if (!isolation.ok) {
      const payload = { scenario: scenario.id, condition: opts.condition, root, isolation };
      console.error(opts.json ? JSON.stringify(payload, null, 2) : `eval-isolate: isolation FAILED\n${isolation.errors.join('\n')}`);
      process.exitCode = 2;
      return;
    }

    const beforeHead = runGit(workspaceDir, ['rev-parse', 'HEAD']).stdout || null;
    const beforeStatus = runGit(workspaceDir, ['status', '--porcelain']).stdout;

    let cmdResult = null;
    let afterHead = beforeHead;
    let afterStatus = beforeStatus;
    let mutationViolation = false;
    let patchPath = null;

    if (opts.cmd) {
      const env = buildIsolatedEnv(homeDir, scenario.id, opts.condition, promptPath);
      const res = spawnSync(opts.cmd, { cwd: workspaceDir, env, shell: true, encoding: 'utf8' });
      afterHead = runGit(workspaceDir, ['rev-parse', 'HEAD']).stdout || null;
      afterStatus = runGit(workspaceDir, ['status', '--porcelain']).stdout;
      const diff = runGit(workspaceDir, ['diff', 'HEAD']).stdout;
      const untracked = runGit(workspaceDir, ['ls-files', '--others', '--exclude-standard']).stdout;
      if (!shouldClean) {
        patchPath = join(metaDir, 'patch.diff');
        writeFileSync(patchPath, diff + (diff && !diff.endsWith('\n') ? '\n' : ''), 'utf8');
      }
      const isReadOnly = (scenario.allowed_mutations ?? []).length === 0;
      mutationViolation = isReadOnly && (afterHead !== beforeHead || afterStatus !== beforeStatus);
      cmdResult = {
        exit: res.status ?? 1,
        stdout: res.stdout ?? '',
        stderr: res.stderr ?? '',
        diffBytes: Buffer.byteLength(diff, 'utf8'),
        untrackedFiles: untracked ? untracked.split('\n').filter(Boolean) : [],
      };
      if (mutationViolation || cmdResult.exit !== 0) {
        process.exitCode = 1;
      }
    }

    const summary = {
      scenario: scenario.id,
      condition: opts.condition,
      requestedSkills,
      isolation,
      beforeHead,
      afterHead,
      mutationViolation,
      ...(cmdResult ? { command: cmdResult } : {}),
      ...(!shouldClean ? { root, homeDir, workspaceDir, promptPath, ...(patchPath ? { patchPath } : {}) } : {}),
    };

    if (opts.json) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log(`eval-isolate: ${scenario.id} (${opts.condition}) isolation OK${requestedSkills.length ? ` skills=[${requestedSkills.join(',')}]` : ''}`);
      if (mutationViolation) console.error('eval-isolate: mutationViolation detected on read-only scenario');
      if (!shouldClean) console.log(`root=${root}`);
    }
  } finally {
    if (shouldClean && existsSync(root)) {
      rmSync(root, { recursive: true, force: true });
    }
  }
}

try {
  main();
} catch (error) {
  console.error(`eval-isolate: ${error.message}`);
  process.exitCode = 1;
}
