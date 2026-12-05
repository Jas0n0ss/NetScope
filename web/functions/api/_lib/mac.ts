/**
 * MAC vendor lookup (IEEE OUI registry via api.macvendors.com). Only the OUI
 * (first three bytes) is sent upstream; answers are cached at the edge.
 */

import { ApiError } from './errors';
import { isTimeoutError, readCappedText } from './util';

export function normalizeOui(raw: string): string {
  const hex = raw.replace(/[^0-9a-f]/gi, '').toUpperCase();
  if (hex.length < 6) throw new ApiError('invalid_mac', 'Enter at least the first three bytes of a MAC address.');
  return hex.slice(0, 6).replace(/(..)(..)(..)/, '$1:$2:$3');
}

export async function macVendor(raw: string): Promise<{ ok: true; oui: string; vendor: string | null }> {
  const oui = normalizeOui(raw);
  const cacheKey = new Request(`https://netscope.internal/mac/${oui}`);
  const cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  const cached = cache ? await cache.match(cacheKey).catch(() => undefined) : undefined;
  if (cached) return { ok: true, oui, vendor: (await cached.text()) || null };

  let response: Response;
  try {
    response = await fetch(`https://api.macvendors.com/${encodeURIComponent(oui)}`, {
      headers: { 'user-agent': 'NetScope/2.2' },
      signal: AbortSignal.timeout(6000),
    });
  } catch (error) {
    if (isTimeoutError(error)) throw new ApiError('upstream_timeout', 'The vendor registry did not answer in time.', 504);
    throw new ApiError('upstream_error', 'The vendor registry could not be reached.', 502);
  }
  let vendor: string | null = null;
  if (response.status === 200) vendor = (await readCappedText(response, 4096)).trim() || null;
  else if (response.status === 429) throw new ApiError('rate_limited', 'The vendor registry is busy. Try again shortly.', 429);
  else if (response.status !== 404) throw new ApiError('upstream_error', `The vendor registry answered HTTP ${response.status}.`, 502);

  if (cache) {
    const stored = new Response(vendor ?? '', { headers: { 'cache-control': 'public, max-age=604800' } });
    await cache.put(cacheKey, stored).catch(() => undefined);
  }
  return { ok: true, oui, vendor };
}
