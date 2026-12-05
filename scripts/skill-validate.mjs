#!/usr/bin/env node

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const skillNames = ['pinpoint', 'pinpoint-review', 'pinpoint-deliver', 'pinpoint-help'];
const allowedFrontmatterKeys = new Set([
  'name',
  'description',
  'license',
  'compatibility',
  'metadata',
  'allowed-tools',
]);

function skillSource(name) {
  return join(root, 'skills', name, 'SKILL.md');
}

function isQuotedYamlScalar(value) {
  return (
    (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
    (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
  );
}

function validateSkillFile(name) {
  const filePath = skillSource(name);
  const raw = readFileSync(filePath, 'utf8').replace(/\r\n?/g, '\n');
  const match = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    throw new Error(`Invalid or missing YAML frontmatter: skills/${name}/SKILL.md`);
  }

  const [, frontmatter, body] = match;
  let parsedName = null;
  let parsedDesc = null;

  for (const line of frontmatter.split('\n')) {
    if (!line.trim() || line.startsWith('  ') || line.startsWith('\t')) continue;
    const keyMatch = line.match(/^([a-z0-9-]+):\s*(.*)$/);
    if (!keyMatch) {
      throw new Error(`Malformed frontmatter line in skills/${name}/SKILL.md: ${line}`);
    }
    const [, key, rawValue] = keyMatch;
    if (!allowedFrontmatterKeys.has(key)) {
      throw new Error(`Non-standard top-level frontmatter key '${key}' in skills/${name}/SKILL.md`);
    }
    const trimmed = rawValue.trim();
    if (trimmed && !isQuotedYamlScalar(trimmed) && /:\s/.test(trimmed)) {
      throw new Error(
        `Unquoted ': ' in YAML scalar for '${key}' in skills/${name}/SKILL.md (quote the value or remove ': ')`,
      );
    }
    if (key === 'name') parsedName = trimmed.replace(/^["']|["']$/g, '');
    if (key === 'description') parsedDesc = trimmed.replace(/^["']|["']$/g, '');
  }

  if (parsedName !== name) {
    throw new Error(`Frontmatter name '${parsedName}' does not match directory '${name}'`);
  }
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(parsedName) || parsedName.length > 64) {
    throw new Error(`Invalid Skill name format: ${parsedName}`);
  }
  if (!parsedDesc || parsedDesc.length > 1024) {
    throw new Error(`Description missing or exceeds 1024 chars (${parsedDesc?.length ?? 0}) in skills/${name}/SKILL.md`);
  }
  if (!body.trim()) {
    throw new Error(`Empty SKILL.md body: skills/${name}/SKILL.md`);
  }

  // Verify every bundled references/, scripts/, or assets/ path mentioned in SKILL.md exists on disk.
  const skillDir = join(root, 'skills', name);
  const assetRefs = new Set();
  for (const refMatch of body.matchAll(/\b((?:references|scripts|assets)\/[A-Za-z0-9._/-]+)\b/g)) {
    assetRefs.add(refMatch[1]);
  }
  for (const relPath of assetRefs) {
    const resolved = resolve(skillDir, relPath);
    const relFromSkill = relative(skillDir, resolved);
    if (!relFromSkill || relFromSkill.startsWith('..') || isAbsolute(relFromSkill)) {
      throw new Error(`Bundled resource reference escapes skill directory '${relPath}' in skills/${name}/SKILL.md`);
    }
    if (!existsSync(resolved) || !statSync(resolved).isFile()) {
      throw new Error(`Broken bundled resource reference '${relPath}' in skills/${name}/SKILL.md`);
    }
  }
}

function extractSection(content, heading) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) return null;
  const body = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (lines[i].startsWith('## ')) break;
    body.push(lines[i]);
  }
  return body.join('\n');
}

function validateDocInventory() {
  const targets = [
    { file: 'README.md', headings: ['## Skills'], required: true },
    { file: 'README.zh-CN.md', headings: ['## Skills'], required: false },
    { file: 'INSTALL.md', headings: ['## Verify'], required: true },
    {
      file: 'skills/pinpoint-help/SKILL.md',
      headings: ['## Choose the Skill', '## Explain Invocation'],
      required: true,
    },
  ];

  for (const { file, headings, required } of targets) {
    const filePath = join(root, file);
    if (!existsSync(filePath)) {
      if (required) throw new Error(`Missing required documentation: ${file}`);
      continue;
    }
    const content = readFileSync(filePath, 'utf8');
    for (const heading of headings) {
      const section = extractSection(content, heading);
      if (section === null) {
        throw new Error(`Missing section '${heading}' in ${file}`);
      }
      for (const name of skillNames) {
        const pattern = new RegExp(`(?:^|[^a-z0-9-])${name}(?:[^a-z0-9-]|$)`);
        if (!pattern.test(section)) {
          throw new Error(`${name} missing from section '${heading}' in ${file}`);
        }
      }
    }
  }
}

if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(packageJson.version)) {
  throw new Error(`Invalid SemVer version: ${packageJson.version}`);
}

for (const name of skillNames) {
  if (!existsSync(skillSource(name))) throw new Error(`Missing Skill: skills/${name}/SKILL.md`);
  validateSkillFile(name);
}

validateDocInventory();

console.log(`Validated Pinpoint ${packageJson.version}: ${skillNames.length} skills`);
