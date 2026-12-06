/**
 * MAC vendor lookup (IEEE OUI registry via api.maclookup.app, falling back to
 * api.macvendors.com). Only the OUI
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

  // maclookup.app is the primary registry (generous free tier, no key); api.macvendors.com is the fallback.
  const sources = [fromMacLookup, fromMacVendors];
  let vendor: string | null = null;
  let lastError: ApiError | null = null;
  let answered = false;
  for (const source of sources) {
    try {
      vendor = await source(oui);
      answered = true;
      break;
    } catch (error) {
      lastError = error instanceof ApiError ? error : new ApiError('upstream_error', 'The vendor registry could not be reached.', 502);
    }
  }
  if (!answered) throw lastError ?? new ApiError('upstream_error', 'The vendor registry could not be reached.', 502);

  if (cache) {
    const stored = new Response(vendor ?? '', { headers: { 'cache-control': 'public, max-age=604800' } });
    await cache.put(cacheKey, stored).catch(() => undefined);
  }
  return { ok: true, oui, vendor };
}

async function upstream(url: string, accept: string): Promise<Response> {
  try {
    return await fetch(url, {
      headers: { accept, 'user-agent': 'NetScope/2.3' },
      signal: AbortSignal.timeout(6000),
    });
  } catch (error) {
    if (isTimeoutError(error)) throw new ApiError('upstream_timeout', 'The vendor registry did not answer in time.', 504);
    throw new ApiError('upstream_error', 'The vendor registry could not be reached.', 502);
  }
}

async function fromMacLookup(oui: string): Promise<string | null> {
  const response = await upstream(`https://api.maclookup.app/v2/macs/${oui.replace(/:/g, '')}`, 'application/json');
  if (response.status === 429) throw new ApiError('rate_limited', 'The vendor registry is busy. Try again shortly.', 429);
  if (!response.ok) throw new ApiError('upstream_error', `The vendor registry answered HTTP ${response.status}.`, 502);
  let data: { success?: boolean; found?: boolean; company?: string };
  try {
    data = JSON.parse(await readCappedText(response, 16384));
  } catch {
    throw new ApiError('upstream_error', 'The vendor registry returned an invalid response.', 502);
  }
  if (data.success === false) throw new ApiError('upstream_error', 'The vendor registry rejected the lookup.', 502);
  return data.found && data.company ? data.company.trim() || null : null;
}

async function fromMacVendors(oui: string): Promise<string | null> {
  const response = await upstream(`https://api.macvendors.com/${encodeURIComponent(oui)}`, 'text/plain');
  if (response.status === 200) return (await readCappedText(response, 4096)).trim() || null;
  if (response.status === 404) return null;
  if (response.status === 429) throw new ApiError('rate_limited', 'The vendor registry is busy. Try again shortly.', 429);
  throw new ApiError('upstream_error', `The vendor registry answered HTTP ${response.status}.`, 502);
}
