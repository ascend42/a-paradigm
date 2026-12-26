/**
 * #purpose-schema-problems: what the schema of a .purpose file found, said so that a person can find it and put it right:
 * the section, the entry, the field and the item, what is there, and what to write instead.
 */
import type { ParseError } from './types.js';

/** The part of a zod issue read here (a union holds the issues of each of its forms). */
export interface SchemaIssue {
  code?: string;
  path: PropertyKey[];
  message: string;
  expected?: unknown;
  values?: unknown;
  errors?: SchemaIssue[][];
}

/** How much of a value a message shows. */
const SHOWN_MAX = 60;

/** The first characters of a text, in quotes, with its line breaks and control characters escaped. */
function shown(text: string): string {
  return JSON.stringify(text.length > SHOWN_MAX ? `${text.slice(0, SHOWN_MAX)}...` : text);
}

const isMapping = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);

/** What a value is, in a person's words. */
function kindOf(value: unknown): string {
  if (value === undefined) return 'missing';
  if (value === null) return 'empty';
  if (Array.isArray(value)) return 'a list';
  if (value instanceof Date) return 'a date';
  if (typeof value === 'string') return `the text ${shown(value)}`;
  if (typeof value === 'number' || typeof value === 'boolean') return `the ${typeof value === 'number' ? 'number' : 'value'} ${String(value)}`;
  const first = Object.keys(value)[0];
  return first === undefined ? 'an empty mapping' : `a mapping (it starts ${shown(`${first}:`)})`;
}

const EXPECTED: Record<string, string> = { string: 'a text', array: 'a list', record: 'a mapping', object: 'a mapping' };

/** What to write instead, for the mistakes that are usual in YAML. */
function advice(expected: unknown, value: unknown): string {
  if (expected === 'string' && isMapping(value)) {
    return Object.keys(value).length > 1 ? 'Write it as one text.' : 'Put quotes around a text that contains a colon.';
  }
  if (expected === 'string' && (typeof value === 'number' || typeof value === 'boolean' || value instanceof Date)) {
    return 'Put quotes around it, so that it is read as text.';
  }
  if (expected === 'array' && typeof value === 'string') return 'Write it as a list, also when it has one item.';
  if ((expected === 'record' || expected === 'object') && Array.isArray(value)) return 'Write each entry as a key with its own fields.';
  if (value === null) return 'Fill it in or remove it.';
  return '';
}

/** Where a field is: `components "checkout", field tags, item 3` (items are counted from one, as a person counts them). */
function whereOf(data: unknown, path: PropertyKey[]): string {
  const parts: string[] = [];
  let at: unknown = data;
  path.forEach((step, i) => {
    const inList = Array.isArray(at);
    at = isMapping(at) || inList ? (at as Record<PropertyKey, unknown>)[step] : undefined;
    if (i === 0) parts.push(String(step));
    else if (i === 1 && !inList) parts[0] += ` ${shown(String(step))}`;
    else if (inList) {
      const name = isMapping(at) ? at.id ?? at.name : undefined;
      parts.push(`item ${Number(step) + 1}${i === 1 && typeof name === 'string' ? ` (${shown(name)})` : ''}`);
    } else parts.push(`field ${String(step)}`);
  });
  return parts.join(', ') || 'the file';
}

function valueAt(data: unknown, path: PropertyKey[]): unknown {
  let at = data;
  for (const step of path) {
    if (typeof at !== 'object' || at === null) return undefined;
    at = (at as Record<PropertyKey, unknown>)[step];
  }
  return at;
}

/**
 * The issues of the form that was meant. A field with two forms (a list or a mapping, a text or a mapping) fails in both,
 * and only the form the value has says what is wrong with it. None fits: the forms that were expected. A mapping with none
 * of the fields it needs, where a text would do, was meant as a text (a flow step `Review: the cart`).
 */
function meant(data: unknown, issue: SchemaIssue, base: PropertyKey[]): SchemaIssue[] {
  const path = [...base, ...issue.path];
  if (issue.code !== 'invalid_union' || !issue.errors?.length) return [{ ...issue, path }];
  const forms = issue.errors.filter((form) => !form.some((e) => e.path.length === 0 && e.code === 'invalid_type'));
  if (forms.length === 0) {
    const expected = issue.errors.flatMap((form) => form.map((e) => e.expected)).filter((e): e is string => typeof e === 'string');
    return [{ ...issue, path, code: 'invalid_type', expected: expected.length === 1 ? expected[0] : expected, errors: undefined }];
  }
  const asText = issue.errors.flat().find((e) => e.path.length === 0 && e.code === 'invalid_type' && e.expected === 'string');
  const allMissing = forms[0].length > 1 && forms[0].every((e) => valueAt(data, [...path, ...e.path]) === undefined);
  const older = forms[0].every((e) => isOlderForm(data, [...path, ...e.path], undefined));
  if (asText && allMissing && !older) return [{ ...asText, path }];
  return forms[0].flatMap((e) => meant(data, e, path));
}

/**
 * True for a form older files have and every reader copes with, so it is a note and no error: a field left empty, an entry
 * with no description (validatePurposeFile warns of it), a flow with no steps, a flow step written with `symbol` or with a
 * description only (buildFlowIndex reads both), and a signal with a list of categories.
 */
function isOlderForm(data: unknown, path: PropertyKey[], value: unknown): boolean {
  const [section, , third] = path;
  const last = path[path.length - 1];
  const inList = Array.isArray(valueAt(data, path.slice(0, -1)));
  if (section === 'signals' && last === 'category' && path.length === 3) {
    return value === null || (Array.isArray(value) && value.every((v) => typeof v === 'string'));
  }
  if (value !== undefined && value !== null) return false;
  if (section === 'flows' && third === 'steps' && path.length > 3) {
    const step = valueAt(data, path.slice(0, 4));
    return isMapping(step) && ['symbol', 'action', 'description', 'component'].some((k) => typeof step[k] === 'string');
  }
  if (path.length === 1) return true;
  if (value === null) return path.length > 2 && !inList && last !== 'id' && last !== 'name' && section !== 'relationships' && section !== 'references';
  return (path.length === 3 && last === 'description') || (section === 'flows' && path.length === 3 && last === 'steps');
}

/** What one issue says to a person. */
function messageOf(data: unknown, issue: SchemaIssue): string {
  const value = valueAt(data, issue.path);
  const where = whereOf(data, issue.path);
  if (issue.code === 'invalid_type') {
    const kinds = (Array.isArray(issue.expected) ? issue.expected : [issue.expected]).map((e) => EXPECTED[String(e)] ?? String(e));
    const words = [...new Set(kinds)].join(' or ');
    const hint = Array.isArray(issue.expected)
      ? issue.expected.map((e) => advice(e, value)).find((a) => a !== '') ?? ''
      : advice(issue.expected, value);
    return `${where}: expected ${words}, but it is ${kindOf(value)}.${hint ? ` ${hint}` : ''}`;
  }
  if (issue.code === 'invalid_value' && Array.isArray(issue.values)) {
    return `${where}: it is ${kindOf(value)}, and it must be one of ${issue.values.map(String).join(', ')}.`;
  }
  return `${where}: ${issue.message}`;
}

/** The problems of a loaded .purpose file, from the issues the schema found in it. */
export function describeSchemaIssues(data: unknown, issues: readonly SchemaIssue[]): ParseError[] {
  return issues.flatMap((issue) => meant(data, issue, [])).map((issue) => ({
    message: messageOf(data, issue),
    path: issue.path.map(String).join('.') || '/',
    type: 'schema' as const,
    ...(isOlderForm(data, issue.path, valueAt(data, issue.path)) ? { olderForm: true as const } : {}),
  }));
}

/** An item of a list of texts (`traps`, `checks`) that is no text, said as a schema problem is. */
export function describeNotText(data: unknown, path: PropertyKey[]): ParseError {
  return describeSchemaIssues(data, [{ code: 'invalid_type', expected: 'string', path, message: '' }])[0];
}
