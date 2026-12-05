/**
 * Rate limiting, in up to three layers (each one only tightens the previous):
 *
 * 1. Per-isolate sliding window in memory. Free and instant, but every
 *    Cloudflare isolate keeps its own Map, so on its own it is best effort.
 * 2. A fixed one-minute window counted in the Cache API. The cache is shared by
 *    every isolate in a Cloudflare data centre, so a client hammering one PoP
 *    is limited consistently there. (No-op on hosts where the Cache API is
 *    unavailable, such as *.pages.dev previews.)
 * 3. Optional `RATE_LIMITER` binding (Workers Rate Limiting API) when the
 *    project is deployed somewhere that supports it. Used if present.
 *
 * Callers must `await` the enforce functions.
 */

import { rateLimited } from './errors';
import { clientIp } from './ipinfo';

const WINDOW_MS = 60_000;
const MAX_KEYS = 4096;
const hits = new Map<string, number[]>();

function limitFromEnv(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface Limits {
  general: number;
  inspect: number;
  port: number;
  smtp: number;
}

export function limits(env: Env): Limits {
  return {
    general: limitFromEnv(env.RATE_LIMIT_GENERAL, 120),
    inspect: limitFromEnv(env.RATE_LIMIT_INSPECT, 12),
    port: limitFromEnv(env.RATE_LIMIT_PORT, 12),
    smtp: limitFromEnv(env.RATE_LIMIT_SMTP, 15),
  };
}

/** Layer 1: in-memory sliding window. Returns false when the limit is exceeded. */
export function memoryHit(key: string, limit: number, now = Date.now()): boolean {
  let bucketHits = hits.get(key);
  if (!bucketHits) {
    bucketHits = [];
    hits.set(key, bucketHits);
  }
  while (bucketHits.length > 0 && now - bucketHits[0] > WINDOW_MS) bucketHits.shift();
  if (bucketHits.length >= limit) return false;
  bucketHits.push(now);

  if (hits.size > MAX_KEYS) {
    for (const [candidate, values] of hits) {
      if (values.length === 0 || now - values[values.length - 1] > WINDOW_MS * 2) hits.delete(candidate);
    }
  }
  return true;
}

export function resetMemoryLimiter(): void {
  hits.clear();
}

type CacheLike = { match(key: Request): Promise<Response | undefined>; put(key: Request, value: Response): Promise<void> };

function sharedCache(): CacheLike | null {
  const storage = (globalThis as { caches?: { default?: CacheLike } }).caches;
  return storage?.default ?? null;
}

/** Layer 2: per-data-centre fixed window kept in the Cache API. */
export async function cacheHit(key: string, limit: number, cache: CacheLike | null = sharedCache(), now = Date.now()): Promise<boolean> {
  if (!cache) return true;
  const window = Math.floor(now / WINDOW_MS);
  const request = new Request(`https://ratelimit.netscope.internal/${encodeURIComponent(key)}/${window}`);
  try {
    const cached = await cache.match(request);
    const count = cached ? Number.parseInt(await cached.text(), 10) || 0 : 0;
    if (count >= limit) return false;
    await cache.put(
      request,
      new Response(String(count + 1), { headers: { 'cache-control': `max-age=${Math.ceil(WINDOW_MS / 1000) + 5}` } }),
    );
  } catch {
    /* the cache is an optimisation; never fail a request because of it */
  }
  return true;
}

export async function enforceRate(request: Request, bucket: string, limit: number, env?: Env): Promise<void> {
  const key = `${bucket}:${clientIp(request)}`;
  if (!memoryHit(key, limit)) throw rateLimited();
  if (!(await cacheHit(key, limit))) throw rateLimited();
  const binding = env?.RATE_LIMITER;
  if (binding) {
    let allowed = true;
    try {
      allowed = (await binding.limit({ key })).success;
    } catch {
      /* a binding outage must not take the API down */
    }
    if (!allowed) throw rateLimited();
  }
}

export function enforceGeneral(request: Request, env: Env, bucket: string): Promise<void> {
  return enforceRate(request, bucket, limits(env).general, env);
}
