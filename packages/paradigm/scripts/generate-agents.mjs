#!/usr/bin/env node
/**
 * generate-agents.mjs — the plugin agent definitions, generated
 *
 * Reads the default roster's templates from templates/agents/<id>.agent and
 * the one shared body source (packages/paradigm-mcp/src/utils/agent-definition.ts,
 * which takes the receipt form from receipt-form.ts), and writes:
 *
 *   plugins/paradigm/agents/<id>.md
 *       the Claude Code plugin agent: frontmatter (both install names of each
 *       Paradigm tool) and the body
 *   packages/paradigm-mcp/src/utils/generated-agent-definitions.ts
 *       the same six definitions as data, so `paradigm_orchestrate_inline`
 *       and the CLI render the same body without reading a template at run time
 *
 * Usage:
 *   node scripts/generate-agents.mjs          # generate
 *   node scripts/generate-agents.mjs --check  # write nothing, exit 1 if anything is stale
 *
 * Options (the tests use them; a build never does):
 *   --agents-dir <dir>        where the .md files go
 *   --definitions-file <file> where the TypeScript module goes
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';
import { fileURLToPath } from 'url';
import { build } from 'esbuild';
import yaml from 'js-yaml';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = join(__dirname, '..');
const REPO_ROOT = join(PKG_ROOT, '..', '..');
const TEMPLATES_DIR = join(PKG_ROOT, 'templates', 'agents');
const BODY_SOURCE = join(REPO_ROOT, 'packages', 'paradigm-mcp', 'src', 'utils', 'agent-definition.ts');

/** The one roster list (#default-roster). A script cannot import TypeScript, so the array literal is parsed, as scripts/migrate-tool-names.mjs parses its map. */
const ROSTER_SOURCE = join(REPO_ROOT, 'packages', 'paradigm-mcp', 'src', 'utils', 'roster.ts');

function readRoster() {
  const text = readFileSync(ROSTER_SOURCE, 'utf8');
  const m = text.match(/export const DEFAULT_ROSTER = \[([^\]]*)\] as const;/);
  if (!m) throw new Error(`DEFAULT_ROSTER not found in ${ROSTER_SOURCE}`);
  const ids = [...m[1].matchAll(/'([a-z][a-z0-9-]*)'/g)].map((x) => x[1]);
  if (ids.length === 0 || ids.length !== m[1].split(',').filter((x) => x.trim()).length) {
    throw new Error(`DEFAULT_ROSTER in ${ROSTER_SOURCE} must be one line of single-quoted ids`);
  }
  return ids.sort();
}

/** The default roster (spec E2), sorted so the generated files do not depend on the order it is written in. */
export const ROSTER = readRoster();

/** The fields of a template that become the definition. A value the reader changes or drops is an error here, never a silent cut. */
const LIST_FIELDS = ['judges', 'observe', 'rules', 'tools', 'paradigm_tools'];

function arg(name, fallback) {
  const at = process.argv.indexOf(name);
  return at > 0 && process.argv[at + 1] ? resolve(process.argv[at + 1]) : fallback;
}

const isCheck = process.argv.includes('--check');
const AGENTS_DIR = arg('--agents-dir', join(REPO_ROOT, 'plugins', 'paradigm', 'agents'));
const DEFINITIONS_FILE = arg('--definitions-file', join(REPO_ROOT, 'packages', 'paradigm-mcp', 'src', 'utils', 'generated-agent-definitions.ts'));

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** The body source, compiled in memory: it imports nothing but receipt-form.ts, so nothing has to be built first. */
async function loadBodySource() {
  const result = await build({
    entryPoints: [BODY_SOURCE],
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    logLevel: 'silent',
  });
  const code = result.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

const lf = (text) => text.replace(/\r\n/g, '\n');

const source = await loadBodySource();
const definitions = {};
const files = new Map();

for (const id of ROSTER) {
  const templatePath = join(TEMPLATES_DIR, `${id}.agent`);
  if (!existsSync(templatePath)) fail(`Missing template: ${templatePath}`);
  let raw;
  try {
    raw = yaml.load(lf(readFileSync(templatePath, 'utf8')));
  } catch (err) {
    fail(`${templatePath} is not YAML: ${err.message}`);
  }
  const def = source.readRoleDefinition(raw);
  if (!def) fail(`${templatePath} is not a 9.0 definition: it needs an id and a one-sentence purpose`);
  if (def.id !== id) fail(`${templatePath} has id "${def.id}"`);
  // The reader is tolerant, for files a project wrote. A shipped template is held to more: nothing may be dropped or cut.
  for (const field of LIST_FIELDS) {
    const given = Array.isArray(raw[field]) ? raw[field] : [];
    if (JSON.stringify(given) !== JSON.stringify(def[field])) {
      fail(`${templatePath}: \`${field}\` does not survive reading (a value is unknown, repeated, too long, or over the limit).\n  written: ${JSON.stringify(given)}\n  read:    ${JSON.stringify(def[field])}`);
    }
  }
  for (const field of ['purpose', 'writes', 'change_arrives', 'receipt_checked_by', 'max_turns', 'model']) {
    if (raw[field] !== undefined && raw[field] !== def[field]) fail(`${templatePath}: \`${field}\` does not survive reading (${JSON.stringify(raw[field])} was read as ${JSON.stringify(def[field])})`);
  }
  if (raw.tier !== undefined && JSON.stringify(raw.tier) !== JSON.stringify(def.tier)) fail(`${templatePath}: \`tier\` does not survive reading`);
  if (!def.tools.includes('Read')) fail(`${templatePath}: \`tools\` must hold Read, so the list resolves under either install`);
  if (def.paradigm_tools.length === 0) fail(`${templatePath}: \`paradigm_tools\` is empty`);
  definitions[id] = def;
  files.set(join(AGENTS_DIR, `${id}.md`), source.renderRoleFile(def));
}

const tsContent = `// AUTO-GENERATED — DO NOT EDIT
// Source: packages/paradigm/templates/agents/{${ROSTER.join(',')}}.agent
// Generator: packages/paradigm/scripts/generate-agents.mjs
//
// To update, edit the .agent templates and run: node scripts/generate-agents.mjs

import type { RoleDefinition } from './agent-definition.js';

/** The default roster's definitions as shipped: what plugins/paradigm/agents/<id>.md is rendered from. */
export const SHIPPED_ROLE_DEFINITIONS: Readonly<Record<string, RoleDefinition>> = ${JSON.stringify(definitions, null, 2)};
`;
files.set(DEFINITIONS_FILE, tsContent);

const shown = (file) => relative(REPO_ROOT, file) || file;

if (isCheck) {
  let stale = false;
  for (const [file, content] of files) {
    if (!existsSync(file)) {
      console.error(`STALE: ${shown(file)} does not exist`);
      stale = true;
    } else if (lf(readFileSync(file, 'utf8')) !== content) {
      console.error(`STALE: ${shown(file)} differs from what the templates generate (it was edited by hand, or a template or the body source changed)`);
      stale = true;
    }
  }
  // A definition with no template is not a generated one: the plugin ships the roster and nothing else.
  if (existsSync(AGENTS_DIR)) {
    for (const name of readdirSync(AGENTS_DIR)) {
      if (name.endsWith('.md') && !ROSTER.includes(name.slice(0, -3))) {
        console.error(`STALE: ${shown(join(AGENTS_DIR, name))} has no template in the default roster`);
        stale = true;
      }
    }
  }
  if (stale) {
    console.error('\nRun: node scripts/generate-agents.mjs');
    process.exit(1);
  }
  console.log('All generated agent definitions are up to date.');
  process.exit(0);
}

for (const [file, content] of files) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
  console.log(`Generated: ${shown(file)} (${content.length} characters)`);
}
