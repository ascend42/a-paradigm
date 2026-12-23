// @covers #internal-commands:entry behind cli:lint
// @covers #lint-command:round-trip seen output
/**
 * `paradigm lint` (#lint): drives lintCommand against temp project fixtures.
 * Covers error detection on malformed .purpose files, the --fix repair path,
 * --json output, --strict, --auto-populate and the known strict-YAML gap
 * (T-2026-12-14-001).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { lintCommand } from '../src/commands/lint.js';

let root: string;
let out: string[];
let exitCode: number | undefined;

class ExitCalled extends Error {
  constructor(public code: number | undefined) {
    super(`process.exit(${code})`);
  }
}

function write(rel: string, content: string): string {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
  return abs;
}

/** Run lint, capturing console output and the exit code (process.exit throws ExitCalled). */
async function runLint(target: string | undefined, options: Record<string, unknown>): Promise<void> {
  try {
    await lintCommand(target, options);
  } catch (e) {
    if (!(e instanceof ExitCalled)) throw e;
  }
}

function text(): string {
  // Strip ANSI colour codes so assertions read plain text.
  return out.join('\n').replace(/\x1b\[[0-9;]*m/g, '');
}

function jsonOut(): any {
  const joined = out.join('\n');
  return JSON.parse(joined.slice(joined.indexOf('{')));
}

const VALID = `description: Checkout feature.
components:
  checkout-form:
    description: The checkout form.
`;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'paradigm-lint-'));
  out = [];
  exitCode = undefined;
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    out.push(args.map(String).join(' '));
  });
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    exitCode = code;
    throw new ExitCalled(code);
  }) as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('paradigm lint: error detection', () => {
  it('passes a valid .purpose file and does not exit', async () => {
    write('src/.purpose', VALID);
    await runLint(root, {});
    expect(exitCode).toBeUndefined();
    expect(text()).toContain('All 1 file valid');
  });

  it('reports a YAML syntax error with its line and an indentation hint, and exits 1', async () => {
    write('src/.purpose', 'description: ok\ncomponents:\n  a:\n    description: x\n   bad: [unclosed\n');
    await runLint(root, {});
    expect(exitCode).toBe(1);
    const t = text();
    expect(t).toContain('src/.purpose');
    expect(t).toMatch(/YAML syntax error/);
    expect(t).toMatch(/\(line \d+\)/);
    expect(t).toContain('1 file with errors');
    expect(t).toContain('paradigm lint --fix');
  });

  it('reports a schema error (components as an array) with the object-format suggestion', async () => {
    write('src/.purpose', 'description: x\ncomponents:\n  - one\n  - two\n');
    await runLint(root, { json: true });
    expect(exitCode).toBe(1);
    const res = jsonOut();
    const errs = res.files[0].errors;
    expect(errs.length).toBeGreaterThan(0);
    expect(errs.some((e: any) => String(e.path).startsWith('components'))).toBe(true);
  });

  it('counts valid and broken files separately in the summary', async () => {
    write('a/.purpose', VALID);
    write('b/.purpose', 'description: [oops\n');
    await runLint(root, {});
    expect(exitCode).toBe(1);
    const t = text();
    expect(t).toContain('1 file valid');
    expect(t).toContain('1 file with errors (1 total)');
  });

  it('says so when there are no .purpose files (text and --json)', async () => {
    await runLint(root, {});
    expect(text()).toContain('No .purpose files found.');
    out = [];
    await runLint(root, { json: true });
    expect(jsonOut()).toEqual({ files: [], summary: { totalFiles: 0 } });
    expect(exitCode).toBeUndefined();
  });

  it('--quiet prints nothing for a valid project', async () => {
    write('src/.purpose', VALID);
    await runLint(root, { quiet: true });
    expect(out).toEqual([]);
    expect(exitCode).toBeUndefined();
  });
});

describe('paradigm lint: --json', () => {
  it('prints one JSON document with per-file results and a summary, exit 0 when valid', async () => {
    write('src/.purpose', VALID);
    await runLint(root, { json: true });
    expect(exitCode).toBe(0);
    const res = jsonOut();
    expect(res.files).toEqual([
      { path: path.join('src', '.purpose'), valid: true, errors: [], warnings: res.files[0].warnings, fixed: false },
    ]);
    expect(res.summary).toMatchObject({
      totalFiles: 1,
      validFiles: 1,
      filesWithErrors: 0,
      totalErrors: 0,
      fixedFiles: 0,
    });
    // No banner or decoration around the JSON.
    expect(out.join('\n').trim().startsWith('{')).toBe(true);
  });

  it('reports a YAML error with type, line and suggestion fields', async () => {
    write('src/.purpose', 'description: x\n  bad indent: y\n');
    await runLint(root, { json: true });
    expect(exitCode).toBe(1);
    const err = jsonOut().files[0].errors[0];
    expect(err.type).toBe('error');
    expect(err.message).toMatch(/^YAML syntax error/);
    expect(typeof err.line).toBe('number');
  });

  it('--strict marks a file with only warnings invalid', async () => {
    // A non-kebab-case id is a warning, not an error.
    write('src/.purpose', 'description: x\ncomponents:\n  Bad_Id:\n    description: y\n');
    await runLint(root, { json: true });
    const loose = jsonOut().files[0];
    expect(loose.errors).toEqual([]);
    expect(loose.warnings.length).toBeGreaterThan(0);
    expect(loose.valid).toBe(true);

    out = [];
    await runLint(root, { json: true, strict: true });
    expect(jsonOut().files[0].valid).toBe(false);
  });

  it('--strict exits 1 on warnings in text mode; plain mode does not', async () => {
    write('src/.purpose', 'description: x\ncomponents:\n  Bad_Id:\n    description: y\n');
    await runLint(root, {});
    expect(exitCode).toBeUndefined();
    expect(text()).toMatch(/1 file with warnings/);
    expect(text()).toContain('Use kebab-case');
    await runLint(root, { strict: true });
    expect(exitCode).toBe(1);
  });
});

describe('paradigm lint: --fix', () => {
  it('converts a markdown-format .purpose into a YAML template that then parses', async () => {
    const file = write('svc/.purpose', '# Payment Service\n\nHandles card payments.\n');
    await runLint(root, { fix: true, json: true });
    const res = jsonOut();
    expect(res.files[0].fixed).toBe(true);
    expect(res.summary.fixedFiles).toBe(1);
    const fixed = fs.readFileSync(file, 'utf8');
    const parsed = yaml.load(fixed) as Record<string, unknown>;
    expect(parsed.description).toBe('Handles card payments.');
    expect(fs.existsSync(file + '.tmp')).toBe(false);
  });

  it('quotes unquoted symbol references in flow arrays so the file parses', async () => {
    const file = write(
      'src/.purpose',
      'description: x\ncomponents:\n  checkout:\n    description: y\n    signals: [!order-placed, !order-failed]\n',
    );
    await runLint(root, { json: true });
    expect(jsonOut().files[0].errors.length).toBeGreaterThan(0);

    out = [];
    await runLint(root, { fix: true, json: true });
    const res = jsonOut();
    expect(res.files[0].fixed).toBe(true);
    expect(res.files[0].errors).toEqual([]);
    const parsed = yaml.load(fs.readFileSync(file, 'utf8')) as any;
    expect(parsed.components.checkout.signals).toEqual(['!order-placed', '!order-failed']);
  });

  it('shows a [fixed] badge and the auto-fixed count in text mode', async () => {
    write('svc/.purpose', '# Notes\n\nSome notes.\n');
    await runLint(root, { fix: true });
    // A fully repaired file is still listed, so a rewrite is never silent.
    expect(text()).toMatch(/svc[\\/]\.purpose \[fixed\]/);
  });

  it('leaves a file it cannot repair untouched and still reports the error', async () => {
    const broken = 'description: x\ncomponents:\n  a:\n    description: "unterminated\n';
    const file = write('src/.purpose', broken);
    await runLint(root, { fix: true, json: true });
    const res = jsonOut();
    expect(res.files[0].errors.length).toBeGreaterThan(0);
    expect(exitCode).toBe(1);
    expect(fs.readFileSync(file, 'utf8')).toBe(broken);
  });

  it('does not touch a valid file', async () => {
    const file = write('src/.purpose', VALID);
    await runLint(root, { fix: true, json: true });
    expect(jsonOut().files[0].fixed).toBe(false);
    expect(fs.readFileSync(file, 'utf8')).toBe(VALID);
  });
});

describe('paradigm lint --auto-populate', () => {
  it('lists undocumented source dirs as suggestions and writes nothing without --fix', async () => {
    write('src/.purpose', VALID);
    write('lib/payments/stripeClient.ts', '');
    write('lib/payments/index.ts', '');
    write('node_modules/x/y.ts', '');
    await runLint(root, { autoPopulate: true, json: true });
    const res = jsonOut();
    expect(res.populated).toBe(0);
    const dirs = res.suggestions.map((s: any) => s.dir);
    expect(dirs).toContain(path.join('lib', 'payments'));
    expect(dirs.some((d: string) => d.includes('node_modules'))).toBe(false);
    const pay = res.suggestions.find((s: any) => s.dir === path.join('lib', 'payments'));
    expect(pay.components).toEqual(['stripe-client']);
    expect(fs.existsSync(path.join(root, 'lib/payments/.purpose'))).toBe(false);
  });

  it('--fix writes a draft .purpose that lint then accepts', async () => {
    write('lib/payments/stripeClient.ts', '');
    await runLint(root, { autoPopulate: true, fix: true });
    expect(text()).toContain('Created');
    const draft = path.join(root, 'lib/payments/.purpose');
    const parsed = yaml.load(fs.readFileSync(draft, 'utf8')) as any;
    expect(parsed.components['stripe-client'].description).toContain('#stripe-client');

    out = [];
    await runLint(root, { autoPopulate: true, json: true });
    expect(jsonOut()).toEqual({ suggestions: [], populated: 0 });
  });

  it('reports full coverage in text mode when nothing is missing', async () => {
    write('src/.purpose', VALID);
    write('src/a.ts', '');
    await runLint(root, { autoPopulate: true });
    expect(text()).toContain('All source directories have .purpose coverage.');
  });
});

describe('paradigm lint: one parse rule (T-2026-12-14-001)', () => {
  // A block-list item `- !order-placed` is a YAML tag to a strict parser. The
  // shared purpose-core parse now rejects that undocumented form with a
  // quoting hint, so lint agrees with js-yaml instead of accepting the file.
  const LENIENT = 'description: x\ncomponents:\n  checkout:\n    description: y\n    signals:\n      - !order-placed\n';

  it('T-2026-12-14-001: lint reports a .purpose file that strict YAML rejects', async () => {
    write('src/.purpose', LENIENT);
    expect(() => yaml.load(LENIENT)).toThrow();
    await runLint(root, { json: true });
    const res = jsonOut();
    expect(res.files[0].valid).toBe(false);
    expect(res.files[0].errors[0].message).toContain('Unquoted symbol list item "- !order-placed"');
    expect(res.files[0].errors[0].line).toBe(6);
    expect(exitCode).toBe(1);
  });

  it('--fix quotes the bare item in place and the file then parses strictly', async () => {
    const file = write('src/.purpose', LENIENT);
    await runLint(root, { fix: true });
    const fixed = fs.readFileSync(file, 'utf8');
    expect(fixed).toBe(LENIENT.replace('- !order-placed', '- "!order-placed"'));
    expect(() => yaml.load(fixed)).not.toThrow();
  });

  it('still accepts the documented column-0 symbol-key sugar', async () => {
    write('src/.purpose', 'description: x\n#checkout:\n  description: y\n  signals: ["!order-placed"]\n');
    await runLint(root, { json: true });
    expect(jsonOut().files[0].errors).toEqual([]);
  });
});
