// @covers #purpose-parser:schema-problem-named
/**
 * What the schema finds in a .purpose file is said with the entry, the field and the item, what is there and what to write;
 * a form older files have is a note, not a failure.
 */
import { describe, it, expect } from 'vitest';
import { parsePurposeContent, validatePurposeFile, validatePurposeSchema, validateWithSchema, SCHEMA_PROBLEMS_FAIL, SCHEMA_WARNING_NOTE } from './index.js';

const check = (text: string) => {
  const { data, isYamlValid } = parsePurposeContent(text);
  expect(isYamlValid).toBe(true);
  return validatePurposeSchema(data!);
};
const component = (fields: string) => `components:\n  checkout:\n    description: Takes the payment\n${fields}`;

describe('a problem of the schema is named', () => {
  const cases: Array<[string, string, string, string]> = [
    ['a text with a colon in a list', component('    rules-of: x\n    tests:\n      - fine\n      - Do not pass X: it does Y\n'),
      'components.checkout.tests.1', 'components "checkout", field tests, item 2: expected a text, but it is a mapping (it starts "Do not pass X:"). Put quotes around a text that contains a colon.'],
    ['a trap with a colon', component('    traps:\n      - Do not pass X: it does Y\n'),
      'components.checkout.traps.0', 'components "checkout", field traps, item 1: expected a text, but it is a mapping (it starts "Do not pass X:"). Put quotes around a text that contains a colon.'],
    ['a number in a list of texts', component('    tags: [a, 8.3]\n'),
      'components.checkout.tags.1', 'components "checkout", field tags, item 2: expected a text, but it is the number 8.3. Put quotes around it, so that it is read as text.'],
    ['a text where a list belongs', component('    tags: one\n'),
      'components.checkout.tags', 'components "checkout", field tags: expected a list, but it is the text "one". Write it as a list, also when it has one item.'],
    ['an entry of a list of components', 'components:\n  - id: checkout\n    description: d\n    tags: [a, b: c]\n',
      'components.0.tags.1', 'components, item 1 ("checkout"), field tags, item 2: expected a text, but it is a mapping (it starts "b:"). Put quotes around a text that contains a colon.'],
    ['an entry with nothing in it', 'components:\n  checkout:\n', 'components.checkout', 'components "checkout": expected a mapping, but it is empty. Fill it in or remove it.'],
    ['a flow step with a colon', 'flows:\n  pay:\n    steps:\n      - Review: the cart\n',
      'flows.pay.steps.0', 'flows "pay", field steps, item 1: expected a text, but it is a mapping (it starts "Review:"). Put quotes around a text that contains a colon.'],
    ['a flow step with a number for its component', 'flows:\n  pay:\n    steps:\n      - { component: 3, action: go }\n',
      'flows.pay.steps.0.component', 'flows "pay", field steps, item 1, field component: expected a text, but it is the number 3. Put quotes around it, so that it is read as text.'],
    ['a list where the entries of a section belong', 'signals:\n  - id: paid\n', 'signals', 'signals: expected a mapping, but it is a list. Write each entry as a key with its own fields.'],
    ['a value outside a fixed set', 'signals:\n  paid:\n    severity: loud\n', 'signals.paid.severity', 'signals "paid", field severity: it is the text "loud", and it must be one of info, warn, error.'],
    ['a section that is a text', 'components: none\n', 'components', 'components: expected a list or a mapping, but it is the text "none". Write it as a list, also when it has one item.'],
    ['an anchor written with fields', 'aspects:\n  audited:\n    anchors:\n      - { file: a.ts, line: 4 }\n',
      'aspects.audited.anchors.0', 'aspects "audited", field anchors, item 1: expected a text, but it is a mapping (it starts "file:"). Write it as one text.'],
    ['a context line with a colon', 'context:\n  - Note: read this\n', 'context.0', 'context, item 1: expected a text, but it is a mapping (it starts "Note:"). Put quotes around a text that contains a colon.'],
    ['a file that is a list', '- a\n', '/', 'the file: expected a mapping, but it is a list. Write each entry as a key with its own fields.'],
  ];
  it.each(cases)('%s', (_name, text, path, message) => {
    expect(check(text)).toEqual([{ type: 'schema', path, message }]);
  });

  it('the parser says the same, and keeps the data for an editor', () => {
    const r = parsePurposeContent(component('    tags: [a, 8.3]\n'));
    expect(r.errors).toEqual(['Schema error: components "checkout", field tags, item 2: expected a text, but it is the number 8.3. Put quotes around it, so that it is read as text.']);
    expect(r.detailedErrors).toMatchObject([{ type: 'schema', path: 'components.checkout.tags.1' }]);
    expect(r.data?.components).toMatchObject({ checkout: { tags: ['a', 8.3] } });
  });

  it('every problem of a file is named, and a long or many-line key is shown short, on one line', () => {
    const found = check(component(`    tags: [1, 2]\n    tests:\n      - ? "${'x'.repeat(200)}\\n\\e[31m"\n        : y\n`));
    expect(found.map((p) => p.path)).toEqual(['components.checkout.tags.0', 'components.checkout.tags.1', 'components.checkout.tests.0']);
    expect(found[2].message.length).toBeLessThan(260);
    // eslint-disable-next-line no-control-regex
    expect(found[2].message).not.toMatch(/[\u0000-\u001f]/);
  });
});

describe('a form of older files does not fail', () => {
  it.each([
    ['empty sections', 'components:\nflows:\nsignals:\n'],
    ['empty fields', component('    tags:\n    gates:\n    traps:\n')],
    ['no description', 'components:\n  checkout:\n    file: a.ts\n'],
    ['a flow with no steps in the list form', 'flows:\n  - name: pay\n'],
    ['a gate step written with symbol', 'flows:\n  pay:\n    steps:\n      - { symbol: "^owner", action: check, type: gate }\n'],
    ['a step with a description only', 'flows:\n  pay:\n    steps:\n      - { description: Review the cart }\n'],
    ['several categories (the documented form)', 'signals:\n  paid:\n    description: d\n    category: [auth, analytics]\n'],
    ['a step as a text', 'flows:\n  pay:\n    steps: [Review cart, "#checkout"]\n'],
    ['a signal as a text', 'signals:\n  paid: The payment went through\n'],
    ['one trap as a text', component('    traps: One rule\n')],
    ['an empty file', ''],
  ])('%s', (_name, text) => {
    expect(check(text)).toEqual([]);
  });
});

describe('what a shape problem does to the answer', () => {
  const answer = (text: string, fail?: boolean) => {
    const { data } = parsePurposeContent(text);
    return validateWithSchema(data!, () => validatePurposeFile(data!), fail);
  };
  const ODD = component('    tags: [a, 8.3]\n');

  it('is a warning while it does not fail a file, and says it becomes an error', () => {
    const r = answer(ODD, false);
    expect(r.valid).toBe(true);
    expect(r.issues).toEqual([{ type: 'warning', path: 'components.checkout.tags.1', message: expect.stringMatching(/item 2: .*read as text\. This is a warning in Paradigm 9 and becomes an error in the next major version\.$/) }]);
  });

  it('is an error once it fails a file', () => {
    const r = answer(ODD, true);
    expect(r.valid).toBe(false);
    expect(r.issues).toEqual([{ type: 'error', path: 'components.checkout.tags.1', message: expect.not.stringContaining(SCHEMA_WARNING_NOTE) }]);
  });

  it('SCHEMA_PROBLEMS_FAIL decides when nothing is passed', () => {
    expect(answer(ODD)).toEqual(answer(ODD, SCHEMA_PROBLEMS_FAIL));
  });

  it.each([true, false])('what failed before still fails (problems fail: %s)', (fail) => {
    // a flow with no name is an error of its own, and an empty component cannot be read by the later check
    expect(answer('flows:\n  - steps: [go]\n    signals: x\n', fail).valid).toBe(false);
    expect(answer('components:\n  checkout:\n', fail)).toMatchObject({ valid: false, issues: [{ type: 'error', path: 'components.checkout' }] });
  });

  it.each([true, false])('a file with no problem passes (problems fail: %s)', (fail) => {
    expect(answer(component('    tags: [a]\n'), fail)).toEqual({ valid: true, issues: [] });
  });
});
