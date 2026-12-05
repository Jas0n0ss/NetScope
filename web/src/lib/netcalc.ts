/**
 * CIDR aggregation and firewall export, IPv6 helpers, MAC address analysis and
 * SPF / DMARC record builders. Pure functions; BigInt handles IPv6 math.
 */

import { formatIPv6, ipv4ToInt, intToIPv4, isIPv4, parseIPv6 } from './tools';

/* --------------------------------- CIDR --------------------------------- */

export type Family = 4 | 6;
export type Range = { family: Family; start: bigint; end: bigint };

const BITS: Record<Family, number> = { 4: 32, 6: 128 };

function toBig(address: string): { family: Family; value: bigint } | null {
  const trimmed = address.trim();
  if (isIPv4(trimmed)) return { family: 4, value: BigInt(ipv4ToInt(trimmed) as number) };
  const groups = parseIPv6(trimmed);
  if (!groups) return null;
  return { family: 6, value: groups.reduce((acc, group) => (acc << 16n) | BigInt(group), 0n) };
}

export function fromBig(family: Family, value: bigint): string {
  if (family === 4) return intToIPv4(Number(value)) as string;
  const groups: number[] = [];
  for (let index = 7; index >= 0; index -= 1) groups.push(Number((value >> BigInt(index * 16)) & 0xffffn));
  return formatIPv6(groups);
}

/** Parse one entry: CIDR, single address, or "start - end" range. */
export function parseEntry(raw: string): Range {
  const value = raw.trim();
  const dash = value.match(/^(.+?)\s*[-–]\s*(.+)$/);
  if (dash && !value.includes('/')) {
    const start = toBig(dash[1]);
    const end = toBig(dash[2]);
    if (!start || !end || start.family !== end.family) throw new Error(`Invalid range: ${value}`);
    if (end.value < start.value) throw new Error(`Range ends before it starts: ${value}`);
    return { family: start.family, start: start.value, end: end.value };
  }
  const [address, prefixRaw] = value.split('/');
  const parsed = toBig(address);
  if (!parsed) throw new Error(`Not an IP address or CIDR: ${value}`);
  const bits = BITS[parsed.family];
  const prefix = prefixRaw === undefined ? bits : Number(prefixRaw);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > bits) throw new Error(`Bad prefix length: ${value}`);
  const hostBits = BigInt(bits - prefix);
  const start = (parsed.value >> hostBits) << hostBits;
  return { family: parsed.family, start, end: start + (1n << hostBits) - 1n };
}

/** Split an inclusive range into the minimal list of CIDR blocks. */
export function rangeToCidrs(range: Range): string[] {
  const bits = BITS[range.family];
  const out: string[] = [];
  let start = range.start;
  while (start <= range.end) {
    let size = 0;
    // grow the block while it stays aligned and inside the range
    while (size < bits) {
      const next = size + 1;
      const mask = (1n << BigInt(next)) - 1n;
      if ((start & mask) !== 0n || start + mask > range.end) break;
      size = next;
    }
    out.push(`${fromBig(range.family, start)}/${bits - size}`);
    start += 1n << BigInt(size);
  }
  return out;
}

export type MergeResult = { cidrs: string[]; ranges: Range[]; errors: string[]; inputCount: number; addresses: { 4: bigint; 6: bigint } };

/** Merge overlapping and adjacent entries and return the minimal CIDR list, IPv4 first. */
export function mergeCidrs(text: string): MergeResult {
  const errors: string[] = [];
  const parsed: Range[] = [];
  const entries = text
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry && !entry.startsWith('#'));
  // re-join "a - b" ranges that the split separated
  const joined: string[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    if (entries[index + 1] === '-' && entries[index + 2]) {
      joined.push(`${entries[index]}-${entries[index + 2]}`);
      index += 2;
    } else joined.push(entries[index]);
  }
  for (const entry of joined) {
    try {
      parsed.push(parseEntry(entry));
    } catch (error) {
      errors.push((error as Error).message);
    }
  }
  const merged: Range[] = [];
  for (const family of [4, 6] as Family[]) {
    const list = parsed.filter((range) => range.family === family).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
    for (const range of list) {
      const last = merged[merged.length - 1];
      if (last && last.family === family && range.start <= last.end + 1n) {
        if (range.end > last.end) last.end = range.end;
      } else merged.push({ ...range });
    }
  }
  const addresses = { 4: 0n, 6: 0n };
  merged.forEach((range) => (addresses[range.family] += range.end - range.start + 1n));
  return { cidrs: merged.flatMap(rangeToCidrs), ranges: merged, errors, inputCount: joined.length, addresses };
}

export type ExportFormat = 'plain' | 'iptables' | 'nftables' | 'nginx' | 'apache' | 'cisco' | 'aws' | 'cloudflare';

export const EXPORT_FORMATS: { id: ExportFormat; label: string }[] = [
  { id: 'plain', label: 'Plain list' },
  { id: 'iptables', label: 'iptables / ip6tables' },
  { id: 'nftables', label: 'nftables set' },
  { id: 'nginx', label: 'nginx allow / deny' },
  { id: 'apache', label: 'Apache Require ip' },
  { id: 'cisco', label: 'Cisco ACL' },
  { id: 'aws', label: 'AWS security group (JSON)' },
  { id: 'cloudflare', label: 'Cloudflare expression' },
];

function ciscoWildcard(cidr: string): string | null {
  const [address, prefix] = cidr.split('/');
  if (!isIPv4(address)) return null;
  const mask = Number(prefix) === 0 ? 0 : (0xffffffff << (32 - Number(prefix))) >>> 0;
  return `${address} ${intToIPv4(~mask >>> 0)}`;
}

export function exportCidrs(cidrs: string[], format: ExportFormat, action: 'allow' | 'deny' = 'deny'): string {
  const v4 = cidrs.filter((cidr) => !cidr.includes(':'));
  const v6 = cidrs.filter((cidr) => cidr.includes(':'));
  switch (format) {
    case 'plain':
      return cidrs.join('\n');
    case 'iptables': {
      const target = action === 'allow' ? 'ACCEPT' : 'DROP';
      return [...v4.map((cidr) => `iptables -A INPUT -s ${cidr} -j ${target}`), ...v6.map((cidr) => `ip6tables -A INPUT -s ${cidr} -j ${target}`)].join('\n');
    }
    case 'nftables': {
      const verdict = action === 'allow' ? 'accept' : 'drop';
      const lines: string[] = [];
      if (v4.length) lines.push(`set netscope_v4 { type ipv4_addr; flags interval; elements = { ${v4.join(', ')} } }`);
      if (v6.length) lines.push(`set netscope_v6 { type ipv6_addr; flags interval; elements = { ${v6.join(', ')} } }`);
      if (v4.length) lines.push(`ip saddr @netscope_v4 ${verdict}`);
      if (v6.length) lines.push(`ip6 saddr @netscope_v6 ${verdict}`);
      return lines.join('\n');
    }
    case 'nginx':
      return [...cidrs.map((cidr) => `${action} ${cidr};`), action === 'allow' ? 'deny all;' : ''].filter(Boolean).join('\n');
    case 'apache':
      return action === 'allow'
        ? `Require ip ${cidrs.join(' ')}`
        : ['<RequireAll>', '  Require all granted', ...cidrs.map((cidr) => `  Require not ip ${cidr}`), '</RequireAll>'].join('\n');
    case 'cisco': {
      const verb = action === 'allow' ? 'permit' : 'deny';
      const lines = v4.map((cidr) => ` ${verb} ip ${ciscoWildcard(cidr)} any`);
      const v6lines = v6.map((cidr) => ` ${verb} ipv6 ${cidr} any`);
      return [
        ...(lines.length ? ['ip access-list extended NETSCOPE', ...lines, action === 'deny' ? ' permit ip any any' : ''] : []),
        ...(v6lines.length ? ['ipv6 access-list NETSCOPE6', ...v6lines, action === 'deny' ? ' permit ipv6 any any' : ''] : []),
      ]
        .filter(Boolean)
        .join('\n');
    }
    case 'aws':
      return JSON.stringify(
        {
          IpPermissions: [
            {
              IpProtocol: '-1',
              IpRanges: v4.map((cidr) => ({ CidrIp: cidr, Description: 'netscope' })),
              Ipv6Ranges: v6.map((cidr) => ({ CidrIpv6: cidr, Description: 'netscope' })),
            },
          ],
        },
        null,
        2,
      );
    case 'cloudflare':
      return `(ip.src in {${cidrs.join(' ')}})`;
  }
}

/* --------------------------------- IPv6 --------------------------------- */

/** RFC 4193 unique local /48: fd00::/8 + 40 random bits. */
export function generateUla(random: Uint8Array = crypto.getRandomValues(new Uint8Array(5))): string {
  const hex = Array.from(random, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `fd${hex.slice(0, 2)}:${hex.slice(2, 6)}:${hex.slice(6, 10)}::/48`;
}

export function ip6Arpa(address: string): string | null {
  const groups = parseIPv6(address);
  if (!groups) return null;
  return groups
    .map((group) => group.toString(16).padStart(4, '0'))
    .join('')
    .split('')
    .reverse()
    .join('.')
    .concat('.ip6.arpa');
}

/** First `limit` subnets of `newPrefix` inside a CIDR (IPv4 or IPv6). */
export function splitPrefix(cidr: string, newPrefix: number, limit = 16): { subnets: string[]; total: bigint } {
  const range = parseEntry(cidr);
  const bits = BITS[range.family];
  const prefix = bits - Math.log2(Number(range.end - range.start + 1n));
  if (!Number.isInteger(newPrefix) || newPrefix < prefix || newPrefix > bits) {
    throw new Error(`The new prefix must be between /${prefix} and /${bits}.`);
  }
  const step = 1n << BigInt(bits - newPrefix);
  const total = 1n << BigInt(newPrefix - prefix);
  const subnets: string[] = [];
  for (let index = 0n; index < total && index < BigInt(limit); index += 1n) {
    subnets.push(`${fromBig(range.family, range.start + index * step)}/${newPrefix}`);
  }
  return { subnets, total };
}

/** IPv4 embedded in common IPv6 transition formats (mapped, 6to4, NAT64, Teredo). */
export function embeddedIPv4(address: string): { kind: string; ipv4: string } | null {
  const groups = parseIPv6(address);
  if (!groups) return null;
  const v4 = (high: number, low: number) => `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) return { kind: 'IPv4-mapped', ipv4: v4(groups[6], groups[7]) };
  if (groups[0] === 0x2002) return { kind: '6to4', ipv4: v4(groups[1], groups[2]) };
  if (groups[0] === 0x64 && groups[1] === 0xff9b) return { kind: 'NAT64 (64:ff9b::/96)', ipv4: v4(groups[6], groups[7]) };
  if (groups[0] === 0x2001 && groups[1] === 0) return { kind: 'Teredo client', ipv4: v4(groups[6] ^ 0xffff, groups[7] ^ 0xffff) };
  return null;
}

/* --------------------------------- MAC --------------------------------- */

export type MacInfo = {
  normalized: string;
  formats: { label: string; value: string }[];
  oui: string;
  multicast: boolean;
  local: boolean;
  eui64: string;
  linkLocal: string;
};

export function analyzeMac(input: string): MacInfo {
  const hex = input.trim().replace(/[^0-9a-f]/gi, '').toLowerCase();
  if (hex.length !== 12) throw new Error('A MAC address has 12 hex digits, e.g. 00:1A:2B:3C:4D:5E.');
  const bytes = hex.match(/../g)!;
  const first = parseInt(bytes[0], 16);
  const eui = [(first ^ 0x02).toString(16).padStart(2, '0'), bytes[1], bytes[2], 'ff', 'fe', bytes[3], bytes[4], bytes[5]];
  const eui64 = [0, 2, 4, 6].map((index) => eui[index] + eui[index + 1]).join(':');
  const linkLocal = formatIPv6(['fe80', '0', '0', '0', ...[0, 2, 4, 6].map((index) => eui[index] + eui[index + 1])].map((group) => parseInt(group, 16)));
  return {
    normalized: bytes.join(':').toUpperCase(),
    formats: [
      { label: 'Colon (IEEE)', value: bytes.join(':').toUpperCase() },
      { label: 'Hyphen (Windows)', value: bytes.join('-').toUpperCase() },
      { label: 'Dot (Cisco)', value: [0, 4, 8].map((index) => hex.slice(index, index + 4)).join('.') },
      { label: 'Bare', value: hex },
    ],
    oui: bytes.slice(0, 3).join(':').toUpperCase(),
    multicast: (first & 1) === 1,
    local: (first & 2) === 2,
    eui64,
    linkLocal,
  };
}

/* ---------------------------- SPF and DMARC ---------------------------- */

export type SpfOptions = {
  mx: boolean;
  a: boolean;
  ip4: string[];
  ip6: string[];
  include: string[];
  all: '-all' | '~all' | '?all';
};

export const SPF_PROVIDERS: { label: string; include: string }[] = [
  { label: 'Google Workspace', include: '_spf.google.com' },
  { label: 'Microsoft 365', include: 'spf.protection.outlook.com' },
  { label: 'Zoho Mail', include: 'zoho.com' },
  { label: 'Tencent Exmail', include: 'spf.mail.qq.com' },
  { label: 'Alibaba Mail', include: 'spf.mxhichina.com' },
  { label: 'Amazon SES', include: 'amazonses.com' },
  { label: 'SendGrid', include: 'sendgrid.net' },
  { label: 'Mailgun', include: 'mailgun.org' },
  { label: 'Mailchimp', include: 'servers.mcsv.net' },
];

export function buildSpf(options: SpfOptions): { record: string; lookups: number; warnings: string[] } {
  const parts = ['v=spf1'];
  if (options.a) parts.push('a');
  if (options.mx) parts.push('mx');
  options.ip4.filter(Boolean).forEach((value) => parts.push(`ip4:${value.trim()}`));
  options.ip6.filter(Boolean).forEach((value) => parts.push(`ip6:${value.trim()}`));
  options.include.filter(Boolean).forEach((value) => parts.push(`include:${value.trim()}`));
  parts.push(options.all);
  const record = parts.join(' ');
  // a, mx and each include cost one DNS lookup; includes usually nest more.
  const lookups = Number(options.a) + Number(options.mx) + options.include.filter(Boolean).length;
  const warnings: string[] = [];
  if (lookups > 10) warnings.push('More than 10 DNS lookups: receivers will return permerror.');
  else if (lookups > 7) warnings.push('Close to the 10-lookup limit once nested includes are counted.');
  if (record.length > 255) warnings.push('Longer than 255 characters: publish it as several quoted strings.');
  if (options.all === '?all') warnings.push('?all is neutral and gives no protection.');
  return { record, lookups, warnings };
}

export type DmarcOptions = {
  policy: 'none' | 'quarantine' | 'reject';
  subdomainPolicy: '' | 'none' | 'quarantine' | 'reject';
  pct: number;
  rua: string;
  ruf: string;
  adkim: 'r' | 's';
  aspf: 'r' | 's';
};

export function buildDmarc(options: DmarcOptions): { record: string; warnings: string[] } {
  const tags = [`v=DMARC1`, `p=${options.policy}`];
  if (options.subdomainPolicy) tags.push(`sp=${options.subdomainPolicy}`);
  if (options.pct < 100) tags.push(`pct=${Math.max(0, Math.min(100, Math.round(options.pct)))}`);
  const mailto = (value: string) =>
    value
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((address) => (address.startsWith('mailto:') ? address : `mailto:${address}`))
      .join(',');
  if (options.rua.trim()) tags.push(`rua=${mailto(options.rua)}`);
  if (options.ruf.trim()) tags.push(`ruf=${mailto(options.ruf)}`);
  if (options.adkim === 's') tags.push('adkim=s');
  if (options.aspf === 's') tags.push('aspf=s');
  const warnings: string[] = [];
  if (options.policy === 'none') warnings.push('p=none only monitors; move to quarantine or reject once reports look clean.');
  if (!options.rua.trim()) warnings.push('Without rua you receive no aggregate reports.');
  return { record: tags.join('; '), warnings };
}
