import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DnsResult } from './types';

const records = new Map<string, string[]>();

vi.mock('./net', () => ({
  ApiError: class extends Error {},
  dohQuery: vi.fn(async (name: string, type: string): Promise<DnsResult> => {
    const data = records.get(`${name} ${type}`) ?? [];
    return {
      name,
      type,
      resolver: 'test',
      resolverId: 'cloudflare',
      status: 0,
      statusText: 'NOERROR',
      truncated: false,
      answers: data.map((value) => ({ name, type: 0, typeName: type, ttl: 300, data: value })),
      authority: [],
      elapsedMs: 1,
    };
  }),
}));

const { auditEmail } = await import('./email');

beforeEach(() => records.clear());

describe('auditEmail', () => {
  it('scores a fully configured domain 100', async () => {
    records.set('example.com MX', ['10 mx.example.com.']);
    records.set('example.com TXT', ['"v=spf1 include:_spf.google.com -all"']);
    records.set('google._domainkey.example.com TXT', ['"v=DKIM1; k=rsa; p=MIIB"']);
    records.set('_dmarc.example.com TXT', ['"v=DMARC1; p=reject"']);
    records.set('_mta-sts.example.com TXT', ['"v=STSv1; id=1"']);
    records.set('_smtp._tls.example.com TXT', ['"v=TLSRPTv1; rua=mailto:t@example.com"']);
    records.set('default._bimi.example.com TXT', ['"v=BIMI1; l=https://example.com/logo.svg"']);
    const report = await auditEmail('Example.com');
    expect(report.score).toBe(100);
    expect(report.grade).toBe('A');
    expect(report.selector).toBe('google');
  });

  it('auto-discovers several DKIM selectors', async () => {
    records.set('selector1._domainkey.example.com TXT', ['"v=DKIM1; p=AAA"']);
    records.set('selector2._domainkey.example.com TXT', ['"v=DKIM1; p=BBB"']);
    const report = await auditEmail('example.com', 'auto');
    const dkim = report.checks.find((check) => check.id === 'dkim')!;
    expect(dkim.status).toBe('pass');
    expect(dkim.records).toHaveLength(2);
  });

  it('penalizes duplicate SPF records and a monitoring-only DMARC policy', async () => {
    records.set('example.com TXT', ['"v=spf1 -all"', '"v=spf1 ~all"']);
    records.set('_dmarc.example.com TXT', ['"v=DMARC1; p=none"']);
    const report = await auditEmail('example.com', 'nope');
    expect(report.checks.find((check) => check.id === 'spf')).toMatchObject({ status: 'warn', earned: 15 });
    expect(report.checks.find((check) => check.id === 'dmarc')).toMatchObject({ status: 'warn', earned: 10 });
    expect(report.checks.find((check) => check.id === 'dkim')).toMatchObject({ status: 'fail' });
  });
});
