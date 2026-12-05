/**
 * Domain health report: one pass over DNS, registry (RDAP), email
 * authentication and — when the inspector API is reachable — the website and
 * its certificate. `scoreReport` is pure so it can be unit-tested.
 */

import { auditEmail, type EmailReport } from './email';
import { dohQuery, inspectWebsite, rdapLookup } from './net';
import { auditHeaders } from './tools';
import { daysBetween } from './format';
import { emailDetail, headerDetail, type TFn } from './i18n';
import type { DnsResult, HeaderAudit, RdapResult } from './types';
import { isTlsDetails, type InspectResponse } from '../../shared/api';

export type Severity = 'pass' | 'warn' | 'fail';
export type SectionId = 'dns' | 'registry' | 'email' | 'web';

export type Finding = {
  id: string;
  section: SectionId;
  severity: Severity;
  /** English template, translated with `vars` at render time. */
  title: string;
  vars?: Record<string, string | number>;
};

export type SectionScore = { id: SectionId; label: string; score: number | null; grade: string; note?: string };

export type DnsSnapshot = {
  a: string[];
  aaaa: string[];
  ns: string[];
  mx: string[];
  caa: string[];
  dnssec: boolean | null;
};

export type ReportInputs = {
  domain: string;
  dns: DnsSnapshot | null;
  rdap: RdapResult | null;
  email: EmailReport | null;
  web: InspectResponse | null;
  webError: string | null;
  apiOnline: boolean;
  now?: Date;
};

export type HealthReport = ReportInputs & {
  generatedAt: string;
  elapsedMs: number;
  webAudit: HeaderAudit | null;
  overall: { score: number; grade: string };
  sections: SectionScore[];
  findings: Finding[];
};

const SECTION_WEIGHTS: Record<SectionId, number> = { dns: 25, registry: 15, email: 30, web: 30 };
const SECTION_LABELS: Record<SectionId, string> = { dns: 'DNS', registry: 'Registry', email: 'Email', web: 'Website' };

export const gradeFor = (score: number): string =>
  score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';

export function normalizeDomain(raw: string): string {
  const value = raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z\d+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '');
  if (!value || !value.includes('.') || /\s/.test(value)) {
    throw new Error('Enter a domain, for example example.com.');
  }
  return value;
}

const dataOf = (result: DnsResult | null, type: string): string[] =>
  (result?.answers ?? []).filter((answer) => answer.typeName === type).map((answer) => answer.data.replace(/\.$/, ''));

async function dnsSnapshot(domain: string): Promise<DnsSnapshot> {
  const query = (type: string) => dohQuery(domain, type).catch(() => null);
  const [a, aaaa, ns, mx, caa, ds] = await Promise.all([
    query('A'),
    query('AAAA'),
    query('NS'),
    query('MX'),
    query('CAA'),
    query('DS'),
  ]);
  return {
    a: dataOf(a, 'A'),
    aaaa: dataOf(aaaa, 'AAAA'),
    ns: dataOf(ns, 'NS'),
    mx: dataOf(mx, 'MX').map((value) => value.replace(/^\d+\s+/, '')),
    caa: dataOf(caa, 'CAA'),
    dnssec: ds ? dataOf(ds, 'DS').length > 0 : null,
  };
}

async function registry(domain: string): Promise<RdapResult | null> {
  // RDAP only knows registered domains: retry without the leftmost label for subdomains.
  const labels = domain.split('.');
  for (let index = 0; index < Math.min(labels.length - 1, 3); index += 1) {
    try {
      return await rdapLookup('domain', labels.slice(index).join('.'));
    } catch {
      /* try the parent */
    }
  }
  return null;
}

export async function buildHealthReport(rawDomain: string, apiOnline: boolean): Promise<HealthReport> {
  const domain = normalizeDomain(rawDomain);
  const started = performance.now();
  const [dns, rdap, email, website] = await Promise.all([
    dnsSnapshot(domain).catch(() => null),
    registry(domain),
    auditEmail(domain).catch(() => null),
    apiOnline
      ? inspectWebsite(`https://${domain}/`).then(
          (web) => ({ web, error: null as string | null }),
          (error: Error) => ({ web: null, error: error.message }),
        )
      : Promise.resolve({ web: null, error: null as string | null }),
  ]);
  return scoreReport(
    { domain, dns, rdap, email, web: website.web, webError: website.error, apiOnline },
    Math.round(performance.now() - started),
  );
}

export function scoreReport(inputs: ReportInputs, elapsedMs = 0): HealthReport {
  const now = inputs.now ?? new Date();
  const findings: Finding[] = [];
  const add = (section: SectionId, id: string, severity: Severity, title: string, vars?: Finding['vars']) =>
    findings.push({ id: `${section}:${id}`, section, severity, title, vars });

  /* DNS */
  let dnsScore: number | null = null;
  if (inputs.dns) {
    const { a, aaaa, ns, caa, dnssec } = inputs.dns;
    let earned = 0;
    if (a.length || aaaa.length) {
      earned += 40;
      add('dns', 'address', 'pass', 'Resolves to {n} address(es)', { n: a.length + aaaa.length });
    } else add('dns', 'address', 'fail', 'No A or AAAA record — the name does not resolve');
    if (aaaa.length) {
      earned += 15;
      add('dns', 'ipv6', 'pass', 'IPv6 (AAAA) is published');
    } else add('dns', 'ipv6', 'warn', 'No IPv6 (AAAA) record');
    if (ns.length >= 2) {
      earned += 15;
      add('dns', 'ns', 'pass', '{n} authoritative nameservers', { n: ns.length });
    } else add('dns', 'ns', 'warn', 'Fewer than two nameservers returned for this name');
    if (caa.length) {
      earned += 15;
      add('dns', 'caa', 'pass', 'CAA restricts which CAs may issue certificates');
    } else add('dns', 'caa', 'warn', 'No CAA record — any CA may issue certificates');
    if (dnssec) {
      earned += 15;
      add('dns', 'dnssec', 'pass', 'DNSSEC is enabled (DS record at the parent)');
    } else add('dns', 'dnssec', 'warn', 'DNSSEC is not enabled');
    dnsScore = earned;
  }

  /* Registry */
  let registryScore: number | null = null;
  if (inputs.rdap) {
    let earned = 0;
    const days = daysBetween(inputs.rdap.events.expiration, now);
    if (days === null) {
      earned += 60;
      add('registry', 'expiry', 'warn', 'Registry does not publish an expiry date');
    } else if (days < 0) {
      add('registry', 'expiry', 'fail', 'Domain registration expired {n} days ago', { n: -days });
    } else if (days < 30) {
      earned += 20;
      add('registry', 'expiry', 'fail', 'Domain expires in {n} days — renew now', { n: days });
    } else if (days < 60) {
      earned += 50;
      add('registry', 'expiry', 'warn', 'Domain expires in {n} days', { n: days });
    } else {
      earned += 70;
      add('registry', 'expiry', 'pass', 'Domain is registered for another {n} days', { n: days });
    }
    if (inputs.rdap.statuses.some((status) => /transfer\s*prohibited/i.test(status))) {
      earned += 30;
      add('registry', 'lock', 'pass', 'Transfer lock is on');
    } else add('registry', 'lock', 'warn', 'No transfer lock — ask the registrar to enable it');
    registryScore = earned;
  }

  /* Email */
  let emailScore: number | null = null;
  if (inputs.email) {
    emailScore = inputs.email.score;
    for (const check of inputs.email.checks) {
      add('email', check.id, check.status, check.status === 'pass' ? '{name} is configured' : '{name}: {detail}', {
        name: check.name,
        detail: check.detail,
      });
    }
  }

  /* Website */
  let webScore: number | null = null;
  let webAudit: HeaderAudit | null = null;
  if (inputs.web) {
    const web = inputs.web;
    webAudit = auditHeaders(web.headers || {}, { https: Boolean(web.https) });
    let base = 0;
    if (web.status >= 200 && web.status < 400) {
      base += 20;
      add('web', 'status', 'pass', 'Homepage answers HTTP {status}', { status: web.status });
    } else add('web', 'status', 'fail', 'Homepage answers HTTP {status}', { status: web.status });
    if (web.https) {
      base += 20;
      add('web', 'https', 'pass', 'Served over HTTPS');
    } else add('web', 'https', 'fail', 'Final page is served over plain HTTP');
    const tlsDays = isTlsDetails(web.tls) ? daysBetween(web.tls.valid_to, now) : null;
    if (tlsDays === null) {
      base += 10;
    } else if (tlsDays < 0) {
      add('web', 'tls', 'fail', 'TLS certificate expired {n} days ago', { n: -tlsDays });
    } else if (tlsDays < 14) {
      base += 5;
      add('web', 'tls', 'fail', 'TLS certificate expires in {n} days', { n: tlsDays });
    } else if (tlsDays < 30) {
      base += 15;
      add('web', 'tls', 'warn', 'TLS certificate expires in {n} days', { n: tlsDays });
    } else {
      base += 20;
      add('web', 'tls', 'pass', 'TLS certificate valid for {n} more days', { n: tlsDays });
    }
    for (const check of webAudit.checks) {
      if (check.status !== 'pass') add('web', check.id, check.status, 'Missing security header: {name}', { name: check.name });
    }
    add('web', 'headers', webAudit.score >= 75 ? 'pass' : webAudit.score >= 40 ? 'warn' : 'fail', 'Security headers score {score}/100', {
      score: webAudit.score,
    });
    // 60 points from availability/TLS, 40 from the header audit.
    webScore = Math.round(base + webAudit.score * 0.4);
  } else if (inputs.webError) {
    add('web', 'unreachable', 'fail', 'Website could not be inspected: {detail}', { detail: inputs.webError });
    webScore = 0;
  }

  const raw: Record<SectionId, number | null> = { dns: dnsScore, registry: registryScore, email: emailScore, web: webScore };
  const sections: SectionScore[] = (Object.keys(raw) as SectionId[]).map((id) => ({
    id,
    label: SECTION_LABELS[id],
    score: raw[id],
    grade: raw[id] === null ? '—' : gradeFor(raw[id] as number),
    note: raw[id] === null ? (id === 'web' && !inputs.apiOnline ? 'Inspector API offline' : 'No data') : undefined,
  }));

  const scored = sections.filter((section) => section.score !== null);
  const weight = scored.reduce((sum, section) => sum + SECTION_WEIGHTS[section.id], 0);
  const score = weight
    ? Math.round(scored.reduce((sum, section) => sum + (section.score as number) * SECTION_WEIGHTS[section.id], 0) / weight)
    : 0;

  const order: Record<Severity, number> = { fail: 0, warn: 1, pass: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);

  return {
    ...inputs,
    generatedAt: now.toISOString(),
    elapsedMs,
    webAudit,
    overall: { score, grade: gradeFor(score) },
    sections,
    findings,
  };
}

/** Translate a finding, including the email/header detail strings that carry their own patterns. */
export function findingText(finding: Finding, t: TFn): string {
  const vars = { ...(finding.vars ?? {}) };
  if (typeof vars.detail === 'string') {
    vars.detail = finding.section === 'email' ? emailDetail(vars.detail, t) : headerDetail(vars.detail, t);
  }
  return t(finding.title, vars);
}

export const sectionLabel = (id: SectionId): string => SECTION_LABELS[id];

export function reportToMarkdown(report: HealthReport, t: TFn): string {
  const icon: Record<Severity, string> = { fail: '✗', warn: '!', pass: '✓' };
  const lines = [
    `# ${t('Domain health report')}: ${report.domain}`,
    '',
    `${t('Overall')}: **${report.overall.score}/100 (${report.overall.grade})** · ${new Date(report.generatedAt).toLocaleString()}`,
    '',
    `| ${t('Section')} | ${t('Score')} |`,
    '| --- | --- |',
    ...report.sections.map((section) => `| ${t(section.label)} | ${section.score === null ? t(section.note ?? 'No data') : `${section.score} (${section.grade})`} |`),
    '',
    `## ${t('Findings')}`,
    '',
    ...report.findings.map((finding) => `- ${icon[finding.severity]} **${t(SECTION_LABELS[finding.section])}** · ${findingText(finding, t)}`),
    '',
    `_${t('Generated by NetScope')}_`,
  ];
  return lines.join('\n');
}
