import { useMemo, useState } from 'react';
import { setRouteParams, useRouteParams } from '../lib/route';
import type { PortResponse } from '../../shared/api';
import {
  Activity,
  Ban,
  Binary,
  Braces,
  Clock,
  Cpu,
  FileSearch,
  Hash,
  KeyRound,
  ListTree,
  Lock,
  MailCheck,
  Route as RouteIcon,
  Send,
  Smartphone,
  Calculator,
  Copy,
  Link2,
  Network,
  Plug,
  Radar,
  Play,
  RefreshCw,
} from 'lucide-react';
import { Badge, Busy, CopyButton, EmptyState, ErrorState, KVGrid, Panel, SectionTitle } from '../components/ui';
import { toast } from '../components/toast';
import { ipConvert, parseUrlInfo, subnetInfo, isIP, isIPv4 } from '../lib/tools';
import { checkPort } from '../lib/net';
import { cn, copyText, fmtMs } from '../lib/format';
import { useT, toolNote } from '../lib/i18n';
import { CidrTool, EncodeTool, HashTool, Ipv6Tool, JwtTool, MacTool, MailRecordTool, TimeTool, UaTool } from './tools/local';
import { AsnTool, DnsblTool, HttpTool, SslTool, WhoisTool } from './tools/network';

type ToolId =
  | 'subnet'
  | 'cidr'
  | 'convert'
  | 'ipv6'
  | 'url'
  | 'encode'
  | 'jwt'
  | 'time'
  | 'hash'
  | 'mac'
  | 'ua'
  | 'mailrec'
  | 'whois'
  | 'ssl'
  | 'http'
  | 'asn'
  | 'dnsbl'
  | 'port'
  | 'latency'
  | 'webrtc';

type ToolGroup = 'ip' | 'dev' | 'intel' | 'probe';

const TOOL_GROUPS: { id: ToolGroup; label: string }[] = [
  { id: 'ip', label: 'Addressing' },
  { id: 'dev', label: 'Encoding & dev' },
  { id: 'intel', label: 'Network intel' },
  { id: 'probe', label: 'Probes' },
];

const TOOLS: { id: ToolId; label: string; hint: string; icon: any; group: ToolGroup }[] = [
  { id: 'subnet', label: 'Subnet', hint: 'CIDR math', icon: Calculator, group: 'ip' },
  { id: 'cidr', label: 'CIDR merge', hint: 'aggregate & firewall export', icon: ListTree, group: 'ip' },
  { id: 'convert', label: 'Convert', hint: 'IPv4 / IPv6', icon: Binary, group: 'ip' },
  { id: 'ipv6', label: 'IPv6', hint: 'arpa, split, ULA', icon: Network, group: 'ip' },
  { id: 'mac', label: 'MAC address', hint: 'vendor & EUI-64', icon: Cpu, group: 'ip' },
  { id: 'encode', label: 'Encode', hint: 'Base64, URL, hex', icon: Braces, group: 'dev' },
  { id: 'jwt', label: 'JWT', hint: 'decode & verify', icon: KeyRound, group: 'dev' },
  { id: 'time', label: 'Timestamp', hint: 'Unix ⇄ date', icon: Clock, group: 'dev' },
  { id: 'hash', label: 'Hash', hint: 'MD5, SHA, HMAC', icon: Hash, group: 'dev' },
  { id: 'url', label: 'URL anatomy', hint: 'parse & flags', icon: Link2, group: 'dev' },
  { id: 'ua', label: 'User-Agent', hint: 'parse & bot check', icon: Smartphone, group: 'dev' },
  { id: 'mailrec', label: 'SPF / DMARC', hint: 'record builder', icon: MailCheck, group: 'dev' },
  { id: 'whois', label: 'WHOIS', hint: 'RDAP & expiry', icon: FileSearch, group: 'intel' },
  { id: 'ssl', label: 'SSL certificate', hint: 'cert & CT log', icon: Lock, group: 'intel' },
  { id: 'http', label: 'HTTP debugger', hint: 'headers & redirects', icon: Send, group: 'intel' },
  { id: 'asn', label: 'ASN / BGP', hint: 'routing & RPKI', icon: RouteIcon, group: 'intel' },
  { id: 'dnsbl', label: 'Blocklists', hint: 'DNSBL check', icon: Ban, group: 'intel' },
  { id: 'port', label: 'Port check', hint: 'TCP reachability', icon: Plug, group: 'probe' },
  { id: 'latency', label: 'Latency', hint: 'origin probe', icon: Activity, group: 'probe' },
  { id: 'webrtc', label: 'WebRTC', hint: 'ICE leak check', icon: Radar, group: 'probe' },
];


function BitRuler({ version, prefix, hostBits }: { version: 4 | 6; prefix: number; hostBits: number }) {
  const total = version === 4 ? 32 : 128;
  const bits = Array.from({ length: total }, (_, index) => index < total - hostBits);
  const singleRow = version === 4;
  return (
    <div className={cn('flex gap-[2px] border border-line bg-inset p-2', singleRow ? 'flex-nowrap' : 'flex-wrap')}>
      {bits.map((isNetwork, index) => (
        <span
          key={index}
          title={`bit ${index + 1}`}
          className={cn(
            'h-3',
            singleRow ? 'min-w-0 flex-1' : 'flex-1 basis-[8px]',
            isNetwork ? 'bg-acid/70' : 'bg-line',
            index === total - hostBits - 1 && 'outline outline-1 outline-acid',
          )}
        />
      ))}
    </div>
  );
}

const RowList = ({ rows }: { rows: { label: string; value: string; mono?: boolean; emphasis?: boolean }[] }) => {
  const t = useT();
  return (
  // Phones: short values pair up two per row; long ones (IPv6, binary) take the full width.
  <div className="grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-1">
    {rows.map((row) => (
      <div
        key={row.label}
        className={cn(
          'flex flex-col gap-1 bg-panel px-3.5 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-5',
          String(row.value).length > 18 && 'col-span-2 sm:col-span-1',
        )}
      >
        <span className="label shrink-0">{t(row.label)}</span>
        <span
          className={cn(
            'break-all text-left font-mono text-[11.5px] text-ink sm:text-right',
            row.emphasis && 'text-acid',
          )}
        >
          {t(row.value)}
        </span>
      </div>
    ))}
  </div>
);
};

export function Tools({ apiOnline }: { apiOnline: boolean }) {
  const t = useT();
  const [tool, setTool] = useState<ToolId>('subnet');

  const [subnetInput, setSubnetInput] = useState('192.168.1.10/24');
  const [convertInput, setConvertInput] = useState('8.8.8.8');
  const [urlInput, setUrlInput] = useState('https://example.com/path?utm_source=docs&id=42#top');

  const subnet = useMemo(() => subnetInfo(subnetInput), [subnetInput]);
  const convert = useMemo(() => ipConvert(convertInput), [convertInput]);
  const url = useMemo(() => parseUrlInfo(urlInput), [urlInput]);

  // #/tools?tool=subnet&q=10.0.0.0/8 opens a tool with its input pre-filled.
  useRouteParams('tools', (params) => {
    const requested = params.get('tool') as ToolId | null;
    if (requested && TOOLS.some((entry) => entry.id === requested)) setTool(requested);
    const q = params.get('q');
    if (q && (requested === 'subnet' || !requested)) setSubnetInput(q);
    if (q && requested === 'convert') setConvertInput(q);
    if (q && requested === 'url') setUrlInput(q);
  });

  function selectTool(id: ToolId) {
    setTool(id);
    setRouteParams('tools', { tool: id === 'subnet' ? null : id });
  }

  const [samples, setSamples] = useState<number[]>([]);
  const [probing, setProbing] = useState(false);

  const [ice, setIce] = useState<{ address: string; port: string; type: string; protocol: string; host: string }[]>([]);
  const [iceRunning, setIceRunning] = useState(false);

  const [portHost, setPortHost] = useState('example.com');
  const [portNumber, setPortNumber] = useState('443');
  const [portLoading, setPortLoading] = useState(false);
  const [portResult, setPortResult] = useState<PortResponse | null>(null);
  const [portError, setPortError] = useState<string | null>(null);

  async function runLatency() {
    setProbing(true);
    const target = new URL(`favicon.svg?ping=${Date.now()}`, window.location.href).href;
    const values: number[] = [];
    for (let index = 0; index < 6; index += 1) {
      const started = performance.now();
      try {
        await fetch(`${target}&i=${index}`, { cache: 'no-store', credentials: 'omit' });
        values.push(Math.round(performance.now() - started));
      } catch {
        /* ignore */
      }
      setSamples([...values]);
      await new Promise((resolve) => window.setTimeout(resolve, 80));
    }
    setProbing(false);
  }

  async function runWebRTC() {
    setIceRunning(true);
    setIce([]);
    const connection = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    const found: { address: string; port: string; type: string; protocol: string; host: string }[] = [];
    connection.onicecandidate = (event) => {
      const candidate = event.candidate?.candidate;
      if (!candidate) return;
      const parts = candidate.split(' ');
      const typeIndex = parts.indexOf('typ');
      const type = typeIndex >= 0 ? parts[typeIndex + 1] : 'unknown';
      const protocol = parts[2]?.toLowerCase() || 'udp';
      const address = parts[4] || '';
      const port = parts[5] || '';
      if (!address) return;
      if (found.some((entry) => entry.address === address && entry.port === port)) return;
      found.push({ address, port, type, protocol, host: candidate });
      setIce([...found]);
    };
    try {
      connection.createDataChannel('probe');
      await connection.createOffer().then((offer) => connection.setLocalDescription(offer));
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
      await connection.setLocalDescription(connection.localDescription!).catch(() => {});
    } catch (error) {
      toast(t((error as Error).message || 'WebRTC probe failed'), 'bad');
    }
    connection.close();
    setIceRunning(false);
  }

  async function runPort() {
    setPortLoading(true);
    setPortError(null);
    try {
      setPortResult(await checkPort(portHost.trim(), Number(portNumber)));
    } catch (reason) {
      setPortError((reason as Error).message);
      setPortResult(null);
    } finally {
      setPortLoading(false);
    }
  }

  const classify = (address: string, type: string) => {
  // labels resolved through the dictionary at render time
    if (type === 'srflx' || type === 'relay') return { label: 'public / relay', tone: 'warn' as const };
    if (address.endsWith('.local') || address.startsWith('a1b2') || !isIP(address)) return { label: 'mDNS obfuscated', tone: 'good' as const };
    if (isIPv4(address) || address.includes(':')) return { label: 'local host', tone: 'info' as const };
    return { label: 'unknown', tone: 'mute' as const };
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        kicker="utilities"
        title="Network toolbox"
        right={<span className="text-[11px] uppercase tracking-[0.04em] text-dim font-semibold">{t('{n} instruments', { n: TOOLS.length })}</span>}
      />

      <div className="grid gap-3 lg:grid-cols-[210px_1fr]">
        <nav className="panel h-fit min-w-0 lg:sticky lg:top-[68px]">
                    {TOOL_GROUPS.map((group) => (
            <div key={group.id}>
              <p className="label border-t border-line px-3 pb-1.5 pt-2.5 lg:px-4">{t(group.label)}</p>
              <ul className="grid grid-cols-3 gap-px bg-line lg:flex lg:flex-col lg:gap-0 lg:bg-transparent">
                {TOOLS.filter((entry) => entry.group === group.id).map((entry) => {
              const Icon = entry.icon;
              const active = tool === entry.id;
              return (
                <li key={entry.id} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => selectTool(entry.id)}
                    aria-pressed={active}
                    className={cn(
                      'flex h-full w-full items-center gap-2.5 bg-panel px-2.5 py-2.5 text-left transition-colors lg:mx-2 lg:my-0.5 lg:w-[calc(100%-1rem)] lg:rounded-[10px] lg:px-3',
                      active
                        ? 'bg-acid/[0.12] text-acid'
                        : 'text-muted hover:bg-ink/[0.04] hover:text-ink lg:border-transparent',
                    )}
                  >
                    <Icon size={15} className={active ? 'text-acid' : 'text-dim'} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-medium lg:text-[13px]">{t(entry.label)}</span>
                      <span className="mt-0.5 hidden whitespace-nowrap text-[11px] text-dim lg:block">{t(entry.hint)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
              </ul>
            </div>
          ))}
          <div className="hidden border-t border-line px-4 py-3 lg:block">
            <p className="font-mono text-[11px] leading-relaxed text-dim">
              {t('No data leaves the browser except DNS queries and optional API calls.')}
            </p>
          </div>
        </nav>

        <div className="min-w-0">
          {tool === 'cidr' && <CidrTool />}
          {tool === 'ipv6' && <Ipv6Tool />}
          {tool === 'mac' && <MacTool apiOnline={apiOnline} />}
          {tool === 'encode' && <EncodeTool />}
          {tool === 'jwt' && <JwtTool />}
          {tool === 'time' && <TimeTool />}
          {tool === 'hash' && <HashTool />}
          {tool === 'ua' && <UaTool />}
          {tool === 'mailrec' && <MailRecordTool />}
          {tool === 'whois' && <WhoisTool />}
          {tool === 'ssl' && <SslTool apiOnline={apiOnline} />}
          {tool === 'http' && <HttpTool apiOnline={apiOnline} />}
          {tool === 'asn' && <AsnTool />}
          {tool === 'dnsbl' && <DnsblTool />}
          {tool === 'subnet' && (
            <Panel label="subnet calculator" title="CIDR analysis">
              <input
                className="input text-[14px]"
                value={subnetInput}
                onChange={(event) => setSubnetInput(event.target.value)}
                placeholder={t('10.0.0.0/8 or 2001:db8::/32')}
                spellCheck={false}
              />
              <div className="mt-3 flex flex-wrap gap-2">
                {['192.168.1.10/24', '10.0.0.0/8', '172.20.0.0/12', '2001:db8::/32'].map((value) => (
                  <button key={value} type="button" className="chip" onClick={() => setSubnetInput(value)}>
                    {value}
                  </button>
                ))}
              </div>

              {'error' in subnet ? (
                <div className="mt-3">
                  <ErrorState message={subnet.error ?? t('Invalid input')} />
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border border-line bg-inset px-4 py-3">
                    <div>
                      <p className="label">{t('summary')}</p>
                      <p className="mt-1 font-mono text-[18px] text-acid">{subnet.summary}</p>
                    </div>
                    <Badge tone="info">IPv{subnet.version}</Badge>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <p className="label">{t('prefix map')}</p>
                      <span className="text-[11px] uppercase tracking-[0.04em] text-dim font-semibold">
                        {t('network / host')}
                      </span>
                    </div>
                    <BitRuler version={subnet.version} prefix={0} hostBits={subnet.version === 4 ? 32 - Number(subnet.summary!.split('/')[1]) : 128 - Number(subnet.summary!.split('/')[1])} />
                    <p className="mt-1.5 font-mono text-[11px] text-dim">{toolNote(subnet.note ?? '', t)}</p>
                  </div>

                  <RowList rows={subnet.rows} />
                  <div className="flex justify-end">
                    <CopyButton value={JSON.stringify(subnet, null, 2)} label={t('Copy result')} />
                  </div>
                </div>
              )}
            </Panel>
          )}

          {tool === 'convert' && (
            <Panel label="ip converter" title="Base conversions">
              <input
                className="input text-[14px]"
                value={convertInput}
                onChange={(event) => setConvertInput(event.target.value)}
                placeholder={t('8.8.8.8 · 3232235777 · 0x08080808 · ::ffff:1.2.3.4')}
                spellCheck={false}
              />
              <div className="mt-3 flex flex-wrap gap-2">
                {['8.8.8.8', '3232235777', '0x7F000001', '::ffff:192.168.1.1', '2001:db8::1'].map((value) => (
                  <button key={value} type="button" className="chip" onClick={() => setConvertInput(value)}>
                    {value}
                  </button>
                ))}
              </div>

              {'error' in convert ? (
                <div className="mt-3">
                  <ErrorState message={convert.error ?? t('Invalid input')} />
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  <div className="flex items-center justify-between border border-line bg-inset px-4 py-3">
                    <div>
                      <p className="label">{t('resolved')}</p>
                      <p className="mt-1 break-all font-mono text-[16px] text-acid">{convert.title}</p>
                    </div>
                    <Badge tone="info">IPv{convert.version}</Badge>
                  </div>
                  <RowList rows={convert.rows} />
                  <div className="flex justify-end">
                    <CopyButton value={JSON.stringify(convert, null, 2)} label={t('Copy result')} />
                  </div>
                </div>
              )}
            </Panel>
          )}

          {tool === 'url' && (
            <Panel label="url anatomy" title="Component breakdown">
              <input
                className="input text-[13px]"
                value={urlInput}
                onChange={(event) => setUrlInput(event.target.value)}
                placeholder={t('https://example.com/path?a=1')}
                spellCheck={false}
              />
              {'error' in url ? (
                <div className="mt-3">
                  <ErrorState message={url.error ?? t('Invalid input')} />
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone={url.flags.https ? 'good' : 'bad'}>{url.flags.https ? t('https') : t('plain http')}</Badge>
                    {url.flags.credentials && <Badge tone="bad">{t('embedded credentials')}</Badge>}
                    {url.flags.punycode && <Badge tone="warn">{t('punycode host')}</Badge>}
                    {url.flags.ipHost && <Badge tone="warn">{t('raw ip host')}</Badge>}
                  </div>

                  <RowList rows={url.rows} />

                  {url.params.length > 0 && (
                    <div>
                      <p className="label mb-2">{t('query parameters · {n}', { n: url.params.length })}</p>
                      <div className="overflow-x-auto border border-line">
                        <table className="table">
                          <thead>
                            <tr>
                              <th className="w-1/3">{t('Key')}</th>
                              <th>{t('Value')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {url.params.map((param, index) => (
                              <tr key={`${param.key}-${index}`}>
                                <td className="font-mono text-[11px] text-acid/80">{param.key}</td>
                                <td className="break-all font-mono text-[11px] text-muted">{param.value || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {url.warnings.length > 0 && (
                    <div className="border border-amber/25 bg-amber/[0.05] p-3">
                      <p className="label mb-2 !text-amber">{t('flags')}</p>
                      <ul className="space-y-1.5">
                        {url.warnings.map((warning) => (
                          <li key={warning} className="flex items-start gap-2 text-[11px] leading-relaxed text-muted">
                            <span className="mt-1.5 h-1 w-1 shrink-0 bg-amber" />
                            {warning}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </Panel>
          )}

          {tool === 'latency' && (
            <Panel
              label="latency probe"
              title="Round trip to origin"
              actions={
                <button type="button" className="btn btn-ghost h-7 px-2 py-0 text-[11px]" onClick={runLatency} disabled={probing}>
                  <Play size={10} /> {probing ? t('Running') : t('Run')}
                </button>
              }
            >
              {samples.length === 0 ? (
                <EmptyState
                  title={t('no samples yet')}
                  body={t('Sends six cache-busted requests to this origin. Timing measures server + network round trip, not the whole internet.')}
                  icon={<Activity size={22} />}
                />
              ) : (
                <>
                  <div className="flex items-end justify-between">
                    <div>
                      <p className="font-mono text-[32px] leading-none text-ink">
                        {fmtMs(Math.round(samples.reduce((a, b) => a + b, 0) / samples.length))}
                      </p>
                      <p className="label mt-1.5">{t('average · {n} samples', { n: samples.length })}</p>
                    </div>
                    <Badge tone={Math.min(...samples) < 120 ? 'good' : 'warn'}>{t('min {n} ms', { n: Math.min(...samples) })}</Badge>
                  </div>

                  <div className="mt-4 space-y-1.5">
                    {samples.map((value, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <span className="w-8 font-mono text-[11px] text-dim">{String(index + 1).padStart(2, '0')}</span>
                        <div className="h-2 flex-1 bg-line">
                          <div
                            className="h-2 bg-acid/80"
                            style={{ width: `${Math.max(3, Math.min(100, (value / Math.max(...samples)) * 100))}%` }}
                          />
                        </div>
                        <span className="w-14 text-right font-mono text-[11px] tabular-nums text-muted">{value} ms</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </Panel>
          )}

          {tool === 'webrtc' && (
            <Panel
              label="webrtc leak"
              title="ICE candidates"
              actions={
                <button type="button" className="btn btn-ghost h-7 px-2 py-0 text-[11px]" onClick={runWebRTC} disabled={iceRunning}>
                  {iceRunning ? <RefreshCw size={10} className="animate-spin" /> : <Play size={10} />}
                  {iceRunning ? t('Gathering') : t('Scan')}
                </button>
              }
            >
              {iceRunning && <Busy label={t('Gathering ICE candidates via STUN')} />}
              {!iceRunning && ice.length === 0 && (
                <EmptyState
                  title={t('no candidates')}
                  body={t('Run a scan to see which addresses this browser can expose to a WebRTC peer. Modern browsers obfuscate local hosts with mDNS.')}
                  icon={<Radar size={22} />}
                />
              )}
              {ice.length > 0 && (
                <div className="overflow-x-auto border border-line">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{t('Type')}</th>
                        <th>{t('Address')}</th>
                        <th className="text-right">{t('Port')}</th>
                        <th>{t('Class')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ice.map((entry, index) => {
                        const badge = classify(entry.address, entry.type);
                        return (
                          <tr key={`${entry.address}-${index}`}>
                            <td className="text-[11px] uppercase text-muted tracking-[0.04em] font-semibold">{entry.type}</td>
                            <td className="break-all font-mono text-[11.5px] text-ink">{entry.address}</td>
                            <td className="text-right font-mono text-[11px] text-dim">{entry.port}</td>
                            <td>
                              <Badge tone={badge.tone}>{t(badge.label)}</Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {ice.length > 0 && (
                <p className="mt-3 text-[11px] leading-relaxed text-muted">
                  {t('Host candidates reveal a local address; server-reflexive and relay candidates reveal your public IP. Anything showing mDNS is already protected by the browser.')}
                </p>
              )}
            </Panel>
          )}

          {tool === 'port' && (
            <Panel label="port check" title="TCP reachability">
              {!apiOnline && (
                <div className="mb-3">
                  <ErrorState
                    message={t('Inspector API required')}
                    hint={t("TCP sockets can't be opened from a browser. Configure the NetScope API in Settings to enable this probe.")}
                  />
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-[1fr_110px_auto]">
                <input className="input" value={portHost} onChange={(event) => setPortHost(event.target.value)} placeholder="example.com" spellCheck={false} />
                <input className="input" value={portNumber} onChange={(event) => setPortNumber(event.target.value)} placeholder="443" spellCheck={false} />
                <button type="button" className="btn btn-primary" onClick={runPort} disabled={portLoading}>
                  {portLoading ? t('Checking') : t('Check')}
                </button>
              </div>
              <p className="mt-2 text-[11px] text-muted">{t('Public hosts only — private ranges are rejected by the API.')}</p>

              {portError && (
                <div className="mt-3">
                  <ErrorState message={portError} />
                </div>
              )}

              {portResult && (
                <div className="mt-3 space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={portResult.open ? 'good' : 'bad'}>{portResult.open ? t('open') : t('closed / filtered')}</Badge>
                    {portResult.latency_ms !== undefined && <span className="font-mono text-[11px] text-dim">{portResult.latency_ms} ms</span>}
                  </div>
                  <KVGrid
                    rows={[
                      { label: t('Host'), value: portResult.host || portHost, mono: true },
                      { label: t('Port'), value: String(portResult.port || portNumber), mono: true },
                      { label: t('Address'), value: portResult.address || '—', mono: true },
                      ...(portResult.error ? [{ label: t('Error'), value: portResult.error, full: true }] : []),
                    ]}
                  />
                </div>
              )}
            </Panel>
          )}
        </div>
      </div>

      <Panel label="notes" title="What runs where" flush>
        <div className="grid gap-px bg-line sm:grid-cols-3">
          {[
            { title: 'local', body: t('Subnet math, conversions, URL parsing, latency, WebRTC and browser signals never leave this tab.') },
            { title: 'encrypted dns', body: t('DNS and email checks query Cloudflare or Google over HTTPS. The hostname you type goes to the resolver.') },
            { title: 'optional api', body: t('Website inspection, SMTP banners and TCP probes route through your own NetScope backend when configured.') },
          ].map((item) => (
            <div key={item.title} className="bg-panel p-4">
              <p className="label mb-1.5">{t(item.title)}</p>
              <p className="text-[11.5px] leading-relaxed text-muted">{item.body}</p>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
