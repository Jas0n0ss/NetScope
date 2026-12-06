import { useState, type FormEvent, type ReactNode } from 'react';
import type { CtLogResponse, HttpDebugResponse, TlsResult } from '../../../shared/api';
import { isTlsDetails } from '../../../shared/api';
import { Badge, Busy, ErrorState, Panel } from '../../components/ui';
import { rdapLookup } from '../../lib/net';
import { checkBlocklists, ctLog, httpDebug, routingIntel, tlsLookup, type AsnIntel, type BlocklistResult, type PrefixIntel } from '../../lib/intel';
import type { RdapResult } from '../../lib/types';
import { cn } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { OutputBox, Segmented, TextArea, ValueList, type ValueRow } from './common';

function useRunner<T>() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<T | null>(null);
  async function run(task: () => Promise<T>) {
    setLoading(true);
    setError(null);
    try {
      setData(await task());
    } catch (cause) {
      setData(null);
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  }
  return { loading, error, data, run };
}

function QueryForm({
  value,
  onChange,
  onSubmit,
  loading,
  placeholder,
  samples,
  disabled = false,
  extra,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  loading: boolean;
  placeholder: string;
  samples: string[];
  disabled?: boolean;
  extra?: ReactNode;
}) {
  const t = useT();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (value.trim()) onSubmit();
  };
  return (
    <form onSubmit={submit}>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <input className="input text-[14px]" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} spellCheck={false} />
        <button type="submit" className="btn btn-primary" disabled={loading || disabled}>
          {loading ? t('Checking') : t('Check')}
        </button>
      </div>
      {extra}
      <div className="mt-2 flex flex-wrap gap-2">
        {samples.map((sample) => (
          <button key={sample} type="button" className="chip" onClick={() => onChange(sample)}>
            {sample}
          </button>
        ))}
      </div>
    </form>
  );
}

function ApiNeeded({ apiOnline }: { apiOnline: boolean }) {
  const t = useT();
  if (apiOnline) return null;
  return (
    <div className="mb-3">
      <ErrorState message={t('Inspector API required')} hint={t('This check runs on the NetScope API. It is unavailable right now.')} />
    </div>
  );
}

const daysUntil = (iso: string) => Math.round((new Date(iso).getTime() - Date.now()) / 86400000);
const day = (iso: string) => (iso ? iso.slice(0, 10) : '');

/* --------------------------------- WHOIS -------------------------------- */

export function WhoisTool() {
  const t = useT();
  const [query, setQuery] = useState('example.com');
  const { loading, error, data, run } = useRunner<RdapResult>();
  const lookup = () => {
    const value = query.trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '');
    const isIp = /^[\d.]+$/.test(value) || value.includes(':');
    return run(() => rdapLookup(isIp ? 'ip' : 'domain', value));
  };
  const expiry = data?.events.expiration;
  const days = expiry ? daysUntil(expiry) : null;
  const rows: ValueRow[] = data
    ? data.kind === 'domain'
      ? [
          { label: 'Domain', value: data.name },
          { label: 'Registrar', value: data.registrar },
          { label: 'Registered', value: day(data.events.registration ?? '') },
          { label: 'Last changed', value: day(data.events['last changed'] ?? '') },
          { label: 'Expires', value: expiry ? `${day(expiry)} (${t('{n} days', { n: days ?? 0 })})` : '', tone: days === null ? undefined : days < 0 ? 'bad' : days < 30 ? 'warn' : 'good' },
          { label: 'Status', value: data.statuses.join(', ') },
          { label: 'Nameservers', value: data.nameservers.join(', ').toLowerCase() },
          { label: 'DNSSEC', value: data.dnssec ? t(data.dnssec) : '' },
          { label: 'Abuse contact', value: data.abuseEmail },
        ]
      : [
          { label: 'Network', value: data.name },
          { label: 'Range', value: data.range },
          { label: 'Handle', value: data.handle },
          { label: 'Organisation', value: data.registrar },
          { label: 'Country', value: data.country },
          { label: 'Type', value: data.type },
          { label: 'Registered', value: day(data.events.registration ?? '') },
          { label: 'Abuse contact', value: data.abuseEmail },
        ]
    : [];
  return (
    <Panel label="whois / rdap" title="Registration lookup">
      <QueryForm value={query} onChange={setQuery} onSubmit={lookup} loading={loading} placeholder="example.com · 8.8.8.8" samples={['github.com', 'baidu.com', 'example.cn', '1.1.1.1']} />
      <p className="mt-2 text-[11px] text-muted">{t('RDAP is the registries’ structured successor to WHOIS, queried through rdap.org.')}</p>
      <div className="mt-3">
        {loading && <Busy />}
        {error && <ErrorState message={t(error)} hint={t('Some ccTLDs (for example .cn) do not run an RDAP server yet.')} />}
        {data && (
          <div className="space-y-2">
            {days !== null && <Badge tone={days < 0 ? 'bad' : days < 30 ? 'warn' : 'good'}>{days < 0 ? t('Expired {n} days ago', { n: -days }) : t('Expires in {n} days', { n: days })}</Badge>}
            <ValueList rows={rows} />
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ------------------------------ SSL and CT ------------------------------ */

export function SslTool({ apiOnline }: { apiOnline: boolean }) {
  const t = useT();
  const [host, setHost] = useState('github.com');
  const cert = useRunner<{ tls: TlsResult }>();
  const ct = useRunner<CtLogResponse>();
  const check = () => {
    const value = host.trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '');
    const [name, port] = value.split(':');
    void cert.run(() => tlsLookup(name, Number(port) || 443));
    void ct.run(() => ctLog(name.replace(/^\*\./, '')));
  };
  const tls = cert.data?.tls;
  return (
    <div className="space-y-3">
      <Panel label="ssl certificate" title="Certificate and transparency log">
        <ApiNeeded apiOnline={apiOnline} />
        <QueryForm value={host} onChange={setHost} onSubmit={check} loading={cert.loading || ct.loading} disabled={!apiOnline} placeholder="example.com[:port]" samples={['github.com', 'cloudflare.com', 'qq.com']} />
        <div className="mt-3">
          {cert.loading && <Busy />}
          {cert.error && <ErrorState message={t(cert.error)} />}
          {tls && !isTlsDetails(tls) && <ErrorState message={t(tls.error)} />}
          {tls && isTlsDetails(tls) && (
            <div className="space-y-2">
              <Badge tone={tls.days_remaining < 0 ? 'bad' : tls.days_remaining < 21 ? 'warn' : 'good'}>
                {tls.days_remaining < 0 ? t('Expired {n} days ago', { n: -tls.days_remaining }) : t('Valid for {n} more days', { n: tls.days_remaining })}
              </Badge>
              <ValueList
                rows={[
                  { label: 'Subject', value: tls.subject },
                  { label: 'Issuer', value: tls.issuer },
                  { label: 'Valid from', value: tls.valid_from },
                  { label: 'Valid until', value: tls.valid_to },
                  { label: 'Names (SAN)', value: tls.sans.join(', ') },
                  { label: 'Serial', value: tls.serial },
                  { label: 'SHA-256 fingerprint', value: tls.fingerprint_sha256 },
                  { label: 'Source', value: tls.source, copy: false },
                ]}
              />
            </div>
          )}
        </div>
      </Panel>
      {(ct.loading || ct.error || ct.data) && (
        <Panel label="certificate transparency" title={ct.data ? t('{n} valid certificates logged', { n: ct.data.total }) : 'Certificate Transparency'} flush>
          {ct.loading && (
            <div className="p-4">
              <Busy />
            </div>
          )}
          {ct.error && (
            <div className="p-4">
              <ErrorState message={t(ct.error)} hint={t('Certificate Transparency sources can be slow; try again in a minute.')} />
            </div>
          )}
          {ct.data && (
            <>
              <div className="flex flex-wrap gap-2 border-b border-line px-4 py-3">
                {Object.entries(ct.data.issuers).map(([issuer, count]) => (
                  <Badge key={issuer} tone="info">{`${issuer} · ${count}`}</Badge>
                ))}
              </div>
              <div className="max-h-[420px] overflow-auto" tabIndex={0}>
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="sticky top-0 bg-panel text-dim">
                    <tr>
                      <th className="px-4 py-2 font-normal">{t('Issued')}</th>
                      <th className="px-2 py-2 font-normal">{t('Expires')}</th>
                      <th className="px-2 py-2 font-normal">{t('Issuer')}</th>
                      <th className="px-2 py-2 font-normal">{t('Names')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ct.data.entries.map((entry) => (
                      <tr key={entry.id} className="border-t border-line align-top">
                        <td className="whitespace-nowrap px-4 py-1.5">{day(entry.not_before)}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">{day(entry.not_after)}</td>
                        <td className="px-2 py-1.5">{entry.issuer}</td>
                        <td className="break-all px-2 py-1.5 text-muted">
                          <a className="hover:text-acid" href={`https://crt.sh/?q=${encodeURIComponent(entry.common_name || ct.data?.domain || '')}`} target="_blank" rel="noreferrer">
                            {entry.names.join(', ')}
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Panel>
      )}
    </div>
  );
}

/* ----------------------------- HTTP debugger ---------------------------- */

const UAS = [
  { id: 'netscope', label: 'NetScope' },
  { id: 'chrome', label: 'Chrome' },
  { id: 'iphone', label: 'iPhone' },
  { id: 'googlebot', label: 'Googlebot' },
  { id: 'curl', label: 'curl' },
];

export function HttpTool({ apiOnline }: { apiOnline: boolean }) {
  const t = useT();
  const [url, setUrl] = useState('http://github.com');
  const [method, setMethod] = useState<'GET' | 'HEAD' | 'OPTIONS'>('GET');
  const [ua, setUa] = useState('netscope');
  const [headers, setHeaders] = useState('');
  const [follow, setFollow] = useState(true);
  const { loading, error, data, run } = useRunner<HttpDebugResponse>();
  const curl = data
    ? `curl -sS -o /dev/null -D - ${follow ? '-L ' : ''}-X ${method} -A '${data.user_agent}' ${headers
        .split('\n')
        .filter((line) => line.includes(':'))
        .map((line) => `-H '${line.trim()}' `)
        .join('')}'${url}'`
    : '';
  return (
    <div className="space-y-3">
      <Panel label="http debugger" title="Request, redirects and headers">
        <ApiNeeded apiOnline={apiOnline} />
        <QueryForm
          value={url}
          onChange={setUrl}
          onSubmit={() => run(() => httpDebug({ url, method, ua, headers, follow }))}
          loading={loading}
          disabled={!apiOnline}
          placeholder="https://example.com/path"
          samples={['http://github.com', 'https://www.baidu.com', 'https://httpbin.org/status/418']}
          extra={
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <Segmented value={method} options={[{ id: 'GET', label: 'GET' }, { id: 'HEAD', label: 'HEAD' }, { id: 'OPTIONS', label: 'OPTIONS' }]} onChange={setMethod} />
                <Segmented value={ua} options={UAS} onChange={setUa} />
                <label className="flex items-center gap-1.5 text-[12px] text-muted">
                  <input type="checkbox" checked={follow} onChange={(event) => setFollow(event.target.checked)} />
                  {t('Follow redirects')}
                </label>
              </div>
              <TextArea value={headers} onChange={setHeaders} rows={2} label="Extra request headers" placeholder="Accept-Language: zh-CN (one header per line)" />
            </div>
          }
        />
      </Panel>
      {loading && <Busy />}
      {error && <ErrorState message={t(error)} />}
      {data && (
        <>
          {data.hops.map((hop, index) => (
            <Panel
              key={`${hop.url}-${index}`}
              label={t('hop {n}', { n: index + 1 })}
              title={<span className="font-mono text-[12px]">{hop.url}</span>}
              meta={
                <span className="flex items-center gap-2">
                  <Badge tone={hop.status < 300 ? 'good' : hop.status < 400 ? 'info' : 'bad'}>{`${hop.status} ${hop.status_text}`}</Badge>
                  <span className="font-mono text-[11px] text-dim">
                    {t('TTFB {n} ms', { n: hop.ttfb_ms })}
                    {hop.total_ms !== undefined ? ` · ${t('total {n} ms', { n: hop.total_ms })}` : ''}
                  </span>
                </span>
              }
              flush
            >
              {hop.location && <p className="border-b border-line px-4 py-2 font-mono text-[11px] text-sky">→ {hop.location}</p>}
              <div className="max-h-[320px] overflow-auto px-4 py-2" tabIndex={0}>
                {hop.headers.map(([name, value], headerIndex) => (
                  <div key={`${name}-${headerIndex}`} className="grid grid-cols-[minmax(120px,200px)_1fr] gap-3 py-0.5 font-mono text-[11px]">
                    <span className={cn('text-muted', /^(strict-transport|content-security|x-frame|x-content-type|referrer-policy|permissions-policy)/.test(name) && 'text-acid')}>{name}</span>
                    <span className="break-all text-ink">{value}</span>
                  </div>
                ))}
              </div>
            </Panel>
          ))}
          {method !== 'HEAD' && (
            <OutputBox label={data.body_binary ? t('Body: {n} bytes of binary data', { n: data.body_preview_bytes }) : t('Body preview (first {n} bytes)', { n: data.body_preview_bytes })} value={data.body_preview} />
          )}
          <OutputBox label="Same request with curl" value={curl} />
        </>
      )}
    </div>
  );
}

/* ---------------------------- ASN / BGP / RPKI ---------------------------- */

const RPKI_TONE = { valid: 'good', invalid: 'bad', unknown: 'warn', error: 'mute' } as const;

export function AsnTool() {
  const t = useT();
  const [query, setQuery] = useState('1.1.1.1');
  const { loading, error, data, run } = useRunner<PrefixIntel | AsnIntel>();
  return (
    <Panel label="asn / bgp / rpki" title="Routing intelligence">
      <QueryForm value={query} onChange={setQuery} onSubmit={() => run(() => routingIntel(query))} loading={loading} placeholder="8.8.8.8 · 2606:4700::/32 · AS13335" samples={['1.1.1.1', '114.114.114.114', 'AS4134', 'AS13335']} />
      <p className="mt-2 text-[11px] text-muted">{t('Live BGP and RPKI data from RIPEstat (RIS route collectors).')}</p>
      <div className="mt-3">
        {loading && <Busy />}
        {error && <ErrorState message={t(error)} />}
        {data?.kind === 'prefix' && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Badge tone={data.announced ? 'good' : 'warn'}>{data.announced ? 'Announced in BGP' : 'Not announced'}</Badge>
              {data.origins.map((origin) => (
                <Badge key={origin.asn} tone={RPKI_TONE[origin.rpki]}>{`AS${origin.asn} · RPKI ${t(origin.rpki)}`}</Badge>
              ))}
            </div>
            <ValueList
              rows={[
                { label: 'Announced prefix', value: data.prefix },
                ...data.origins.map((origin) => ({ label: 'Origin AS', value: `AS${origin.asn} ${origin.holder}` })),
                { label: 'Allocation', value: data.block },
                { label: 'RIS visibility (IPv4)', value: data.visibility.v4, copy: false },
                { label: 'RIS visibility (IPv6)', value: data.visibility.v6, copy: false },
                { label: 'First seen', value: day(data.firstSeen), copy: false },
                ...data.origins.flatMap((origin) => origin.roas.map((roa) => ({ label: 'ROA', value: roa }))),
              ]}
            />
          </div>
        )}
        {data?.kind === 'asn' && (
          <div className="space-y-2">
            <Badge tone={data.announced ? 'good' : 'warn'}>{data.announced ? 'Announcing prefixes' : 'Not announcing'}</Badge>
            <ValueList
              rows={[
                { label: 'AS number', value: `AS${data.asn}` },
                { label: 'Holder', value: data.holder },
                { label: 'IPv4 prefixes', value: String(data.prefixes.v4.length), copy: false },
                { label: 'IPv6 prefixes', value: String(data.prefixes.v6.length), copy: false },
                { label: 'Upstream neighbours', value: String(data.neighbours.upstream), copy: false },
                { label: 'Downstream neighbours', value: String(data.neighbours.downstream), copy: false },
                { label: 'Top neighbours', value: data.neighbours.top.map((entry) => `AS${entry.asn}`).join(', '), copy: false },
              ]}
            />
            <OutputBox label="Announced prefixes" value={[...data.prefixes.v4, ...data.prefixes.v6].join('\n')} />
          </div>
        )}
      </div>
    </Panel>
  );
}

/* --------------------------------- DNSBL -------------------------------- */

const STATE_TONE = { listed: 'bad', clean: 'good', refused: 'mute', error: 'mute' } as const;

export function DnsblTool() {
  const t = useT();
  const [query, setQuery] = useState('127.0.0.2');
  const { loading, error, data, run } = useRunner<{ target: string; kind: 'ip' | 'domain'; results: BlocklistResult[] }>();
  const listed = data?.results.filter((result) => result.state === 'listed').length ?? 0;
  return (
    <Panel label="dnsbl" title="Blocklist check">
      <QueryForm value={query} onChange={setQuery} onSubmit={() => run(() => checkBlocklists(query))} loading={loading} placeholder="203.0.113.7 · example.com" samples={['127.0.0.2', '8.8.8.8', 'example.com']} />
      <p className="mt-2 text-[11px] text-muted">{t('127.0.0.2 is the standard test entry that every list reports as listed.')}</p>
      <div className="mt-3">
        {loading && <Busy />}
        {error && <ErrorState message={t(error)} />}
        {data && (
          <div className="space-y-2">
            <Badge tone={listed ? 'bad' : 'good'}>{listed ? t('Listed on {n} of {total}', { n: listed, total: data.results.length }) : t('Not listed on {total} lists', { total: data.results.length })}</Badge>
            <div className="divide-y divide-line border border-line">
              {data.results.map((result) => (
                <div key={result.zone} className="flex flex-wrap items-center gap-3 bg-panel px-3.5 py-2">
                  <span className="w-40 text-[12px] text-ink">{result.name}</span>
                  <span className="hidden flex-1 font-mono text-[11.5px] text-dim sm:block">{result.zone}</span>
                  <span className="flex-1 font-mono text-[11.5px] text-muted sm:flex-none">{result.codes.join(', ')}</span>
                  <Badge tone={STATE_TONE[result.state]}>{result.state === 'refused' ? 'refused via public DNS' : result.state}</Badge>
                  {result.reason && <p className="w-full break-all text-[11px] text-muted">{result.reason}</p>}
                </div>
              ))}
            </div>
            <p className="text-[11px] text-dim">{t('Spamhaus and URIBL refuse queries that arrive through public resolvers; check those from your own mail server.')}</p>
          </div>
        )}
      </div>
    </Panel>
  );
}
