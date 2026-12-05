import { describe, expect, it } from 'vitest';
import { analyzeMac, buildDmarc, buildSpf, embeddedIPv4, exportCidrs, ip6Arpa, mergeCidrs, splitPrefix } from './netcalc';

describe('mergeCidrs', () => {
  it('merges adjacent and overlapping IPv4 blocks', () => {
    const result = mergeCidrs('10.0.0.0/25\n10.0.0.128/25\n10.0.1.0/24 10.0.0.5');
    expect(result.cidrs).toEqual(['10.0.0.0/23']);
    expect(result.addresses[4]).toBe(512n);
  });
  it('converts ranges and handles IPv6', () => {
    expect(mergeCidrs('192.168.0.1-192.168.0.6').cidrs).toEqual(['192.168.0.1/32', '192.168.0.2/31', '192.168.0.4/31', '192.168.0.6/32']);
    expect(mergeCidrs('2001:db8::/33, 2001:db8:8000::/33').cidrs).toEqual(['2001:db8::/32']);
  });
  it('reports bad lines', () => {
    expect(mergeCidrs('nope\n1.1.1.1').errors).toHaveLength(1);
  });
  it('exports firewall rules', () => {
    expect(exportCidrs(['1.2.3.0/24'], 'iptables')).toContain('-s 1.2.3.0/24 -j DROP');
    expect(exportCidrs(['1.2.3.0/24'], 'nginx', 'allow')).toContain('allow 1.2.3.0/24;');
  });
});

describe('IPv6 helpers', () => {
  it('builds ip6.arpa names', () => {
    expect(ip6Arpa('2001:db8::1')).toBe('1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa');
  });
  it('splits prefixes', () => {
    const { subnets, total } = splitPrefix('2001:db8::/48', 64, 2);
    expect(total).toBe(65536n);
    expect(subnets).toEqual(['2001:db8::/64', '2001:db8:0:1::/64']);
  });
  it('finds embedded IPv4', () => {
    expect(embeddedIPv4('::ffff:192.0.2.1')).toEqual({ kind: 'IPv4-mapped', ipv4: '192.0.2.1' });
    expect(embeddedIPv4('2002:c000:0201::1')?.ipv4).toBe('192.0.2.1');
  });
});

describe('analyzeMac', () => {
  it('formats and derives EUI-64', () => {
    const mac = analyzeMac('00-1a-2b-3c-4d-5e');
    expect(mac.normalized).toBe('00:1A:2B:3C:4D:5E');
    expect(mac.eui64).toBe('021a:2bff:fe3c:4d5e');
    expect(mac.linkLocal).toBe('fe80::21a:2bff:fe3c:4d5e');
    expect(mac.local).toBe(false);
  });
});

describe('SPF and DMARC', () => {
  it('builds SPF', () => {
    const spf = buildSpf({ mx: true, a: false, ip4: ['203.0.113.0/24'], ip6: [], include: ['_spf.google.com'], all: '-all' });
    expect(spf.record).toBe('v=spf1 mx ip4:203.0.113.0/24 include:_spf.google.com -all');
    expect(spf.lookups).toBe(2);
  });
  it('builds DMARC', () => {
    const dmarc = buildDmarc({ policy: 'reject', subdomainPolicy: '', pct: 100, rua: 'dmarc@example.com', ruf: '', adkim: 's', aspf: 'r' });
    expect(dmarc.record).toBe('v=DMARC1; p=reject; rua=mailto:dmarc@example.com; adkim=s');
    expect(dmarc.warnings).toEqual([]);
  });
});
