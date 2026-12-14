/**
 * init writes only config keys Paradigm reads (cleanup audit, config finding 5).
 * applyDisciplineToConfig used to append `stack: <preset>`, which nothing reads
 * and doctor flags as an unrecognized key.
 */
import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { applyDisciplineToConfig } from '../src/commands/init.js';
import { validateConfig } from '../src/core/config-schema.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('init applyDisciplineToConfig', () => {
  it('resolves discipline and stack mappings without writing a stack: key', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'init-keys-'));
    dirs.push(root);
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { next: '14.0.0', react: '18.0.0' } }));
    fs.writeFileSync(path.join(root, 'next.config.js'), 'module.exports = {};\n');
    const paradigmDir = path.join(root, '.paradigm');
    fs.mkdirSync(paradigmDir);
    const tpl = fs.readFileSync(path.join(__dirname, '..', 'templates', 'paradigm', 'config.yaml'), 'utf8')
      .replace('{{PROJECT_NAME}}', 'demo');
    fs.writeFileSync(path.join(paradigmDir, 'config.yaml'), tpl);

    applyDisciplineToConfig(paradigmDir, root, 'nextjs');

    const out = fs.readFileSync(path.join(paradigmDir, 'config.yaml'), 'utf8');
    expect(out).not.toMatch(/^discipline:\s*auto\b/m);
    expect(out).not.toMatch(/^stack:/m);
    const result = validateConfig(out);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });
});
