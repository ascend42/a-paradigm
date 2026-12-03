/**
 * judge-sdk-missing.test — warpline 0.3.3: @anthropic-ai/sdk is an optional PEER
 * dependency, never installed with warpline. `liveCallModel` must fail with a clear
 * instruction when it is missing, and leave any other load error as it is. No network:
 * the SDK import goes through the `importSdk` seam.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { liveCallModel, SDK_MISSING_MESSAGE } from '../src/judge/judge-run.js';

function notFound(id: string): Error {
  const e = new Error(`Cannot find package '${id}' imported from /x/judge-run.js`) as Error & { code: string };
  e.code = 'ERR_MODULE_NOT_FOUND';
  return e;
}

describe('liveCallModel without @anthropic-ai/sdk', () => {
  it('rejects with the install instruction when the SDK is not installed', async () => {
    const call = liveCallModel({ apiKey: 'k', importSdk: async (id) => { throw notFound(id); } });
    await expect(call('card')).rejects.toThrow(SDK_MISSING_MESSAGE);
    expect(SDK_MISSING_MESSAGE).toContain('install @anthropic-ai/sdk to run the live judge');
  });

  it('retries the import on the next call (installing the SDK mid-run works)', async () => {
    let n = 0;
    const call = liveCallModel({
      apiKey: 'k',
      importSdk: async (id) => {
        n += 1;
        if (n === 1) throw notFound(id);
        return { default: class { messages = { create: async () => ({ content: [{ type: 'text', text: ' OVER-BLOCK ' }] }) }; } };
      },
    });
    await expect(call('card')).rejects.toThrow(SDK_MISSING_MESSAGE);
    await expect(call('card')).resolves.toBe('OVER-BLOCK');
  });

  it('leaves a missing sub-dependency or other load error unchanged', async () => {
    const call = liveCallModel({ apiKey: 'k', importSdk: async () => { throw notFound('standardwebhooks'); } });
    await expect(call('card')).rejects.toThrow(/standardwebhooks/);
  });

  it('package.json: the SDK is an optional peer, never a dependency or optionalDependency', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(pkg.dependencies?.['@anthropic-ai/sdk']).toBeUndefined();
    expect(pkg.optionalDependencies?.['@anthropic-ai/sdk']).toBeUndefined();
    expect(pkg.peerDependencies?.['@anthropic-ai/sdk']).toBe('^0.120.0');
    expect(pkg.peerDependenciesMeta?.['@anthropic-ai/sdk']).toEqual({ optional: true });
  });
});
