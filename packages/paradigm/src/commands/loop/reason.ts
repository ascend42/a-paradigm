/**
 * The `reason` of a check that judged and failed (exit 1): the first problems as plain text a person can read, one per line,
 * and how many more there are. A check that could not judge says why in `error` instead (exit 2).
 */
import * as path from 'path';

/** The longest reason, in characters. */
export const REASON_MAX = 600;
/** How many problems a reason names. */
export const REASON_NAMED = 3;

// terminal sequences: OSC (closed by BEL or ST), CSI, and the two-character ones
// eslint-disable-next-line no-control-regex
const TERMINAL = /(?:\u001b\]|\u009d)[^\u0007\u001b\u009c]*(?:\u0007|\u001b\\|\u009c)?|(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]?|\u001b[ -~]?/g;
// control and format characters (direction marks, zero width), line and paragraph separators, lone surrogates
const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/gu;

/** One problem as one plain line, with the paths of the project relative to it. */
function plainLine(text: string, root: string): string {
  return text.split(root + path.sep).join('').replace(TERMINAL, '').replace(UNPRINTABLE, ' ').replace(/\s+/g, ' ').trim();
}

/** `text` in at most `max` characters, never half a character. */
function shortened(text: string, max: number): string {
  if (text.length <= max) return text;
  let cut = '';
  for (const c of text) {
    if (cut.length + c.length > max - 3) break;
    cut += c;
  }
  return `${cut.trimEnd()}...`;
}

/** The reason for these problems, in the order given. `root` is the real folder of the project. */
export function failureReason(problems: readonly string[], root: string): string {
  const named = problems.slice(0, REASON_NAMED).map((p) => plainLine(p, root));
  const more = problems.length - named.length;
  const tail = more > 0 ? [`and ${more} more ${more === 1 ? 'problem' : 'problems'}`] : [];
  // the room is shared: a line shorter than its share leaves the rest to the lines after it
  let room = REASON_MAX - tail.join('').length - (named.length + tail.length - 1);
  const lines = named.map((line, i) => {
    const kept = shortened(line, Math.floor(room / (named.length - i)));
    room -= kept.length;
    return kept;
  });
  return [...lines, ...tail].join('\n');
}

/** What is wrong with each flow a flow check failed. */
export function flowProblems(result: Record<string, unknown>): string[] {
  const flows = Array.isArray(result.results) ? (result.results as Array<{ flowId?: string; status?: string; gatesMissing?: string[] }>) : [];
  return flows.filter((f) => f.status === 'invalid').map((f) => {
    const gates = f.gatesMissing ?? [];
    const id = String(f.flowId);
    return `${id.startsWith('$') ? id : `$${id}`}: ${gates.join(', ')} ${gates.length === 1 ? 'is a gate' : 'are gates'} portal.yaml does not have`;
  });
}

/** The errors of each file a validation failed, each with its file. */
export function validationProblems(result: Record<string, unknown>): string[] {
  const files = Array.isArray(result.results) ? (result.results as Array<{ file?: string; valid?: boolean; issues?: Array<{ type?: string; message?: string }> }>) : [];
  return files.filter((f) => f.valid === false).flatMap((f) => {
    const errors = (f.issues ?? []).filter((i) => i.type === 'error').map((i) => String(i.message));
    // some messages start with the file already
    return (errors.length ? errors : ['is not valid']).map((m) => (m.startsWith(`${f.file}: `) ? m : `${f.file}: ${m}`));
  });
}

/** What is wrong with each anchor a drift check failed. */
export function driftProblems(results: ReadonlyArray<{ aspectId: string; path: string; startLine: number; endLine: number; status: string; exists: boolean }>): string[] {
  const what = (r: { status: string; exists: boolean }): string | null => {
    switch (r.status) {
      case 'modified': return 'its text changed since it was recorded';
      case 'ambiguous': return 'its recorded text is in several places';
      case 'relocated': return 'its text moved to another place';
      case 'missing': return r.exists ? 'what it names is not in the file' : 'the file is missing';
      default: return null;
    }
  };
  return results.flatMap((r) => {
    const why = what(r);
    // 0-0 is the whole file
    return why === null ? [] : [`${r.aspectId} ${r.path}${r.endLine > 0 ? `:${r.startLine}-${r.endLine}` : ''}: ${why}`];
  });
}

/** What git says of each changed file (the lines of git status --porcelain). */
export function changedFileProblems(lines: readonly string[]): string[] {
  return lines.map((l) => `${l.slice(3)}: ${l.startsWith('??') ? 'git does not track it' : 'it has a change that is not committed'}`);
}
