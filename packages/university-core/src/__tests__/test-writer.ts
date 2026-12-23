/**
 * Test helper: the writer this package's own tests inject. The package has no
 * @a-company dependency, so its tests cannot import the consumers' safe
 * writer; this one refuses a symbolic link at the target and writes plainly.
 * Every path the tests give it is in a temp folder they made.
 */
import * as fs from 'fs';
import * as path from 'path';
import { setUniversityCoreWriter } from '../writer.js';

setUniversityCoreWriter((_rootDir, absFile, data) => {
  let link = false;
  try { link = fs.lstatSync(absFile).isSymbolicLink(); } catch { /* not there yet */ }
  if (link) throw new Error(`${path.basename(absFile)} is a symbolic link: nothing was written`);
  fs.mkdirSync(path.dirname(absFile), { recursive: true });
  fs.writeFileSync(absFile, data, 'utf8');
});
