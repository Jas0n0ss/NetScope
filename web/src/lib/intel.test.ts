import { describe, expect, it } from 'vitest';
import { classifyListing, dnsblName, parseAsn, probeRequest, summarizeProbe } from './intel';

describe('globalping requests', () => {
  it('builds ping, tcp, http and dns measurements', () => {
    expect(probeRequest('ping', 'https://github.com/x')).toMatchObject({ type: 'ping', target: 'github.com' });
    expect(probeRequest('tcp', 'example.com:443')).toMatchObject({ type: 'ping', target: 'example.com', measurementOptions: { protocol: 'TCP', port: 443 } });
    expect(() => probeRequest('tcp', 'example.com')).toThrow(/host:port/);
    expect(probeRequest('http', 'http://example.com:8080/a?b=1')).toMatchObject({
      type: 'http',
      target: 'example.com',
      measurementOptions: { protocol: 'HTTP', port: 8080, request: { method: 'HEAD', path: '/a', query: 'b=1' } },
    });
    expect(probeRequest('dns', 'example.com.')).toMatchObject({ type: 'dns', target: 'example.com' });
  });

  it('summarises results', () => {
    const probe = { country: 'JP', city: 'Tokyo', asn: 2516, network: 'KDDI' };
    const rows = summarizeProbe('dns', [
      { probe, result: { status: 'finished', answers: [{ type: 'A', value: '1.2.3.4', ttl: 60 }], timings: { total: 12.4 } } },
      { probe, result: { status: 'in-progress', rawOutput: '' } },
      { probe, result: { status: 'failed', rawOutput: 'resolve failed\nSERVFAIL' } },
    ]);
    expect(rows.map((row) => row.state)).toEqual(['ok', 'pending', 'fail']);
    expect(rows[0]).toMatchObject({ summary: '1.2.3.4', detail: 'TTL 60', node: { country_code: 'jp', asn: 'AS2516' } });
    expect(rows[2].summary).toBe('SERVFAIL');
    const ping = summarizeProbe('ping', [{ probe, result: { status: 'finished', resolvedAddress: '1.1.1.1', stats: { avg: 3.6, rcv: 3, total: 3, loss: 0 } } }]);
    expect(ping[0]).toMatchObject({ state: 'ok', ms: 4, summary: '3/3 replies' });
  });
});

describe('routing and blocklists', () => {
  it('parses ASNs and DNSBL names', () => {
    expect(parseAsn('AS13335')).toBe(13335);
    expect(parseAsn('1.1.1.1')).toBeNull();
    expect(dnsblName('127.0.0.2')).toBe('2.0.0.127');
    expect(classifyListing('zen.spamhaus.org', ['127.255.255.254'])).toBe('refused');
    expect(classifyListing('bl.spamcop.net', ['127.0.0.2'])).toBe('listed');
    expect(classifyListing('multi.uribl.com', ['127.0.0.1'])).toBe('refused');
  });
});
