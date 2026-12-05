/**
 * Network intelligence helpers: API wrappers for the HTTP debugger, global
 * probes and MAC vendors; RIPEstat routing data; DNSBL checks over DoH.
 */

import type {
  HttpDebugResponse,
  MacVendorResponse,
  ProbeKind,
  ProbeNode,
  ProbeResultResponse,
  ProbeStartResponse,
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

export async function startProbe(kind: ProbeKind, host: string): Promise<ProbeStartResponse> {
  return requireOk(await fetchJSON(apiUrl(`/api/probe?type=${kind}&host=${encodeURIComponent(host)}`), { timeout: 20000 }));
}

export async function probeResult(id: string): Promise<ProbeResultResponse> {
  return requireOk(await fetchJSON(apiUrl(`/api/probe/result?id=${encodeURIComponent(id)}`), { timeout: 15000 }));
}

/* --------------------------- probe summaries --------------------------- */

export type ProbeRow = {
  node: ProbeNode;
  state: 'pending' | 'ok' | 'fail';
  ms: number | null;
  summary: string;
  detail: string;
};

const ms = (seconds: unknown) => (typeof seconds === 'number' ? Math.round(seconds * 1000) : null);

/** Turn check-host's raw per-node result into one row per node. */
export function summarizeProbe(kind: ProbeKind, nodes: ProbeNode[], results: Record<string, unknown>): ProbeRow[] {
  return nodes.map((node) => {
    const raw = results[node.id];
    if (raw === null || raw === undefined) return { node, state: 'pending', ms: null, summary: '', detail: '' };
    const list = raw as any[];
    if (kind === 'ping') {
      const attempts: any[] = Array.isArray(list?.[0]) ? list[0] : [];
      if (attempts.length === 0 || attempts[0] === null) return { node, state: 'fail', ms: null, summary: 'Could not resolve', detail: '' };
      const ok = attempts.filter((attempt) => Array.isArray(attempt) && attempt[0] === 'OK').map((attempt) => ms(attempt[1]) ?? 0);
      const ip = attempts.find((attempt) => Array.isArray(attempt) && attempt[2])?.[2] ?? '';
      if (ok.length === 0) return { node, state: 'fail', ms: null, summary: 'Timeout', detail: ip };
      const avg = Math.round(ok.reduce((sum, value) => sum + value, 0) / ok.length);
      return { node, state: 'ok', ms: avg, summary: `${ok.length}/${attempts.length} replies`, detail: ip };
    }
    if (kind === 'http') {
      const entry: any[] = Array.isArray(list?.[0]) ? list[0] : [];
      const success = entry[0] === 1;
      return {
        node,
        state: success ? 'ok' : 'fail',
        ms: ms(entry[1]),
        summary: [entry[3], entry[2]].filter(Boolean).join(' ') || 'Failed',
        detail: entry[4] ?? '',
      };
    }
    if (kind === 'tcp') {
      const entry = list?.[0] ?? {};
      if (entry.error) return { node, state: 'fail', ms: null, summary: String(entry.error), detail: '' };
      return { node, state: 'ok', ms: ms(entry.time), summary: 'Connected', detail: entry.address ?? '' };
    }
    const entry = list?.[0] ?? {};
    const addresses = [...(entry.A ?? []), ...(entry.AAAA ?? [])];
    if (addresses.length === 0) return { node, state: 'fail', ms: null, summary: 'No answer', detail: '' };
    return { node, state: 'ok', ms: null, summary: addresses.join(', '), detail: entry.TTL != null ? `TTL ${entry.TTL}` : '' };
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
