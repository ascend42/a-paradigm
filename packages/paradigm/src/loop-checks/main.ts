/**
 * #loop-checks-bundle — the entry of dist/loop-checks/loop-checks.mjs, the single file Gnomon runs as its built-in
 * checker. It takes `loop builtin <name> [--json] [--args <json>]` and nothing else, and calls the same
 * loopBuiltinCommand the `paradigm loop builtin` CLI command runs, so there is one implementation.
 *
 * The checker starts no other program: child_process answers every attempt as "not found" before any check runs, and
 * git.clean is refused here (Gnomon runs git itself). The environment variables that steer where a check reads or writes
 * are cleared before this module loads (the bundle banner, scripts/loop-checks-bundle.mjs). A crash exits 2 (crashed).
 */
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { loopBuiltinCommand, LOOP_BUILTIN_NAMES } from '../commands/loop/index.js';

/**
 * Every way of starting a program is answered as "no such program" (ENOENT), the answer a machine without that program
 * gives. Callers already handle it: premise-core, for one, falls back to a plain scan when `git` is not found. Nothing
 * is started.
 */
function refuseChildProcesses(): void {
  // require() gives the mutable CommonJS module object; an ESM namespace import cannot be changed.
  const cp = createRequire(import.meta.url)('node:child_process') as Record<string, unknown>;
  const notFound = (call: string): NodeJS.ErrnoException =>
    Object.assign(new Error(`spawn ${call} ENOENT`), { code: 'ENOENT', errno: -2, syscall: `spawn ${call}` });
  // emit: an error event goes to a listener the caller attached; a caller that gave a callback gets the error there, not as an event
  const inert = (err: NodeJS.ErrnoException, emit = true): ChildProcess => {
    const child = new EventEmitter() as ChildProcess;
    Object.assign(child, { pid: undefined, stdin: null, stdout: null, stderr: null, kill: () => false });
    if (emit) process.nextTick(() => child.emit('error', err));
    return child;
  };
  cp.spawn = (cmd: string) => inert(notFound(`spawn ${cmd}`));
  cp.fork = () => inert(notFound('fork'));
  cp.spawnSync = (cmd: string) => ({ pid: 0, output: [], stdout: null, stderr: null, status: null, signal: null, error: notFound(`spawnSync ${cmd}`) });
  cp.execFileSync = (file: string) => {
    throw notFound(`execFileSync ${file}`);
  };
  cp.execSync = () => {
    throw notFound('execSync');
  };
  const asyncRun = (call: string) => (...args: unknown[]) => {
    const cb = args.find((a) => typeof a === 'function') as ((e: unknown, o: string, s: string) => void) | undefined;
    const err = notFound(call);
    if (cb) {
      process.nextTick(cb, err, '', '');
      return inert(err, false);
    }
    return inert(err);
  };
  cp.exec = asyncRun('exec');
  cp.execFile = asyncRun('execFile');
  syncBuiltinESMExports();
}

/**
 * A crash after the checker starts (an uncaught exception or an unhandled rejection) is a check that could not judge:
 * one JSON object (with --json) or a plain line, then exit 2. Never exit 1, which reads as a failed check.
 */
let crashing = false;
function crashed(err: unknown): void {
  if (crashing) return;
  crashing = true;
  const message = err instanceof Error ? err.message : String(err);
  const json = process.argv.includes('--json');
  const builtin = process.argv[4] ?? null;
  const text = json ? `${JSON.stringify({ builtin, ok: false, passed: 0, failed: 0, error: message }, null, 2)}\n` : `${message}\n`;
  (json ? process.stdout : process.stderr).write(text, () => process.exit(2));
}

const NO_GIT = 'git.clean is not part of the built-in checker: Gnomon runs git itself';
const USAGE = 'usage: loop-checks.mjs loop builtin <name> [--json] [--args <json>]';

/** Print a refusal the way the CLI does: one JSON object with --json, a plain line otherwise. Exit 2. */
function refuse(name: string, message: string, json: boolean): void {
  if (json) process.stdout.write(`${JSON.stringify({ builtin: name, ok: false, passed: 0, failed: 0, error: message }, null, 2)}\n`);
  else process.stderr.write(`${message}\n`);
  process.exitCode = 2;
}

async function main(argv: readonly string[]): Promise<void> {
  const [cmd, sub, name, ...rest] = argv;
  if (cmd !== 'loop' || sub !== 'builtin' || !name) {
    process.stderr.write(`${USAGE}\n`);
    process.exitCode = 2;
    return;
  }
  let json = false;
  let args: string | undefined;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--json') json = true;
    else if (rest[i] === '--args' && i + 1 < rest.length) args = rest[++i];
    else {
      refuse(name, USAGE, json);
      return;
    }
  }
  if (name === 'git.clean') return refuse(name, NO_GIT, json);
  if (!(LOOP_BUILTIN_NAMES as readonly string[]).includes(name)) {
    return refuse(name, `unknown builtin (one of: ${LOOP_BUILTIN_NAMES.filter((n) => n !== 'git.clean').join(', ')})`, json);
  }
  await loopBuiltinCommand(name, { json, ...(args !== undefined ? { args } : {}), root: process.cwd() });
}

refuseChildProcesses();
process.on('uncaughtException', crashed);
process.on('unhandledRejection', crashed);
await main(process.argv.slice(2));
