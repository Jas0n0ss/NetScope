/** Router for every `/api/*` endpoint plus the plain-text `/ip` helper. */

import { ApiError } from './errors';
import { dnsLookup } from './dns';
import { enforceGeneral, enforceRate, limits } from './ratelimit';
import { inspectUrl } from './inspect';
import { publicIpPayload } from './ipinfo';
import { checkPort } from './port';
import { errorResponse, jsonResponse, methodNotAllowed, preflightResponse, textResponse } from './respond';
import { smtpLookup } from './smtp';
import { ctLog, tlsInfo } from './tls';
import { resolvePublicHost } from './target';
import { debugHttp } from './http';
import { macVendor } from './mac';
import { probeResult, startProbe } from './probe';
import { consumeUpload, downloadStream, MAX_DOWNLOAD_BYTES, parseBytes } from './speed';
import type { ProbeKind } from '../../../shared/api';

export const APP_VERSION = '2.2.0';
export const FEATURES = ['inspect', 'tls', 'dns', 'smtp', 'port', 'ip', 'http', 'probe', 'speed', 'mac', 'ct'];

function parsePort(raw: string | null, fallback: number): number {
  if (raw === null) return fallback;
  const text = raw.trim();
  if (!/^[+-]?\d+$/.test(text)) {
    throw new ApiError('invalid_port', 'The port must be an integer.');
  }
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new ApiError('invalid_port', 'The port must be between 1 and 65535.');
  }
  return value;
}

function pathOf(request: Request): string {
  const pathname = new URL(request.url).pathname;
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const query = url.searchParams;
  const path = pathOf(request);

  switch (path) {
    case '/api/health': {
      return jsonResponse(
        {
          ok: true,
          service: 'netscope',
          version: APP_VERSION,
          features: FEATURES,
          runtime: 'workers',
          time: new Date().toISOString(),
        },
        200,
        request,
        env,
      );
    }

    case '/api/features': {
      return jsonResponse({ ok: true, version: APP_VERSION, features: FEATURES }, 200, request, env);
    }

    case '/api/ip': {
      await enforceGeneral(request, env, 'ip');
      return jsonResponse(await publicIpPayload(request), 200, request, env);
    }

    case '/api/inspect': {
      await enforceGeneral(request, env, 'inspect-general');
      await enforceRate(request, 'inspect', limits(env).inspect, env);
      const raw = (query.get('url') ?? '').trim();
      if (!raw) throw new ApiError('missing_url', 'Pass a url query parameter.');
      return jsonResponse(await inspectUrl(raw), 200, request, env);
    }

    case '/api/tls': {
      await enforceGeneral(request, env, 'tls');
      const host = (query.get('host') ?? '').trim();
      if (!host) throw new ApiError('missing_host', 'Pass a host query parameter.');
      const port = parsePort(query.get('port'), 443);
      // Reject private/loopback targets before touching crt.sh.
      await resolvePublicHost(host, port);
      const details = await tlsInfo(host, port);
      return jsonResponse({ ok: true, host, port, tls: details }, 200, request, env);
    }

    case '/api/dns': {
      await enforceGeneral(request, env, 'dns');
      const name = (query.get('name') ?? '').trim();
      if (!name) throw new ApiError('missing_name', 'Pass a name query parameter.');
      const typeParam = query.get('type');
      const qtype = (typeParam === null ? 'A' : typeParam).trim().toUpperCase();
      return jsonResponse(await dnsLookup(name, qtype), 200, request, env);
    }

    case '/api/port': {
      await enforceGeneral(request, env, 'port-general');
      await enforceRate(request, 'port', limits(env).port, env);
      const host = (query.get('host') ?? '').trim();
      if (!host) throw new ApiError('missing_host', 'Pass a host query parameter.');
      const port = parsePort(query.get('port'), 443);
      return jsonResponse(await checkPort(host, port), 200, request, env);
    }

    case '/api/smtp': {
      await enforceGeneral(request, env, 'smtp-general');
      await enforceRate(request, 'smtp', limits(env).smtp, env);
      const host = (query.get('host') ?? '').trim();
      if (!host) throw new ApiError('missing_host', 'Pass a host query parameter.');
      const port = parsePort(query.get('port'), 587);
      const mode = ((query.get('mode') ?? 'auto').trim().toLowerCase() || 'auto') as string;
      return jsonResponse(await smtpLookup(host, port, mode), 200, request, env);
    }

    case '/api/http': {
      await enforceGeneral(request, env, 'http-general');
      await enforceRate(request, 'http', limits(env).inspect, env);
      const raw = (query.get('url') ?? '').trim();
      if (!raw) throw new ApiError('missing_url', 'Pass a url query parameter.');
      return jsonResponse(
        await debugHttp({
          url: raw,
          method: query.get('method') ?? 'GET',
          userAgent: query.get('ua') ?? 'netscope',
          headers: query.getAll('h'),
          follow: query.get('follow') !== '0',
        }),
        200,
        request,
        env,
      );
    }

    case '/api/probe': {
      await enforceGeneral(request, env, 'probe-general');
      await enforceRate(request, 'probe', limits(env).port, env);
      const kind = (query.get('type') ?? 'ping').trim().toLowerCase() as ProbeKind;
      return jsonResponse(await startProbe(kind, query.get('host') ?? ''), 200, request, env);
    }

    case '/api/probe/result': {
      await enforceGeneral(request, env, 'probe-result');
      return jsonResponse(await probeResult((query.get('id') ?? '').trim()), 200, request, env);
    }

    case '/api/ct': {
      await enforceGeneral(request, env, 'ct');
      const domain = (query.get('domain') ?? '').trim().toLowerCase().replace(/\.$/, '');
      if (!/^(\*\.)?[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(domain)) throw new ApiError('invalid_host', 'Enter a domain name.');
      return jsonResponse(await ctLog(domain), 200, request, env);
    }

    case '/api/mac': {
      await enforceGeneral(request, env, 'mac');
      const raw = (query.get('mac') ?? '').trim();
      if (!raw) throw new ApiError('missing_mac', 'Pass a mac query parameter.');
      return jsonResponse(await macVendor(raw), 200, request, env);
    }

    case '/api/speed/down': {
      await enforceGeneral(request, env, 'speed');
      const bytes = parseBytes(query.get('bytes'), MAX_DOWNLOAD_BYTES);
      const response = new Response(downloadStream(bytes), {
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': String(bytes),
          'cache-control': 'no-store, no-transform',
          'access-control-allow-origin': '*',
          'access-control-expose-headers': 'cf-ray',
        },
      });
      return response;
    }

    default: {
      throw new ApiError('not_found', 'Endpoint not found.', 404);
    }
  }
}

export async function handleApi(context: EventContext<Env>): Promise<Response> {
  const { request, env } = context;

  if (request.method === 'OPTIONS') return preflightResponse(request, env);
  const isUpload = new URL(request.url).pathname.replace(/\/+$/, '') === '/api/speed/up';
  if (request.method !== 'GET' && !(isUpload && request.method === 'POST')) return methodNotAllowed(request, env);

  try {
    if (isUpload) {
      if (request.method !== 'POST') throw new ApiError('method_not_allowed', 'Upload with POST.', 405);
      await enforceGeneral(request, env, 'speed');
      return jsonResponse({ ok: true, ...(await consumeUpload(request)) }, 200, request, env);
    }
    return await route(request, env);
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error, request, env);
    console.error('NetScope API error:', error);
    return errorResponse(new ApiError('internal_error', 'Unexpected server error.'), request, env);
  }
}

export async function handlePlainIp(context: EventContext<Env>): Promise<Response> {
  const { request, env } = context;

  if (request.method === 'OPTIONS') return preflightResponse(request, env);
  if (request.method !== 'GET') return methodNotAllowed(request, env);

  try {
    await enforceGeneral(request, env, 'ip');
    const payload = await publicIpPayload(request);
    return textResponse(`${payload.ip}\n`, 200, request, env);
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error, request, env);
    console.error('NetScope /ip error:', error);
    return errorResponse(new ApiError('internal_error', 'Unexpected server error.'), request, env);
  }
}
