/**
 * Multi-region checks through check-host.net (ping, HTTP, TCP, DNS from ~40
 * vantage points). The Worker starts the check and relays the results so the
 * browser never talks to check-host directly and the inputs are validated here.
 */

import type { ProbeKind, ProbeNode, ProbeResultResponse, ProbeStartResponse } from '../../../shared/api';
import { ApiError } from './errors';
import { resolvePublicHost, validatePublicUrl } from './target';
import { isTimeoutError, readCappedText } from './util';

const BASE = 'https://check-host.net';
const KINDS = new Set<ProbeKind>(['ping', 'http', 'tcp', 'dns']);
const MAX_NODES = 40;

async function call(path: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      headers: { accept: 'application/json', 'user-agent': 'NetScope/2.2' },
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    if (isTimeoutError(error)) throw new ApiError('upstream_timeout', 'The probe network did not answer in time.', 504);
    throw new ApiError('upstream_error', 'The probe network could not be reached.', 502);
  }
  if (response.status === 429) throw new ApiError('rate_limited', 'The probe network is rate limiting requests. Try again in a minute.', 429);
  if (!response.ok) throw new ApiError('upstream_error', `The probe network answered HTTP ${response.status}.`, 502);
  try {
    return JSON.parse(await readCappedText(response, 512 * 1024));
  } catch {
    throw new ApiError('upstream_error', 'The probe network returned an unreadable answer.', 502);
  }
}

/** Validate the target for a check type and return check-host's `host` parameter. */
export async function probeTarget(kind: ProbeKind, raw: string): Promise<string> {
  const value = raw.trim();
  if (!value) throw new ApiError('missing_host', 'Pass a host query parameter.');
  if (kind === 'http') return validatePublicUrl(value);
  if (kind === 'tcp') {
    const match = /^(\[[^\]]+\]|[^:/]+):(\d{1,5})$/.exec(value);
    if (!match) throw new ApiError('invalid_host', 'Use host:port for a TCP check, e.g. example.com:443.');
    const port = Number(match[2]);
    if (port < 1 || port > 65535) throw new ApiError('invalid_port', 'The port must be between 1 and 65535.');
    await resolvePublicHost(match[1].replace(/^\[|\]$/g, ''), port);
    return `${match[1]}:${port}`;
  }
  const host = value.replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '');
  if (kind === 'dns') {
    if (!/^[a-z0-9.-]+\.[a-z0-9-]{2,}\.?$/i.test(host)) throw new ApiError('invalid_host', 'Enter a domain name.');
    return host;
  }
  await resolvePublicHost(host);
  return host;
}

export async function startProbe(kind: ProbeKind, raw: string): Promise<ProbeStartResponse> {
  if (!KINDS.has(kind)) throw new ApiError('invalid_type', 'type must be ping, http, tcp or dns.');
  const host = await probeTarget(kind, raw);
  const data = (await call(`/check-${kind}?host=${encodeURIComponent(host)}&max_nodes=${MAX_NODES}`)) as {
    ok?: number;
    request_id?: string;
    nodes?: Record<string, [string, string, string, string, string?]>;
    error?: string;
  };
  if (!data.ok || !data.request_id || !data.nodes) {
    throw new ApiError('upstream_error', data.error ? `The probe network refused the check: ${data.error}` : 'The probe network refused the check.', 502);
  }
  const nodes: ProbeNode[] = Object.entries(data.nodes).map(([id, info]) => ({
    id,
    country_code: String(info[0] ?? '').toLowerCase(),
    country: String(info[1] ?? ''),
    city: String(info[2] ?? ''),
    ip: String(info[3] ?? ''),
    asn: String(info[4] ?? ''),
  }));
  return { ok: true, kind, host, id: data.request_id, nodes };
}

export async function probeResult(id: string): Promise<ProbeResultResponse> {
  if (!/^[a-z0-9]{4,32}$/i.test(id)) throw new ApiError('invalid_id', 'Unknown check id.');
  const data = (await call(`/check-result/${id}`)) as Record<string, unknown>;
  return { ok: true, id, results: data };
}
