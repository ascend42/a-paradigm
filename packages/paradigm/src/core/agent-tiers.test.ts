// @keeps the architect and security roles start on the opus tier as before 9.0, and their plugin definitions pin no model
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { getDefaultModel } from './agent-prompts.js';

describe('the shipped tiers of the architect and security roles', () => {
  it('start on opus, as the tier table did before 9.0', () => {
    expect(getDefaultModel('architect')).toBe('opus');
    expect(getDefaultModel('security')).toBe('opus');
  });

  it('the generated plugin definitions pin no model: a plugin agent inherits the session model', () => {
    for (const id of ['architect', 'security']) {
      const md = fs.readFileSync(path.resolve(__dirname, '../../../../plugins/paradigm/agents', `${id}.md`), 'utf8');
      expect(md).not.toMatch(/^model:/m);
    }
  });
});
