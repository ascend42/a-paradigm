/**
 * #safe-id: the one test for an id that becomes a path segment.
 *
 * An id that comes from a caller (a tool argument, a CLI argument, an HTTP
 * route), from a file (a record's own `id` field) or from a network frame (a
 * Symphony message) is data. Joined into a path as it came, `../peers` names
 * a file beside the folder and `../../repo-ids` one above it. Every such join
 * goes through here first: the id must be ONE name of letters, digits, `_`
 * and `-`, 1 to 80 characters. No dot (so no `.` or `..`), no slash, no
 * backslash, no NUL, no drive letter.
 *
 * An invalid id is refused before any path is built: `safeId` throws
 * UnsafeIdError (a plain message a tool hands back), `isSafeId` answers false
 * for a reader that then reads nothing.
 */

/** One path segment's worth of id: letters, digits, `_`, `-`; 1 to 80 characters. */
export const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

/** An id that is not one safe name. Nothing was read or written. */
export class UnsafeIdError extends Error {
  readonly code = 'UNSAFE_ID';
  constructor(what: string) {
    super(`not a valid ${what} id (letters, digits, _ and -, at most 80): nothing was read or written`);
    this.name = 'UnsafeIdError';
  }
}

export function isSafeId(id: unknown): id is string {
  return typeof id === 'string' && SAFE_ID.test(id);
}

/** `id` when it is one safe name; throws UnsafeIdError naming `what` (thread, agent, pipeline, ...) otherwise. The id itself is not echoed. */
export function safeId(id: unknown, what: string): string {
  if (!isSafeId(id)) throw new UnsafeIdError(what);
  return id;
}

/**
 * An id made of safe names with `/` between them (a Symphony agent id is
 * `<project>/<role>`, a human's `human/<project>/<role>`): 1 to `maxParts`
 * parts, each one safe name.
 */
export function isSafeIdPath(id: unknown, maxParts: number): id is string {
  if (typeof id !== 'string' || id.length === 0) return false;
  const parts = id.split('/');
  return parts.length <= maxParts && parts.every((p) => SAFE_ID.test(p));
}

/** `isSafeIdPath`, throwing UnsafeIdError. */
export function safeIdPath(id: unknown, maxParts: number, what: string): string {
  if (!isSafeIdPath(id, maxParts)) throw new UnsafeIdError(what);
  return id;
}
