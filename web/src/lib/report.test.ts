import { describe, expect, it } from 'vitest';
import { normalizeDomain, scoreReport, type ReportInputs } from './report';
import type { EmailReport } from './email';
import type { RdapResult } from './types';

const now = new Date('2026-01-01T00:00:00Z');
const inDays = (days: number) => new Date(now.getTime() + days * 86400000).toISOString();

const rdap = (expiresInDays: number, statuses = ['client transfer prohibited']): RdapResult =>
  ({ kind: 'domain', value: 'example.com', statuses, events: { expiration: inDays(expiresInDays) } }) as unknown as RdapResult;

const email = (score: number): EmailReport =>
  ({ domain: 'example.com', score, grade: 'A', checks: [{ id: 'dmarc', name: 'DMARC', status: 'warn', detail: 'Policy p=none — reports only, no enforcement.' }] }) as unknown as EmailReport;

const base: ReportInputs = {
  domain: 'example.com',
  dns: { a: ['192.0.2.1'], aaaa: ['2001:db8::1'], ns: ['a.ns', 'b.ns'], mx: [], caa: ['0 issue "letsencrypt.org"'], dnssec: true },
  rdap: rdap(400),
  email: email(90),
  web: null,
  webError: null,
  apiOnline: false,
  now,
};

describe('normalizeDomain', () => {
  it('strips scheme, path, port and trailing dot', () => {
    expect(normalizeDomain(' HTTPS://Example.COM:8443/path?q=1 ')).toBe('example.com');
    expect(normalizeDomain('example.com.')).toBe('example.com');
  });
  it('rejects single labels', () => {
    expect(() => normalizeDomain('localhost')).toThrow();
  });
});

describe('scoreReport', () => {
  it('gives a perfect DNS and registry score to a well-configured domain', () => {
    const report = scoreReport(base);
    const byId = Object.fromEntries(report.sections.map((section) => [section.id, section.score]));
    expect(byId.dns).toBe(100);
    expect(byId.registry).toBe(100);
    expect(byId.web).toBeNull();
    // web is excluded from the weighting when it has no data
    expect(report.overall.score).toBe(Math.round((100 * 25 + 100 * 15 + 90 * 30) / 70));
  });

  it('flags an imminent expiry as a failure and sorts it first', () => {
    const report = scoreReport({ ...base, rdap: rdap(10, []) });
    expect(report.findings[0]).toMatchObject({ section: 'registry', severity: 'fail', vars: { n: 10 } });
    expect(report.findings.some((finding) => finding.id === 'registry:lock' && finding.severity === 'warn')).toBe(true);
  });

  it('scores the website from availability, TLS and headers', () => {
    const web = {
      status: 200,
      https: true,
      headers: { 'strict-transport-security': 'max-age=63072000', 'x-content-type-options': 'nosniff' },
      tls: { valid_to: inDays(20), subject: 'example.com' },
    } as never;
    const report = scoreReport({ ...base, web, apiOnline: true });
    const tls = report.findings.find((finding) => finding.id === 'web:tls');
    expect(tls).toMatchObject({ severity: 'warn', vars: { n: 20 } });
    const webScore = report.sections.find((section) => section.id === 'web')!.score!;
    expect(webScore).toBeGreaterThan(40);
    expect(webScore).toBeLessThan(100);
  });

  it('counts an unreachable website as zero', () => {
    const report = scoreReport({ ...base, apiOnline: true, webError: 'timeout' });
    expect(report.sections.find((section) => section.id === 'web')!.score).toBe(0);
  });
});
