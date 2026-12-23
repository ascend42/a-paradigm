/**
 * The one test-path rule (#test-path). No imports, so anything can load it:
 * the ledger slice (importer order, `impact`, `testFile`), the first-edit hook
 * verb, and the portal gates scan in the CLI.
 */

const TEST_PATH_RE = new RegExp(
  [
    '(?:^|/)(?:tests?|__tests__|__mocks__|e2e)/', // a test folder anywhere in the path
    '\\.(?:test|spec)\\.[^./]+$', // store.test.ts, view.spec.jsx
    '_test\\.[^./]+$', // store_test.go, store_test.py
    '(?:^|/)test_[^/]+\\.py$', // test_store.py
    '[a-z0-9]Tests?\\.(?:java|kt|kts|swift|cs|scala|groovy)$', // StoreTest.java, StoreTests.swift
  ].join('|'),
);

/** A fixture folder anywhere in the path: sample input for tests, never the project's own code. */
const FIXTURE_PATH_RE = /(?:^|\/)(?:fixtures?|__fixtures__)\//;

/**
 * Whether a path (root-relative or absolute, either slash) is a test file.
 * The one rule for the slice (importer order, the dependents `impact` counts,
 * `testFile`) and for the first-edit hook, which pushes nothing for one.
 */
export function isTestPath(file: string): boolean {
  return TEST_PATH_RE.test(file.replace(/\\/g, '/'));
}

/** Whether a path sits under a `fixtures`, `fixture` or `__fixtures__` folder. */
export function isFixturePath(file: string): boolean {
  return FIXTURE_PATH_RE.test(file.replace(/\\/g, '/'));
}

/**
 * Whether a path is test code or test data. A string found in one is an input
 * to a test, not something the project does: the gates scan skips these.
 */
export function isTestOrFixturePath(file: string): boolean {
  return isTestPath(file) || isFixturePath(file);
}
