import { beforeEach, describe, expect, it } from 'vitest';
import { cacheHit, memoryHit, resetMemoryLimiter } from './ratelimit';

beforeEach(() => resetMemoryLimiter());

describe('memoryHit', () => {
  it('allows up to the limit inside a window, then refuses', () => {
    const now = 1_000_000;
    expect([1, 2, 3].map(() => memoryHit('k', 3, now))).toEqual([true, true, true]);
    expect(memoryHit('k', 3, now)).toBe(false);
    expect(memoryHit('k', 3, now + 61_000)).toBe(true);
  });
});

describe('cacheHit', () => {
  it('counts in a shared cache so separate isolates see the same total', async () => {
    const store = new Map<string, string>();
    const cache = {
      match: async (request: Request) => (store.has(request.url) ? new Response(store.get(request.url)) : undefined),
      put: async (request: Request, response: Response) => void store.set(request.url, await response.text()),
    };
    const now = 1_000_000;
    expect(await cacheHit('ip', 2, cache, now)).toBe(true);
    expect(await cacheHit('ip', 2, cache, now)).toBe(true);
    expect(await cacheHit('ip', 2, cache, now)).toBe(false);
    expect(await cacheHit('ip', 2, cache, now + 60_000)).toBe(true);
  });

  it('never blocks when the cache is unavailable or throws', async () => {
    expect(await cacheHit('ip', 1, null)).toBe(true);
    const broken = { match: async () => { throw new Error('down'); }, put: async () => undefined };
    expect(await cacheHit('ip', 1, broken)).toBe(true);
  });
});
