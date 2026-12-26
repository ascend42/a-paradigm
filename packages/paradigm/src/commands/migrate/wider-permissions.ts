/**
 * The names the permission step and the command share. A file of its own with no
 * imports: importing the step from index.ts closes a loop (step, detector,
 * migrations, step) that leaves the step undefined in the built CLI.
 */

/** The worklist kind of an allow entry whose rewrite would let Claude do more: a person's decision. */
export const WIDER_PERMISSION = 'permission-would-widen';

/** The flag that says yes to every widening rewrite. */
export const WIDER_PERMISSIONS_FLAG = '--allow-wider-permissions';
