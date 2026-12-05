import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { ProbeKind, ProbeStartResponse } from '../../shared/api';
import { Badge, Busy, ErrorState, Panel, SectionTitle } from '../components/ui';
import { CLOUDS, REGIONS, latencyTone, measureRegions, type CloudId, type LatencySample } from '../lib/cloud';
import { probeResult, propagationGroups, startProbe, summarizeProbe, type ProbeRow } from '../lib/intel';
import { myAddresses } from '../lib/net';
import { runSpeedTest, type SpeedProgress } from '../lib/speedtest';
import { cn } from '../lib/format';
import { useT } from '../lib/i18n';
import { Segmented } from './tools/common';

const fmtMbps = (value: number | null) => (value === null ? '—' : value >= 100 ? value.toFixed(0) : value.toFixed(1));

/* ------------------------------ speed test ------------------------------ */

function SpeedTest({ apiOnline }: { apiOnline: boolean }) {
  const t = useT();
  const [progress, setProgress] = useState<SpeedProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  async function start() {
    controller.current?.abort();
    controller.current = new AbortController();
    setRunning(true);
    setError(null);
    try {
      await runSpeedTest(setProgress, controller.current.signal);
    } catch (cause) {
      if ((cause as Error).name !== 'AbortError') setError((cause as Error).message);
    } finally {
      setRunning(false);
    }
  }

  useEffect(() => () => controller.current?.abort(), []);

  const tiles = [
    { label: 'Download', value: fmtMbps(progress?.downloadMbps ?? null), unit: 'Mbps', active: progress?.phase === 'download' },
    { label: 'Upload', value: fmtMbps(progress?.uploadMbps ?? null), unit: 'Mbps', active: progress?.phase === 'upload' },
    { label: 'Latency', value: progress?.latencyMs?.toFixed(1) ?? '—', unit: 'ms', active: progress?.phase === 'latency' },
    { label: 'Jitter', value: progress?.jitterMs?.toFixed(1) ?? '—', unit: 'ms', active: false },
  ];

  return (
    <Panel
      label="speed test"
      title="Bandwidth to the nearest Cloudflare edge"
      actions={
        running ? (
          <button type="button" className="btn btn-ghost" onClick={() => controller.current?.abort()}>
            {t('Stop')}
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={start} disabled={!apiOnline}>
            {progress ? t('Run again') : t('Start')}
          </button>
        )
      }
    >
      {!apiOnline && <ErrorState message={t('Inspector API required')} hint={t('The speed test downloads from and uploads to this site’s own API.')} />}
      <div className="grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.label} className={cn('bg-panel px-4 py-4', tile.active && 'bg-acid/[0.06]')}>
            <p className="label">{t(tile.label)}</p>
            <p className="mt-1.5 font-mono text-[28px] leading-none text-ink">
              {tile.value}
              <span className="ml-1 text-[11px] text-dim">{tile.unit}</span>
            </p>
          </div>
        ))}
      </div>
      {running && progress && <p className="mt-2 font-mono text-[10.5px] text-dim">{t('Measuring {phase}…', { phase: t(progress.phase) })}</p>}
      {error && (
        <div className="mt-3">
          <ErrorState message={t(error)} />
        </div>
      )}
      <p className="mt-3 text-[11px] text-muted">
        {t('Transfers grow from 100 KB up to 50 MB until each one lasts long enough to measure; the result is the 90th percentile. One run uses roughly 100–200 MB on a fast line.')}
      </p>
    </Panel>
  );
}

/* ------------------------------ cloud latency ------------------------------ */

function CloudLatency() {
  const t = useT();
  const [selected, setSelected] = useState<Set<CloudId>>(() => new Set(CLOUDS.map((cloud) => cloud.id)));
  const [results, setResults] = useState<Map<string, LatencySample>>(new Map());
  const [running, setRunning] = useState(false);
  const [sortBy, setSortBy] = useState<'latency' | 'cloud'>('latency');
  const controller = useRef<AbortController | null>(null);
  const key = (sample: { cloud: string; id: string }) => `${sample.cloud}:${sample.id}`;

  async function start() {
    controller.current?.abort();
    controller.current = new AbortController();
    setResults(new Map());
    setRunning(true);
    const regions = REGIONS.filter((region) => selected.has(region.cloud));
    await measureRegions(
      regions,
      (sample) => setResults((previous) => new Map(previous).set(key(sample.region), sample)),
      { signal: controller.current.signal },
    );
    setRunning(false);
  }

  useEffect(() => () => controller.current?.abort(), []);

  const regions = REGIONS.filter((region) => selected.has(region.cloud));
  const rows = useMemo(() => {
    const list = regions.map((region) => ({ region, sample: results.get(key(region)) }));
    if (sortBy === 'latency') list.sort((a, b) => (a.sample?.ms ?? Infinity) - (b.sample?.ms ?? Infinity));
    return list;
  }, [regions, results, sortBy]);

  const best = CLOUDS.filter((cloud) => selected.has(cloud.id)).map((cloud) => {
    const samples = [...results.values()].filter((sample) => sample.region.cloud === cloud.id && sample.ms !== null);
    const top = samples.sort((a, b) => a.ms! - b.ms!)[0];
    return { cloud, top };
  });

  return (
    <Panel
      label="cloud latency"
      title={t('Latency to {n} cloud regions', { n: regions.length })}
      actions={
        running ? (
          <button type="button" className="btn btn-ghost" onClick={() => (controller.current?.abort(), setRunning(false))}>
            {t('Stop')}
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={start} disabled={selected.size === 0}>
            {results.size ? t('Run again') : t('Start')}
          </button>
        )
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {CLOUDS.map((cloud) => (
            <button
              key={cloud.id}
              type="button"
              aria-pressed={selected.has(cloud.id)}
              className={cn('chip', selected.has(cloud.id) && 'chip-active')}
              onClick={() =>
                setSelected((previous) => {
                  const next = new Set(previous);
                  if (next.has(cloud.id)) next.delete(cloud.id);
                  else next.add(cloud.id);
                  return next;
                })
              }
            >
              {t(cloud.name)} · {REGIONS.filter((region) => region.cloud === cloud.id).length}
            </button>
          ))}
        </div>
        <Segmented value={sortBy} options={[{ id: 'latency', label: 'Fastest first' }, { id: 'cloud', label: 'By cloud' }]} onChange={setSortBy} />
      </div>

      {results.size > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-5">
          {best.map(({ cloud, top }) => (
            <div key={cloud.id} className="bg-panel px-3 py-2.5">
              <p className="label">{t(cloud.name)}</p>
              <p className="mt-1 font-mono text-[16px] text-ink">{top ? `${top.ms} ms` : '—'}</p>
              <p className="truncate font-mono text-[10px] text-dim">{top ? `${top.region.name} · ${t(top.region.location)}` : ''}</p>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 max-h-[560px] overflow-auto border border-line" tabIndex={0}>
        <table className="w-full text-left text-[11.5px]">
          <thead className="sticky top-0 bg-panel text-dim">
            <tr>
              <th className="px-3 py-2 font-normal">{t('Cloud')}</th>
              <th className="px-2 py-2 font-normal">{t('Region')}</th>
              <th className="px-2 py-2 font-normal">{t('Location')}</th>
              <th className="px-3 py-2 text-right font-normal">{t('Latency')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ region, sample }) => {
              const tone = sample ? latencyTone(sample.ms) : 'mute';
              const width = sample?.ms ? Math.min(100, (sample.ms / 400) * 100) : 0;
              return (
                <tr key={key(region)} className="border-t border-line">
                  <td className="whitespace-nowrap px-3 py-1.5 text-muted">{t(CLOUDS.find((cloud) => cloud.id === region.cloud)!.name)}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 font-mono">{region.name}</td>
                  <td className="px-2 py-1.5 text-muted">{t(region.location)}</td>
                  <td className="relative w-[34%] px-3 py-1.5 text-right font-mono">
                    <span
                      className={cn(
                        'absolute inset-y-1 left-0 opacity-20',
                        tone === 'good' && 'bg-acid',
                        tone === 'warn' && 'bg-amber',
                        tone === 'bad' && 'bg-danger',
                      )}
                      style={{ width: `${width}%` }}
                    />
                    <span className={cn('relative', tone === 'good' && 'text-acid', tone === 'warn' && 'text-amber', tone === 'bad' && 'text-danger')}>
                      {sample ? (sample.ms !== null ? `${sample.ms} ms` : t(sample.error ?? 'failed')) : running ? '…' : '—'}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-muted">
        {t('Measured from this browser: one warm-up request per region, then the fastest of three HTTPS round trips. Numbers include one HTTP exchange, so they read a little higher than ICMP ping.')}{' '}
        {selected.has('gcp') && t(CLOUDS.find((cloud) => cloud.id === 'gcp')!.note!)}
      </p>
    </Panel>
  );
}

/* ------------------------------ global probe ------------------------------ */

const PROBE_KINDS: { id: ProbeKind; label: string; placeholder: string }[] = [
  { id: 'ping', label: 'Ping', placeholder: 'example.com' },
  { id: 'http', label: 'HTTP', placeholder: 'https://example.com' },
  { id: 'tcp', label: 'TCP port', placeholder: 'example.com:443' },
  { id: 'dns', label: 'DNS propagation', placeholder: 'example.com' },
];

function GlobalProbe({ apiOnline }: { apiOnline: boolean }) {
  const t = useT();
  const [kind, setKind] = useState<ProbeKind>('ping');
  const [host, setHost] = useState('github.com');
  const [job, setJob] = useState<ProbeStartResponse | null>(null);
  const [rows, setRows] = useState<ProbeRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    window.clearTimeout(timer.current);
    setError(null);
    setRows([]);
    setStarting(true);
    try {
      const started = await startProbe(kind, host.trim());
      setJob(started);
      setRows(summarizeProbe(started.kind, started.nodes, {}));
      let polls = 0;
      const poll = async () => {
        polls += 1;
        try {
          const result = await probeResult(started.id);
          const next = summarizeProbe(started.kind, started.nodes, result.results);
          setRows(next);
          if (next.some((row) => row.state === 'pending') && polls < 15) timer.current = window.setTimeout(poll, 2000);
        } catch (cause) {
          setError((cause as Error).message);
        }
      };
      timer.current = window.setTimeout(poll, 1500);
    } catch (cause) {
      setJob(null);
      setError((cause as Error).message);
    } finally {
      setStarting(false);
    }
  }

  const pending = rows.filter((row) => row.state === 'pending').length;
  const ok = rows.filter((row) => row.state === 'ok').length;
  const groups = job?.kind === 'dns' ? propagationGroups(rows) : [];

  return (
    <Panel label="global probe" title="Reachability from around the world">
      {!apiOnline && (
        <div className="mb-3">
          <ErrorState message={t('Inspector API required')} hint={t('Global checks are relayed through this site’s API.')} />
        </div>
      )}
      <form onSubmit={submit} className="space-y-2">
        <Segmented value={kind} options={PROBE_KINDS} onChange={(value) => (setKind(value), value === 'tcp' && !host.includes(':') && setHost(`${host}:443`))} />
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <input className="input text-[14px]" value={host} onChange={(event) => setHost(event.target.value)} placeholder={PROBE_KINDS.find((entry) => entry.id === kind)!.placeholder} spellCheck={false} />
          <button type="submit" className="btn btn-primary" disabled={!apiOnline || starting || !host.trim()}>
            {starting ? t('Starting') : t('Run from 40 locations')}
          </button>
        </div>
      </form>
      <p className="mt-2 text-[11px] text-muted">{t('Vantage points are provided by check-host.net; results arrive over about 10 seconds.')}</p>
      {error && (
        <div className="mt-3">
          <ErrorState message={t(error)} />
        </div>
      )}
      {starting && <Busy />}
      {job && rows.length > 0 && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap gap-2">
            <Badge tone={ok === rows.length - pending ? 'good' : 'warn'}>{t('{ok} of {n} locations succeeded', { ok, n: rows.length - pending })}</Badge>
            {pending > 0 && <Badge tone="info">{t('{n} still running', { n: pending })}</Badge>}
            {groups.length > 1 && <Badge tone="warn">{t('{n} different answers — still propagating', { n: groups.length })}</Badge>}
            {groups.length === 1 && pending === 0 && <Badge tone="good">{t('Every location sees the same answer')}</Badge>}
          </div>
          <div className="max-h-[520px] overflow-auto border border-line" tabIndex={0}>
            <table className="w-full text-left text-[11.5px]">
              <thead className="sticky top-0 bg-panel text-dim">
                <tr>
                  <th className="px-3 py-2 font-normal">{t('Location')}</th>
                  <th className="px-2 py-2 font-normal">{t('Result')}</th>
                  <th className="px-3 py-2 text-right font-normal">{job.kind === 'dns' ? 'TTL' : t('Time')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.node.id} className="border-t border-line align-top">
                    <td className="whitespace-nowrap px-3 py-1.5">
                      <span className="mr-1.5 font-mono text-[10px] uppercase text-dim">{row.node.country_code}</span>
                      {row.node.city || row.node.country}
                    </td>
                    <td className={cn('break-all px-2 py-1.5 font-mono text-[11px]', row.state === 'fail' && 'text-danger', row.state === 'pending' && 'text-dim')}>
                      {row.state === 'pending' ? '…' : t(row.summary)}
                      {row.detail && job.kind !== 'dns' && <span className="ml-2 text-dim">{row.detail}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono">{job.kind === 'dns' ? row.detail.replace('TTL ', '') : row.ms !== null ? `${row.ms} ms` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Panel>
  );
}

/* -------------------------------- leak test -------------------------------- */

type Candidate = { address: string; type: string; protocol: string };

async function gatherCandidates(): Promise<Candidate[]> {
  const connection = new RTCPeerConnection({ iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] });
  const found: Candidate[] = [];
  connection.onicecandidate = (event) => {
    const parts = event.candidate?.candidate.split(' ');
    if (!parts || parts.length < 8) return;
    const candidate = { address: parts[4], protocol: parts[2].toLowerCase(), type: parts[parts.indexOf('typ') + 1] };
    if (!found.some((entry) => entry.address === candidate.address)) found.push(candidate);
  };
  connection.createDataChannel('leak');
  await connection.setLocalDescription(await connection.createOffer());
  await new Promise((resolve) => window.setTimeout(resolve, 2500));
  connection.close();
  return found;
}

function LeakTest() {
  const t = useT();
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ http: { ipv4: string | null; ipv6: string | null }; candidates: Candidate[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setRunning(true);
    setError(null);
    try {
      const [http, candidates] = await Promise.all([myAddresses(true), typeof RTCPeerConnection === 'function' ? gatherCandidates() : Promise.resolve([])]);
      setResult({ http, candidates });
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setRunning(false);
    }
  }

  const publicCandidates = result?.candidates.filter((candidate) => candidate.type === 'srflx' || candidate.type === 'relay') ?? [];
  const httpIps = new Set([result?.http.ipv4, result?.http.ipv6].filter(Boolean));
  const leaked = publicCandidates.filter((candidate) => !httpIps.has(candidate.address));
  const localExposed = result?.candidates.filter((candidate) => candidate.type === 'host' && !candidate.address.endsWith('.local')) ?? [];

  return (
    <Panel
      label="leak test"
      title="VPN and proxy leak check"
      actions={
        <button type="button" className="btn btn-primary" onClick={run} disabled={running}>
          {running ? t('Checking') : t('Run')}
        </button>
      }
    >
      <p className="text-[11.5px] text-muted">
        {t('Compares the address websites see over HTTP with the addresses WebRTC reveals. With a VPN on, every public address should be the VPN’s.')}
      </p>
      {error && (
        <div className="mt-3">
          <ErrorState message={t(error)} />
        </div>
      )}
      {result && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap gap-2">
            <Badge tone={leaked.length ? 'bad' : 'good'}>{leaked.length ? t('WebRTC reveals {n} other public address(es)', { n: leaked.length }) : t('No WebRTC leak')}</Badge>
            <Badge tone={localExposed.length ? 'warn' : 'good'}>{localExposed.length ? t('Local addresses visible') : t('Local addresses hidden (mDNS)')}</Badge>
            {result.http.ipv4 && result.http.ipv6 && <Badge tone="info">{t('Dual stack: check both addresses belong to the same provider')}</Badge>}
          </div>
          <div className="divide-y divide-line border border-line font-mono text-[11.5px]">
            <div className="flex justify-between bg-panel px-3.5 py-2">
              <span className="text-muted">{t('HTTP · IPv4')}</span>
              <span>{result.http.ipv4 ?? '—'}</span>
            </div>
            <div className="flex justify-between bg-panel px-3.5 py-2">
              <span className="text-muted">{t('HTTP · IPv6')}</span>
              <span className="break-all">{result.http.ipv6 ?? '—'}</span>
            </div>
            {result.candidates.map((candidate) => (
              <div key={candidate.address} className={cn('flex justify-between gap-3 bg-panel px-3.5 py-2', leaked.includes(candidate) && 'text-danger')}>
                <span className="text-muted">
                  WebRTC · {candidate.type} · {candidate.protocol}
                </span>
                <span className="break-all">{candidate.address}</span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-dim">
            {t('A full DNS leak test needs a dedicated authoritative DNS server that logs which resolver asked; this site does not run one, so DNS leaks are not tested here.')}
          </p>
        </div>
      )}
    </Panel>
  );
}

export function Speed({ apiOnline }: { apiOnline: boolean }) {
  const t = useT();
  return (
    <div className="space-y-4">
      <SectionTitle kicker="performance" title="Speed and reachability" right={<span className="font-mono text-[10px] uppercase tracking-[0.14em] text-dim">{t('{n} cloud regions', { n: REGIONS.length })}</span>} />
      <SpeedTest apiOnline={apiOnline} />
      <CloudLatency />
      <GlobalProbe apiOnline={apiOnline} />
      <LeakTest />
    </div>
  );
}
