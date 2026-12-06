import { useEffect, useMemo, useState } from 'react';
import { Badge, ErrorState, Panel } from '../../components/ui';
import {
  base64Decode,
  base64Encode,
  decodeJwt,
  digest,
  HASH_ALGORITHMS,
  hexToText,
  hmac,
  htmlEscape,
  htmlUnescape,
  parseTimestamp,
  textToHex,
  timestampRows,
  urlDecode,
  urlEncode,
  utf8,
  verifyJwtHmac,
  type HashAlgorithm,
} from '../../lib/encode';
import {
  analyzeMac,
  buildDmarc,
  buildSpf,
  embeddedIPv4,
  EXPORT_FORMATS,
  exportCidrs,
  generateUla,
  ip6Arpa,
  mergeCidrs,
  SPF_PROVIDERS,
  splitPrefix,
  type DmarcOptions,
  type ExportFormat,
  type SpfOptions,
} from '../../lib/netcalc';
import { detectBot, parseUserAgent } from '../../lib/tools';
import { macVendor } from '../../lib/intel';
import { useT } from '../../lib/i18n';
import { OutputBox, Segmented, TextArea, ValueList, Warnings, type ValueRow } from './common';

function attempt<T>(fn: () => T): { ok: true; value: T; error: null } | { ok: false; value: null; error: string } {
  try {
    return { ok: true, value: fn(), error: null };
  } catch (error) {
    return { ok: false, value: null, error: (error as Error).message || 'Invalid input' };
  }
}

/* ------------------------------- encode -------------------------------- */

type Codec = 'base64' | 'base64url' | 'url' | 'hex' | 'html';
const CODECS: { id: Codec; label: string }[] = [
  { id: 'base64', label: 'Base64' },
  { id: 'base64url', label: 'Base64url' },
  { id: 'url', label: 'URL' },
  { id: 'hex', label: 'Hex' },
  { id: 'html', label: 'HTML entities' },
];

export function EncodeTool() {
  const t = useT();
  const [codec, setCodec] = useState<Codec>('base64');
  const [direction, setDirection] = useState<'encode' | 'decode'>('encode');
  const [input, setInput] = useState('NetScope 网络工具箱 ✓');
  const result = useMemo(
    () =>
      attempt(() => {
        if (direction === 'encode') {
          if (codec === 'base64' || codec === 'base64url') return base64Encode(input, codec === 'base64url');
          if (codec === 'url') return urlEncode(input);
          if (codec === 'hex') return textToHex(input);
          return htmlEscape(input);
        }
        if (codec === 'base64' || codec === 'base64url') return base64Decode(input);
        if (codec === 'url') return urlDecode(input);
        if (codec === 'hex') return hexToText(input);
        return htmlUnescape(input);
      }),
    [codec, direction, input],
  );
  return (
    <Panel label="encoder" title="Encode and decode">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented value={codec} options={CODECS} onChange={setCodec} />
        <Segmented
          value={direction}
          options={[
            { id: 'encode', label: 'Encode' },
            { id: 'decode', label: 'Decode' },
          ]}
          onChange={setDirection}
        />
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <TextArea value={input} onChange={setInput} rows={8} label="Input" placeholder="Text to convert" />
        {!result.ok ? <ErrorState message={t(result.error)} /> : <OutputBox label="Output" value={result.value ?? ''} />}
      </div>
      <div className="mt-2 flex justify-end">
        <button type="button" className="btn btn-ghost" onClick={() => result.value !== null && (setInput(result.value), setDirection(direction === 'encode' ? 'decode' : 'encode'))}>
          {t('Swap')}
        </button>
      </div>
    </Panel>
  );
}

/* --------------------------------- JWT --------------------------------- */

const SAMPLE_JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';

export function JwtTool() {
  const t = useT();
  const [token, setToken] = useState(SAMPLE_JWT);
  const [secret, setSecret] = useState('');
  const [verified, setVerified] = useState<boolean | null>(null);
  const [verifyError, setVerifyError] = useState('');
  const decoded = useMemo(() => attempt(() => decodeJwt(token)), [token]);

  useEffect(() => {
    setVerified(null);
    setVerifyError('');
    if (!secret || decoded.error) return;
    let live = true;
    verifyJwtHmac(token, secret)
      .then((ok) => live && setVerified(ok))
      .catch((error) => live && setVerifyError((error as Error).message));
    return () => {
      live = false;
    };
  }, [token, secret, decoded.error]);

  return (
    <Panel label="jwt" title="JWT decoder">
      <TextArea value={token} onChange={setToken} rows={4} label="Token" placeholder="Paste a JWT (Bearer prefix is fine)" />
      <p className="mt-1.5 text-[11px] text-muted">{t('Decoding happens in this tab; the token is never sent anywhere.')}</p>
      {!decoded.ok ? (
        <div className="mt-3">
          <ErrorState message={t(decoded.error)} />
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {decoded.value.claims.length > 0 && (
            <ValueList
              rows={decoded.value.claims.map((claim) => ({ label: claim.label, value: claim.value, tone: claim.tone === 'warn' ? 'warn' : claim.tone, copy: false }))}
            />
          )}
          <div className="grid gap-3 lg:grid-cols-2">
            <OutputBox label="Header" value={JSON.stringify(decoded.value.header, null, 2)} />
            <OutputBox label="Payload" value={JSON.stringify(decoded.value.payload, null, 2)} />
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-center">
            <input className="input" value={secret} onChange={(event) => setSecret(event.target.value)} placeholder={t('HMAC secret to verify the signature (optional)')} spellCheck={false} />
            {verified !== null && <Badge tone={verified ? 'good' : 'bad'}>{verified ? 'Signature valid' : 'Signature invalid'}</Badge>}
          </div>
          {verifyError && <p className="text-[11px] text-amber">{t(verifyError)}</p>}
        </div>
      )}
    </Panel>
  );
}

/* ------------------------------ timestamps ----------------------------- */

export function TimeTool() {
  const t = useT();
  const [input, setInput] = useState(() => String(Math.floor(Date.now() / 1000)));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const parsed = useMemo(() => attempt(() => parseTimestamp(input)), [input]);
  return (
    <Panel label="timestamp" title="Unix time converter" meta={<span className="font-mono text-[11px] text-dim">{Math.floor(now / 1000)}</span>}>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <input className="input text-[14px]" value={input} onChange={(event) => setInput(event.target.value)} placeholder="1700000000 · 1700000000000 · 2024-01-01T00:00:00Z" spellCheck={false} />
        <button type="button" className="btn btn-ghost" onClick={() => setInput(String(Math.floor(Date.now() / 1000)))}>
          {t('Now')}
        </button>
      </div>
      {!parsed.ok ? (
        <div className="mt-3">
          <ErrorState message={t(parsed.error)} />
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          <Badge tone="info">{t('Read as {unit}', { unit: t(parsed.value.unit) })}</Badge>
          <ValueList rows={timestampRows(parsed.value.date, now)} />
        </div>
      )}
    </Panel>
  );
}

/* -------------------------------- hashes ------------------------------- */

export function HashTool() {
  const t = useT();
  const [input, setInput] = useState('hello');
  const [key, setKey] = useState('');
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [rows, setRows] = useState<ValueRow[]>([]);

  useEffect(() => {
    let live = true;
    const data = file ? file.bytes : utf8(input);
    Promise.all(
      HASH_ALGORITHMS.map(async (algorithm: HashAlgorithm) => ({
        label: key && algorithm !== 'MD5' ? `HMAC-${algorithm}` : algorithm,
        value: key && algorithm !== 'MD5' ? await hmac(algorithm, key, data) : await digest(algorithm, data),
      })),
    ).then((next) => live && setRows(key ? next.filter((row) => row.label !== 'MD5') : next));
    return () => {
      live = false;
    };
  }, [input, key, file]);

  return (
    <Panel label="hash" title="Hash and HMAC">
      {file ? (
        <div className="flex items-center justify-between border border-line bg-inset px-3 py-2 font-mono text-[11.5px]">
          <span>
            {file.name} · {file.bytes.byteLength.toLocaleString()} B
          </span>
          <button type="button" className="btn btn-quiet" onClick={() => setFile(null)}>
            {t('Clear')}
          </button>
        </div>
      ) : (
        <TextArea value={input} onChange={setInput} rows={4} label="Input" placeholder="Text to hash" />
      )}
      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto]">
        <input className="input" value={key} onChange={(event) => setKey(event.target.value)} placeholder={t('HMAC key (optional)')} spellCheck={false} />
        <label className="btn btn-ghost cursor-pointer">
          {t('Hash a file')}
          <input
            type="file"
            className="sr-only"
            onChange={async (event) => {
              const picked = event.target.files?.[0];
              if (picked) setFile({ name: picked.name, bytes: new Uint8Array(await picked.arrayBuffer()) });
            }}
          />
        </label>
      </div>
      <div className="mt-3">
        <ValueList rows={rows} />
      </div>
    </Panel>
  );
}

/* --------------------------------- CIDR -------------------------------- */

export function CidrTool() {
  const t = useT();
  const [input, setInput] = useState('10.0.0.0/25\n10.0.0.128/25\n10.0.1.0/24\n192.168.1.10-192.168.1.20\n2001:db8::/33\n2001:db8:8000::/33');
  const [format, setFormat] = useState<ExportFormat>('plain');
  const [action, setAction] = useState<'allow' | 'deny'>('deny');
  const merged = useMemo(() => mergeCidrs(input), [input]);
  const output = useMemo(() => exportCidrs(merged.cidrs, format, action), [merged, format, action]);
  return (
    <Panel label="cidr" title="Merge ranges and export rules">
      <div className="grid gap-3 lg:grid-cols-2">
        <div>
          <TextArea value={input} onChange={setInput} rows={10} label="Input" placeholder="One CIDR, IP or range per line" />
          <p className="mt-1.5 text-[11px] text-muted">
            {t('{inp} entries → {out} blocks · {v4} IPv4 addresses', {
              inp: merged.inputCount,
              out: merged.cidrs.length,
              v4: merged.addresses[4].toLocaleString(),
            })}
          </p>
          {merged.errors.length > 0 && (
            <div className="mt-2">
              <Warnings items={merged.errors} />
            </div>
          )}
        </div>
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <select className="input h-9 w-auto py-0" value={format} onChange={(event) => setFormat(event.target.value as ExportFormat)} aria-label={t('Format')}>
              {EXPORT_FORMATS.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {t(entry.label)}
                </option>
              ))}
            </select>
            <Segmented
              value={action}
              options={[
                { id: 'allow', label: 'Allow' },
                { id: 'deny', label: 'Deny' },
              ]}
              onChange={setAction}
            />
          </div>
          <OutputBox label="Output" value={output} />
        </div>
      </div>
    </Panel>
  );
}

/* --------------------------------- IPv6 -------------------------------- */

export function Ipv6Tool() {
  const t = useT();
  const [address, setAddress] = useState('2002:c000:0201::1');
  const [prefix, setPrefix] = useState('2001:db8:abcd::/48');
  const [newPrefix, setNewPrefix] = useState('64');
  const [ula, setUla] = useState(() => generateUla());
  const arpa = ip6Arpa(address);
  const embedded = embeddedIPv4(address);
  const split = useMemo(() => attempt(() => splitPrefix(prefix, Number(newPrefix), 16)), [prefix, newPrefix]);
  return (
    <div className="space-y-3">
      <Panel label="ipv6" title="Address details">
        <input className="input text-[14px]" value={address} onChange={(event) => setAddress(event.target.value)} placeholder="2001:db8::1" spellCheck={false} />
        {arpa ? (
          <div className="mt-3">
            <ValueList
              rows={[
                { label: 'Reverse DNS name', value: arpa },
                { label: 'Embedded IPv4', value: embedded ? `${embedded.ipv4} (${t(embedded.kind)})` : t('none') },
              ]}
            />
          </div>
        ) : (
          <div className="mt-3">
            <ErrorState message={t('Enter a valid IPv6 address.')} />
          </div>
        )}
      </Panel>
      <Panel label="subnetting" title="Split a prefix">
        <div className="grid gap-2 sm:grid-cols-[1fr_110px]">
          <input className="input" value={prefix} onChange={(event) => setPrefix(event.target.value)} spellCheck={false} aria-label={t('Prefix')} />
          <input className="input" value={newPrefix} onChange={(event) => setNewPrefix(event.target.value)} spellCheck={false} aria-label={t('New prefix length')} />
        </div>
        {!split.ok ? (
          <div className="mt-3">
            <ErrorState message={t(split.error)} />
          </div>
        ) : (
          <div className="mt-3">
            <OutputBox label={t('{n} subnets (first 16 shown)', { n: split.value.total.toLocaleString() })} value={split.value.subnets.join('\n')} />
          </div>
        )}
      </Panel>
      <Panel label="ula" title="Unique local prefix (RFC 4193)" actions={<button type="button" className="btn btn-ghost" onClick={() => setUla(generateUla())}>{t('Generate')}</button>}>
        <ValueList rows={[{ label: 'Random /48', value: ula }]} />
      </Panel>
    </div>
  );
}

/* --------------------------------- MAC --------------------------------- */

export function MacTool({ apiOnline }: { apiOnline: boolean }) {
  const t = useT();
  const [input, setInput] = useState('00:1A:2B:3C:4D:5E');
  const [vendor, setVendor] = useState<{ oui: string; name: string | null } | null>(null);
  const [vendorError, setVendorError] = useState('');
  const info = useMemo(() => attempt(() => analyzeMac(input)), [input]);

  async function lookup() {
    setVendorError('');
    try {
      const result = await macVendor(input);
      setVendor({ oui: result.oui, name: result.vendor });
    } catch (error) {
      setVendorError((error as Error).message);
    }
  }

  return (
    <Panel label="mac" title="MAC address">
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <input className="input text-[14px]" value={input} onChange={(event) => (setInput(event.target.value), setVendor(null))} spellCheck={false} placeholder="00:1A:2B:3C:4D:5E" />
        <button type="button" className="btn btn-primary" onClick={lookup} disabled={!apiOnline || Boolean(info.error)}>
          {t('Look up vendor')}
        </button>
      </div>
      {!info.ok ? (
        <div className="mt-3">
          <ErrorState message={t(info.error)} />
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap gap-2">
            <Badge tone={info.value.multicast ? 'warn' : 'info'}>{info.value.multicast ? 'Multicast' : 'Unicast'}</Badge>
            <Badge tone={info.value.local ? 'warn' : 'good'}>{info.value.local ? 'Locally administered (random / private)' : 'Globally unique (vendor OUI)'}</Badge>
            {vendor && <Badge tone="info">{vendor.name ?? t('Vendor not found')}</Badge>}
          </div>
          {vendorError && <p className="text-[11px] text-amber">{t(vendorError)}</p>}
          <ValueList
            rows={[
              ...info.value.formats,
              { label: 'OUI', value: info.value.oui },
              { label: 'EUI-64 interface ID', value: info.value.eui64 },
              { label: 'IPv6 link-local', value: info.value.linkLocal },
            ]}
          />
        </div>
      )}
    </Panel>
  );
}

/* ---------------------------------- UA --------------------------------- */

export function UaTool() {
  const t = useT();
  const [input, setInput] = useState(() => navigator.userAgent);
  const parsed = useMemo(() => parseUserAgent(input), [input]);
  const bot = detectBot(input);
  return (
    <Panel label="user agent" title="User-Agent parser">
      <TextArea value={input} onChange={setInput} rows={3} label="User-Agent" />
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="chip" onClick={() => setInput(navigator.userAgent)}>
          {t('This browser')}
        </button>
        <button type="button" className="chip" onClick={() => setInput('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')}>
          Googlebot
        </button>
        <button type="button" className="chip" onClick={() => setInput('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')}>
          iPhone Safari
        </button>
        <button type="button" className="chip" onClick={() => setInput('curl/8.11.0')}>
          curl
        </button>
      </div>
      <div className="mt-3 space-y-2">
        {bot && <Badge tone="warn">{t('Bot / automated client: {name}', { name: bot })}</Badge>}
        <ValueList
          rows={[
            { label: 'Browser', value: `${t(parsed.browser)} ${parsed.browserVersion}`.trim(), copy: false },
            { label: 'Engine', value: t(parsed.engine), copy: false },
            { label: 'Operating system', value: `${t(parsed.os)} ${parsed.osVersion}`.trim(), copy: false },
            { label: 'Device', value: t(parsed.deviceType), copy: false },
          ]}
        />
      </div>
    </Panel>
  );
}

/* ----------------------------- SPF / DMARC ----------------------------- */

export function MailRecordTool() {
  const t = useT();
  const [spf, setSpf] = useState<SpfOptions>({ mx: true, a: false, ip4: [], ip6: [], include: ['_spf.google.com'], all: '~all' });
  const [ip4, setIp4] = useState('');
  const [ip6, setIp6] = useState('');
  const [dmarc, setDmarc] = useState<DmarcOptions>({ policy: 'quarantine', subdomainPolicy: '', pct: 100, rua: '', ruf: '', adkim: 'r', aspf: 'r' });
  const split = (value: string) => value.split(/[\s,]+/).filter(Boolean);
  const spfResult = buildSpf({ ...spf, ip4: split(ip4), ip6: split(ip6) });
  const dmarcResult = buildDmarc(dmarc);
  const toggleInclude = (include: string) =>
    setSpf((current) => ({ ...current, include: current.include.includes(include) ? current.include.filter((entry) => entry !== include) : [...current.include, include] }));

  return (
    <div className="space-y-3">
      <Panel label="spf" title="SPF record builder">
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={spf.mx ? 'chip chip-active' : 'chip'} aria-pressed={spf.mx} onClick={() => setSpf({ ...spf, mx: !spf.mx })}>
            {t('MX servers')}
          </button>
          <button type="button" className={spf.a ? 'chip chip-active' : 'chip'} aria-pressed={spf.a} onClick={() => setSpf({ ...spf, a: !spf.a })}>
            {t('A record')}
          </button>
          {SPF_PROVIDERS.map((provider) => (
            <button key={provider.include} type="button" className={spf.include.includes(provider.include) ? 'chip chip-active' : 'chip'} aria-pressed={spf.include.includes(provider.include)} onClick={() => toggleInclude(provider.include)}>
              {t(provider.label)}
            </button>
          ))}
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <input className="input" value={ip4} onChange={(event) => setIp4(event.target.value)} placeholder={t('IPv4 senders, e.g. 203.0.113.0/24')} spellCheck={false} />
          <input className="input" value={ip6} onChange={(event) => setIp6(event.target.value)} placeholder={t('IPv6 senders')} spellCheck={false} />
        </div>
        <div className="mt-3">
          <Segmented
            value={spf.all}
            options={[
              { id: '-all', label: '-all (fail)' },
              { id: '~all', label: '~all (softfail)' },
              { id: '?all', label: '?all (neutral)' },
            ]}
            onChange={(all) => setSpf({ ...spf, all })}
          />
        </div>
        <div className="mt-3 space-y-2">
          <OutputBox label={t('TXT at @ · {n} DNS lookups', { n: spfResult.lookups })} value={spfResult.record} />
          <Warnings items={spfResult.warnings} />
        </div>
      </Panel>
      <Panel label="dmarc" title="DMARC record builder">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <p className="label">{t('Policy')}</p>
            <Segmented
              value={dmarc.policy}
              options={[
                { id: 'none', label: 'none' },
                { id: 'quarantine', label: 'quarantine' },
                { id: 'reject', label: 'reject' },
              ]}
              onChange={(policy) => setDmarc({ ...dmarc, policy })}
            />
          </div>
          <div className="space-y-1.5">
            <p className="label">{t('Subdomain policy')}</p>
            <Segmented
              value={dmarc.subdomainPolicy || 'inherit'}
              options={[
                { id: 'inherit', label: 'inherit' },
                { id: 'none', label: 'none' },
                { id: 'quarantine', label: 'quarantine' },
                { id: 'reject', label: 'reject' },
              ]}
              onChange={(value) => setDmarc({ ...dmarc, subdomainPolicy: value === 'inherit' ? '' : (value as DmarcOptions['subdomainPolicy']) })}
            />
          </div>
          <input className="input" value={dmarc.rua} onChange={(event) => setDmarc({ ...dmarc, rua: event.target.value })} placeholder={t('Aggregate reports to (rua), e.g. dmarc@example.com')} spellCheck={false} />
          <input className="input" value={dmarc.ruf} onChange={(event) => setDmarc({ ...dmarc, ruf: event.target.value })} placeholder={t('Forensic reports to (ruf, optional)')} spellCheck={false} />
          <label className="flex items-center gap-2 text-[12px] text-muted">
            {t('Apply to')}
            <input className="input h-8 w-20 py-0" type="number" min={0} max={100} value={dmarc.pct} onChange={(event) => setDmarc({ ...dmarc, pct: Number(event.target.value) })} />%
          </label>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={dmarc.adkim === 's' ? 'chip chip-active' : 'chip'} aria-pressed={dmarc.adkim === 's'} onClick={() => setDmarc({ ...dmarc, adkim: dmarc.adkim === 's' ? 'r' : 's' })}>
              {t('Strict DKIM alignment')}
            </button>
            <button type="button" className={dmarc.aspf === 's' ? 'chip chip-active' : 'chip'} aria-pressed={dmarc.aspf === 's'} onClick={() => setDmarc({ ...dmarc, aspf: dmarc.aspf === 's' ? 'r' : 's' })}>
              {t('Strict SPF alignment')}
            </button>
          </div>
        </div>
        <div className="mt-3 space-y-2">
          <OutputBox label="TXT at _dmarc" value={dmarcResult.record} />
          <Warnings items={dmarcResult.warnings} />
        </div>
      </Panel>
    </div>
  );
}
