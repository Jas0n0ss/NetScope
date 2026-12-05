/**
 * HTTP request debugger: one request per hop with manual redirects, so every
 * hop's status, headers and time to first byte are visible. The body of the
 * final response is previewed (first 8 KB, text only).
 */

import type { HttpDebugHop, HttpDebugResponse } from '../../../shared/api';
import { ApiError } from './errors';
import { MAX_REDIRECTS, validatePublicUrl } from './target';
import { isTimeoutError, readCappedBytes } from './util';

const METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const PREVIEW_BYTES = 8 * 1024;
const HOP_TIMEOUT_MS = 10000;
const BUDGET_MS = 25000;
const FORBIDDEN_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
  'upgrade',
  'te',
  'trailer',
  'keep-alive',
  'proxy-authorization',
  'proxy-connection',
  'cf-connecting-ip',
  'x-forwarded-for',
  'x-real-ip',
]);

export const USER_AGENTS: Record<string, string> = {
  netscope: 'NetScope/2.2 (+https://github.com/Jas0n0ss/NetScope)',
  chrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  googlebot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  curl: 'curl/8.11.0',
};

/** Parse "Name: value" lines into headers, dropping hop-by-hop and spoofing headers. */
export function parseCustomHeaders(lines: string[]): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of lines.slice(0, 12)) {
    const index = line.indexOf(':');
    if (index <= 0) continue;
    const name = line.slice(0, index).trim().toLowerCase();
    const value = line.slice(index + 1).trim();
    if (!/^[a-z0-9!#$%&'*+.^_`|~-]+$/.test(name) || FORBIDDEN_HEADERS.has(name)) continue;
    if (/[\r\n]/.test(value) || value.length > 1024) continue;
    headers[name] = value;
  }
  return headers;
}

function headerList(headers: Headers): [string, string][] {
  const list: [string, string][] = [];
  headers.forEach((value, key) => list.push([key, key === 'set-cookie' ? value.replace(/=([^;]*)/, '=[redacted]') : value.slice(0, 4096)]));
  return list;
}

function isText(contentType: string): boolean {
  return /^(text\/|application\/(json|xml|javascript|x-www-form-urlencoded|ld\+json|manifest\+json)|image\/svg)/i.test(contentType) || /\+(json|xml)/i.test(contentType);
}

export async function debugHttp(options: {
  url: string;
  method: string;
  userAgent: string;
  headers: string[];
  follow: boolean;
}): Promise<HttpDebugResponse> {
  const method = options.method.toUpperCase();
  if (!METHODS.has(method)) throw new ApiError('invalid_method', 'Only GET, HEAD and OPTIONS are supported.');
  const userAgent = USER_AGENTS[options.userAgent] ?? USER_AGENTS.netscope;
  const extra = parseCustomHeaders(options.headers);
  let current = await validatePublicUrl(options.url);
  const hops: HttpDebugHop[] = [];
  const started = Date.now();

  for (let index = 0; index <= MAX_REDIRECTS; index += 1) {
    const remaining = BUDGET_MS - (Date.now() - started);
    if (remaining <= 0) throw new ApiError('upstream_timeout', 'The request chain took too long.', 504);
    const hopStarted = Date.now();
    let response: Response;
    try {
      response = await fetch(current, {
        method,
        redirect: 'manual',
        headers: { accept: '*/*', ...extra, 'user-agent': userAgent },
        signal: AbortSignal.timeout(Math.min(HOP_TIMEOUT_MS, remaining)),
      });
    } catch (error) {
      if (isTimeoutError(error)) throw new ApiError('upstream_timeout', 'The server took too long to respond.', 504);
      throw new ApiError('upstream_error', 'The server could not be reached.', 502);
    }
    const ttfb = Date.now() - hopStarted;
    const location = response.headers.get('location') ?? '';
    const hop: HttpDebugHop = {
      url: current,
      status: response.status,
      status_text: response.statusText,
      ttfb_ms: ttfb,
      headers: headerList(response.headers),
      ...(location ? { location } : {}),
    };
    hops.push(hop);

    if (REDIRECTS.has(response.status) && location && options.follow && index < MAX_REDIRECTS) {
      await response.body?.cancel().catch(() => undefined);
      let next: string;
      try {
        next = new URL(location, current).href;
      } catch {
        break;
      }
      hop.location = next;
      current = await validatePublicUrl(next);
      continue;
    }

    const contentType = response.headers.get('content-type') ?? '';
    let preview = '';
    let previewBytes = 0;
    if (method !== 'HEAD' && response.body) {
      const bytes = await readCappedBytes(response, PREVIEW_BYTES);
      previewBytes = bytes.byteLength;
      preview = isText(contentType) || !contentType ? new TextDecoder('utf-8', { fatal: false }).decode(bytes) : '';
    }
    hop.total_ms = Date.now() - hopStarted;
    return {
      ok: true,
      method,
      user_agent: userAgent,
      request_headers: Object.entries({ accept: '*/*', ...extra, 'user-agent': userAgent }),
      hops,
      final_url: current,
      elapsed_ms: Date.now() - started,
      body_preview: preview,
      body_preview_bytes: previewBytes,
      body_binary: Boolean(previewBytes) && !preview,
    };
  }
  throw new ApiError('too_many_redirects', `More than ${MAX_REDIRECTS} redirects were returned.`, 422);
}
