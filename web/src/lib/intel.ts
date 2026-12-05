/**
 * Network intelligence helpers: API wrappers for the HTTP debugger, global
 * probes and MAC vendors; RIPEstat routing data; DNSBL checks over DoH.
 */

import type {
  HttpDebugResponse,
  MacVendorResponse,
  TlsResult,
  CtLogResponse,
} from '../../shared/api';
import { ApiError, apiUrl, dohQuery, fetchJSON } from './net';
import { isIPv4, parseIPv6 } from './tools';

function requireOk<T>(payload: any): T {
  if (!payload || payload.ok !== true) {
    throw new ApiError(String(payload?.error?.message || 'The API returned an unexpected response.'), payload?.error?.code || 'api_error');
  }
  return payload as T;
}

/* ------------------------------ API calls ------------------------------ */

export async function httpDebug(options: { url: string; method: string; ua: string; headers: string; follow: boolean }): Promise<HttpDebugResponse> {
  const params = new URLSearchParams({ url: options.url, method: options.method, ua: options.ua, follow: options.follow ? '1' : '0' });
  options.headers
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => params.append('h', line));
  return requireOk(await fetchJSON(apiUrl(`/api/http?${params}`), { timeout: 30000 }));
}

export async function tlsLookup(host: string, port = 443): Promise<{ host: string; port: number; tls: TlsResult }> {
  return requireOk(await fetchJSON(apiUrl(`/api/tls?host=${encodeURIComponent(host)}&port=${port}`), { timeout: 25000 }));
}

export async function ctLog(domain: string): Promise<CtLogResponse> {
  return requireOk(await fetchJSON(apiUrl(`/api/ct?domain=${encodeURIComponent(domain)}`), { timeout: 25000 }));
}

export async function macVendor(mac: string): Promise<MacVendorResponse> {
  return requireOk(await fetchJSON(apiUrl(`/api/mac?mac=${encodeURIComponent(mac)}`), { timeout: 9000 }));
}

/* ---------------------- global probes (Globalping) ---------------------- */

export type ProbeKind = 'ping' | 'http' | 'tcp' | 'dns';
export type ProbeNode = { id: string; country_code: string; city: string; asn: string; network: string };
export type ProbeJob = { id: string; kind: ProbeKind; target: string; probes: number };
export type ProbeRow = { node: ProbeNode; state: 'pending' | 'ok' | 'fail'; ms: number | null; summary: string; detail: string };

const GLOBALPING = 'https://api.globalping.io/v1/measurements';

// A spread of vantage points: Globalping fills each location with up to `limit` probes.
const LOCATIONS = [
  { country: 'CN', limit: 4 },
  { continent: 'AS', limit: 10 },
  { continent: 'EU', limit: 10 },
  { continent: 'NA', limit: 9 },
  { continent: 'SA', limit: 3 },
  { continent: 'OC', limit: 2 },
  { continent: 'AF', limit: 2 },
];

/** Build a Globalping measurement request for one of the four check types. */
export function probeRequest(kind: ProbeKind, raw: string): Record<string, unknown> {
  const value = raw.trim();
  if (!value) throw new ApiError('Enter a host.', 'invalid_input');
  if (kind === 'http') {
    const url = new URL(/^[a-z]+:\/\//i.test(value) ? value : `https://${value}`);
    return {
      type: 'http',
      target: url.hostname.replace(/^\[|\]$/g, ''),
      locations: LOCATIONS,
      measurementOptions: {
        protocol: url.protocol === 'http:' ? 'HTTP' : 'HTTPS',
        ...(url.port ? { port: Number(url.port) } : {}),
        request: { method: 'HEAD', path: url.pathname || '/', ...(url.search ? { query: url.search.slice(1) } : {}) },
      },
    };
  }
  const host = value.replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '');
  if (kind === 'tcp') {
    const match = /^(\[[^\]]+\]|[^:]+):(\d{1,5})$/.exec(host);
    if (!match || Number(match[2]) < 1 || Number(match[2]) > 65535) throw new ApiError('Use host:port for a TCP check, e.g. example.com:443.', 'invalid_input');
    return { type: 'ping', target: match[1].replace(/^\[|\]$/g, ''), locations: LOCATIONS, measurementOptions: { protocol: 'TCP', port: Number(match[2]), packets: 3 } };
  }
  if (kind === 'dns') return { type: 'dns', target: host.replace(/\.$/, ''), locations: LOCATIONS, measurementOptions: { query: { type: 'A' } } };
  return { type: 'ping', target: host, locations: LOCATIONS, measurementOptions: { packets: 3 } };
}

async function globalping(url: string, init?: RequestInit): Promise<any> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch {
    throw new ApiError('The probe network could not be reached.', 'network');
  }
  const body = await response.json().catch(() => null);
  if (response.status === 429) throw new ApiError('Hourly probe limit reached for your IP address. Try again later.', 'rate_limited');
  if (!response.ok) throw new ApiError(String(body?.error?.message || `The probe network answered HTTP ${response.status}.`), body?.error?.type || 'http');
  return body;
}

export async function startProbe(kind: ProbeKind, host: string): Promise<ProbeJob> {
  const request = probeRequest(kind, host);
  const body = await globalping(GLOBALPING, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...request, inProgressUpdates: true }) });
  return { id: String(body.id), kind, target: String(request.target), probes: Number(body.probesCount) || 0 };
}

export async function probeResult(id: string): Promise<{ finished: boolean; results: any[] }> {
  const body = await globalping(`${GLOBALPING}/${encodeURIComponent(id)}`);
  return { finished: body.status !== 'in-progress', results: Array.isArray(body.results) ? body.results : [] };
}

/** One row per probe from a Globalping measurement result list. */
export function summarizeProbe(kind: ProbeKind, results: any[]): ProbeRow[] {
  return results.map((item, index) => {
    const probe = item?.probe ?? {};
    const node: ProbeNode = {
      id: String(index),
      country_code: String(probe.country ?? '').toLowerCase(),
      city: String(probe.city ?? ''),
      asn: probe.asn ? `AS${probe.asn}` : '',
      network: String(probe.network ?? ''),
    };
    const result = item?.result ?? {};
    if (result.status === 'in-progress') return { node, state: 'pending', ms: null, summary: '', detail: '' };
    if (result.status !== 'finished') {
      const line = String(result.rawOutput ?? '').trim().split('\n').pop() || 'Failed';
      return { node, state: 'fail', ms: null, summary: line.slice(0, 120), detail: '' };
    }
    if (kind === 'ping' || kind === 'tcp') {
      const stats = result.stats ?? {};
      if (stats.avg === null || stats.avg === undefined || stats.rcv === 0) {
        return { node, state: 'fail', ms: null, summary: kind === 'tcp' ? 'Connection failed' : 'Timeout', detail: result.resolvedAddress ?? '' };
      }
      return {
        node,
        state: 'ok',
        ms: Math.round(stats.avg),
        summary: kind === 'tcp' ? `Connected · ${stats.rcv}/${stats.total}` : `${stats.rcv}/${stats.total} replies${stats.loss ? ` · ${stats.loss}% loss` : ''}`,
        detail: result.resolvedAddress ?? '',
      };
    }
    if (kind === 'http') {
      const ok = typeof result.statusCode === 'number' && result.statusCode < 400;
      return {
        node,
        state: ok ? 'ok' : 'fail',
        ms: typeof result.timings?.total === 'number' ? result.timings.total : null,
        summary: [result.statusCode, result.statusCodeName].filter(Boolean).join(' ') || 'Failed',
        detail: result.resolvedAddress ?? '',
      };
    }
    const answers: any[] = (result.answers ?? []).filter((answer: any) => answer.type === 'A' || answer.type === 'AAAA');
    if (answers.length === 0) return { node, state: 'fail', ms: null, summary: result.statusCodeName && result.statusCodeName !== 'NOERROR' ? result.statusCodeName : 'No answer', detail: '' };
    return {
      node,
      state: 'ok',
      ms: typeof result.timings?.total === 'number' ? Math.round(result.timings.total) : null,
      summary: answers.map((answer) => answer.value).join(', '),
      detail: `TTL ${Math.min(...answers.map((answer) => Number(answer.ttl) || 0))}`,
    };
  });
}

/** Group DNS answers by distinct answer set, so propagation differences stand out. */
export function propagationGroups(rows: ProbeRow[]): { answer: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.state !== 'ok') continue;
    const key = row.summary.split(', ').sort().join(', ');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].map(([answer, count]) => ({ answer, count })).sort((a, b) => b.count - a.count);
}

/* ------------------------------ RIPEstat ------------------------------ */

const ripe = (endpoint: string, params: Record<string, string>) =>
  fetchJSON<any>(`https://stat.ripe.net/data/${endpoint}/data.json?${new URLSearchParams({ ...params, sourceapp: 'netscope' })}`, {
    timeout: 15000,
  }).then((body) => body?.data ?? {});

export type RpkiStatus = 'valid' | 'invalid' | 'unknown' | 'error';

export type PrefixIntel = {
  kind: 'prefix';
  query: string;
  prefix: string;
  announced: boolean;
  origins: { asn: number; holder: string; rpki: RpkiStatus; roas: string[] }[];
  block: string;
  visibility: { v4: string; v6: string };
  firstSeen: string;
};

export type AsnIntel = {
  kind: 'asn';
  asn: number;
  holder: string;
  announced: boolean;
  prefixes: { v4: string[]; v6: string[] };
  neighbours: { upstream: number; downstream: number; uncertain: number; top: { asn: number; type: string; power: number }[] };
};

function rpkiStatus(raw: string): RpkiStatus {
  if (raw === 'valid') return 'valid';
  if (raw?.startsWith('invalid')) return 'invalid';
  if (raw === 'unknown' || raw === 'not-found') return 'unknown';
  return 'error';
}

export function parseAsn(input: string): number | null {
  const match = /^\s*(?:as)?(\d{1,10})\s*$/i.exec(input);
  if (!match) return null;
  const value = Number(match[1]);
  return value > 0 && value < 2 ** 32 ? value : null;
}

export async function routingIntel(input: string): Promise<PrefixIntel | AsnIntel> {
  const query = input.trim();
  const asn = parseAsn(query);
  if (asn !== null) {
    const [overview, announced, neighbours] = await Promise.all([
      ripe('as-overview', { resource: `AS${asn}` }),
      ripe('announced-prefixes', { resource: `AS${asn}` }).catch(() => ({ prefixes: [] })),
      ripe('asn-neighbours', { resource: `AS${asn}` }).catch(() => ({ neighbours: [] })),
    ]);
    const prefixes: string[] = (announced.prefixes ?? []).map((entry: any) => String(entry.prefix));
    const list: any[] = neighbours.neighbours ?? [];
    return {
      kind: 'asn',
      asn,
      holder: overview.holder ?? '',
      announced: Boolean(overview.announced),
      prefixes: { v4: prefixes.filter((prefix) => !prefix.includes(':')), v6: prefixes.filter((prefix) => prefix.includes(':')) },
      neighbours: {
        upstream: list.filter((entry) => entry.type === 'left').length,
        downstream: list.filter((entry) => entry.type === 'right').length,
        uncertain: list.filter((entry) => entry.type === 'uncertain').length,
        top: list
          .slice()
          .sort((a, b) => (b.power ?? 0) - (a.power ?? 0))
          .slice(0, 10)
          .map((entry) => ({ asn: entry.asn, type: entry.type, power: entry.power ?? 0 })),
      },
    };
  }

  const ip = query.split('/')[0];
  if (!isIPv4(ip) && !parseIPv6(ip)) throw new ApiError('Enter an IP address, a prefix or an AS number (e.g. AS13335).', 'invalid_input');
  const [overview, status] = await Promise.all([
    ripe('prefix-overview', { resource: query }),
    ripe('routing-status', { resource: query }).catch(() => ({})),
  ]);
  const prefix: string = overview.resource ?? query;
  const asns: any[] = overview.asns ?? [];
  const origins = await Promise.all(
    asns.map(async (entry) => {
      try {
        const rpki = await ripe('rpki-validation', { resource: `AS${entry.asn}`, prefix });
        return {
          asn: Number(entry.asn),
          holder: String(entry.holder ?? ''),
          rpki: rpkiStatus(String(rpki.status ?? '')),
          roas: (rpki.validating_roas ?? []).map((roa: any) => `AS${roa.origin} ${roa.prefix} max /${roa.max_length} (${roa.validity})`),
        };
      } catch {
        return { asn: Number(entry.asn), holder: String(entry.holder ?? ''), rpki: 'error' as const, roas: [] };
      }
    }),
  );
  const seen = (family: any) => (family && family.total_ris_peers ? `${family.ris_peers_seeing}/${family.total_ris_peers}` : '—');
  return {
    kind: 'prefix',
    query,
    prefix,
    announced: Boolean(overview.announced),
    origins,
    block: [overview.block?.resource, overview.block?.desc || overview.block?.name].filter(Boolean).join(' · '),
    visibility: { v4: seen(status.visibility?.v4), v6: seen(status.visibility?.v6) },
    firstSeen: status.first_seen?.time ?? '',
  };
}

/* -------------------------------- DNSBL -------------------------------- */

export const IP_BLOCKLISTS: { zone: string; name: string }[] = [
  { zone: 'zen.spamhaus.org', name: 'Spamhaus ZEN' },
  { zone: 'b.barracudacentral.org', name: 'Barracuda' },
  { zone: 'bl.spamcop.net', name: 'SpamCop' },
  { zone: 'psbl.surriel.com', name: 'PSBL' },
  { zone: 'dnsbl-1.uceprotect.net', name: 'UCEPROTECT L1' },
  { zone: 'dnsbl-2.uceprotect.net', name: 'UCEPROTECT L2' },
  { zone: 'bl.mailspike.net', name: 'Mailspike' },
  { zone: 'dnsbl.dronebl.org', name: 'DroneBL' },
  { zone: 'ix.dnsbl.manitu.net', name: 'NiX Spam' },
  { zone: 'all.s5h.net', name: 's5h' },
  { zone: 'db.wpbl.info', name: 'WPBL' },
  { zone: 'bl.0spam.org', name: '0spam' },
  { zone: 'spam.dnsbl.anonmails.de', name: 'Anonmails' },
  { zone: 'dnsbl.spfbl.net', name: 'SPFBL' },
  { zone: 'truncate.gbudb.net', name: 'GBUdb Truncate' },
  { zone: 'rbl.interserver.net', name: 'InterServer' },
];

export const DOMAIN_BLOCKLISTS: { zone: string; name: string }[] = [
  { zone: 'dbl.spamhaus.org', name: 'Spamhaus DBL' },
  { zone: 'multi.surbl.org', name: 'SURBL' },
  { zone: 'multi.uribl.com', name: 'URIBL' },
  { zone: 'dbl.nordspam.com', name: 'NordSpam DBL' },
  { zone: 'uribl.spameatingmonkey.net', name: 'SEM URIBL' },
];

export type BlocklistResult = { zone: string; name: string; state: 'listed' | 'clean' | 'refused' | 'error'; codes: string[]; reason: string };

/** Reverse an IPv4 or IPv6 address into DNSBL query form. */
export function dnsblName(target: string): string | null {
  if (isIPv4(target)) return target.split('.').reverse().join('.');
  const groups = parseIPv6(target);
  if (!groups) return null;
  return groups
    .map((group) => group.toString(16).padStart(4, '0'))
    .join('')
    .split('')
    .reverse()
    .join('.');
}

/** Interpret return codes; public resolvers are refused by some lists (127.255.255.x, URIBL's 127.0.0.1). */
export function classifyListing(zone: string, codes: string[]): BlocklistResult['state'] {
  if (codes.length === 0) return 'clean';
  if (codes.some((code) => code.startsWith('127.255.255.'))) return 'refused';
  if (zone === 'multi.uribl.com' && codes.includes('127.0.0.1')) return 'refused';
  if (codes.every((code) => code.startsWith('127.'))) return 'listed';
  return 'refused';
}

export async function checkBlocklists(rawTarget: string): Promise<{ target: string; kind: 'ip' | 'domain'; results: BlocklistResult[] }> {
  const target = rawTarget.trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '').replace(/\.$/, '').toLowerCase();
  const reversed = dnsblName(target);
  const kind = reversed ? 'ip' : 'domain';
  if (!reversed && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(target)) throw new ApiError('Enter an IP address or a domain.', 'invalid_input');
  const lists = kind === 'ip' ? IP_BLOCKLISTS : DOMAIN_BLOCKLISTS;
  const results = await Promise.all(
    lists.map(async ({ zone, name }): Promise<BlocklistResult> => {
      const query = `${reversed ?? target}.${zone}`;
      try {
        const answer = await dohQuery(query, 'A', 'google');
        const codes = answer.answers.filter((record) => record.typeName === 'A').map((record) => record.data);
        const state = answer.status === 3 ? 'clean' : classifyListing(zone, codes);
        let reason = '';
        if (state === 'listed') {
          const txt = await dohQuery(query, 'TXT', 'google').catch(() => null);
          reason = txt?.answers.map((record) => record.data.replace(/^"|"$/g, '')).join(' ') ?? '';
        }
        return { zone, name, state, codes, reason };
      } catch (error) {
        return { zone, name, state: 'error', codes: [], reason: (error as Error).message };
      }
    }),
  );
  return { target, kind, results };
}
