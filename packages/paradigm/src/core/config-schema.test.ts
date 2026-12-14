/**
 * config-schema (cleanup audit): the keys Paradigm reads are typed, unknown
 * sub-keys still pass through, and every discipline the code can produce,
 * `auto` included, is a valid config value.
 */
import { describe, it, expect } from 'vitest';
import { validateConfig } from './config-schema.js';
import { DISCIPLINE_MAPPINGS, GENERIC_SYMBOL_MAPPING, getDisciplineConfig, detectDiscipline } from './discipline.js';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const base = 'version: "1.0"\nproject: schema-test\n';

describe('discipline values', () => {
  it('every discipline the code knows (mappings, auto, custom) validates', () => {
    const all = [...Object.keys(DISCIPLINE_MAPPINGS), 'auto', 'custom'];
    for (const d of all) {
      const result = validateConfig(`${base}discipline: ${d}\n`);
      expect(result.errors, d).toEqual([]);
    }
  });

  it('rejects a discipline the code does not know', () => {
    const result = validateConfig(`${base}discipline: quantum\n`);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('discipline'))).toBe(true);
  });

  it('auto resolves to the generic symbol mapping', () => {
    expect(getDisciplineConfig('auto').symbolMapping).toBe(GENERIC_SYMBOL_MAPPING);
  });

  it('whatever detectDiscipline returns for an empty project is a valid config value', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-detect-'));
    try {
      const d = detectDiscipline(root);
      expect(validateConfig(`${base}discipline: ${d}\n`).errors).toEqual([]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('typed keys Paradigm reads', () => {
  const wrongTypes: Array<[string, string]> = [
    ['mcp.tools.enable', 'mcp:\n  tools:\n    enable: paradigm_lore\n'],
    ['mcp.tools.legacy_listing', 'mcp:\n  tools:\n    legacy_listing: sometimes\n'],
    ['orchestration.budget.max_tokens', 'orchestration:\n  budget:\n    max_tokens: lots\n'],
    ['orchestration.agent_limits', 'orchestration:\n  agent_limits:\n    builder:\n      maxTokens: lots\n'],
    ['ambient.nomination-ttl-days', 'ambient:\n  nomination-ttl-days: week\n'],
    ['rune.promotion.snooze_count', 'rune:\n  promotion:\n    snooze_count: twice\n'],
    ['graph.auto-generate', 'graph:\n  auto-generate: 3\n'],
    ['context.tiers.hot-threshold', 'context:\n  tiers:\n    hot-threshold: hot\n'],
    ['scan.visualTagMappings', 'scan:\n  visualTagMappings:\n    button: "#button"\n'],
  ];
  for (const [key, yamlText] of wrongTypes) {
    it(`rejects a wrong type at ${key}`, () => {
      const result = validateConfig(base + yamlText);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes(key.split('.')[0])), result.errors.join('; ')).toBe(true);
    });
  }

  it('keeps unknown sub-keys of the new sections (passthrough), with no errors', () => {
    const result = validateConfig(
      `${base}drift:\n  future-knob: 1\nambient:\n  extra: true\nmcp:\n  other: x\nrune:\n  note: y\norchestration:\n  mode: z\nscan:\n  legacy: 1\ngraph:\n  layout: dagre\n`,
    );
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('accepts rune.promotion.opted_in_level as null or a string', () => {
    expect(validateConfig(`${base}rune:\n  promotion:\n    opted_in_level: null\n`).errors).toEqual([]);
    expect(validateConfig(`${base}rune:\n  promotion:\n    opted_in_level: strict\n`).errors).toEqual([]);
  });

  it('reports a top-level scalar as not an object', () => {
    const result = validateConfig('just a string\n');
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(['Config must be a YAML object']);
  });
});
