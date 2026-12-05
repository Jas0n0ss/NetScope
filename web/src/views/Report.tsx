import { useState } from 'react';
import { ClipboardCheck, Download, FileText, Link2, Mail, Network, Printer, ShieldCheck } from 'lucide-react';
import { Badge, Busy, ErrorState, Gauge, KVGrid, Panel, SectionTitle, StatusDot } from '../components/ui';
import { toast } from '../components/toast';
import { buildHealthReport, findingText, reportToMarkdown, sectionLabel, type HealthReport, type SectionId } from '../lib/report';
import { copyText, downloadFile, fmtDate, cn } from '../lib/format';
import { goTo, setRouteParams, useRouteParams } from '../lib/route';
import { useT } from '../lib/i18n';

const PRESETS = ['github.com', 'cloudflare.com', 'example.com'];

const tone = (score: number | null) => (score === null ? 'mute' : score >= 75 ? 'good' : score >= 50 ? 'warn' : 'bad');

export function Report({ apiOnline }: { apiOnline: boolean }) {
  const t = useT();
  const [domain, setDomain] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<HealthReport | null>(null);
  const [showPassed, setShowPassed] = useState(false);

  useRouteParams('report', (params) => {
    const preset = params.get('domain');
    if (!preset) return;
    setDomain(preset);
    void run(preset);
  });

  async function run(target = domain) {
    if (!target.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const result = await buildHealthReport(target, apiOnline);
      setReport(result);
      setDomain(result.domain);
      setRouteParams('report', { domain: result.domain });
    } catch (reason) {
      setError(t((reason as Error).message));
      setReport(null);
    } finally {
      setLoading(false);
    }
  }

  const problems = report?.findings.filter((finding) => finding.severity !== 'pass') ?? [];
  const passed = report?.findings.filter((finding) => finding.severity === 'pass') ?? [];

  return (
    <div className="space-y-4">
      <SectionTitle
        kicker="audit"
        title="Domain health report"
        right={<span className="font-mono text-[10px] uppercase tracking-[0.14em] text-dim">{t('dns · registry · email · web')}</span>}
      />

      <Panel ticked label="target" title="Audit a domain" className="no-print">
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            void run();
          }}
        >
          <input
            className="input flex-1 text-[14px]"
            placeholder="example.com"
            aria-label={t('Domain')}
            value={domain}
            onChange={(event) => setDomain(event.target.value)}
            spellCheck={false}
            autoComplete="off"
            inputMode="url"
          />
          <button className="btn btn-primary px-6" disabled={loading}>
            <ClipboardCheck size={12} /> {loading ? t('Auditing') : t('Run report')}
          </button>
        </form>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="label">{t('try')}</span>
          {PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="chip"
              onClick={() => {
                setDomain(preset);
                void run(preset);
              }}
            >
              {preset}
            </button>
          ))}
        </div>
        <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
          {t(
            apiOnline
              ? 'One pass over DNS, registry data, email authentication, the homepage, its TLS certificate and security headers.'
              : 'The inspector API is offline, so the website and certificate checks will be skipped.',
          )}
        </p>
      </Panel>

      {loading && (
        <Panel>
          <Busy label={t('Running DNS, RDAP, email and website checks')} />
        </Panel>
      )}

      {error && <ErrorState message={error} />}

      {report && !loading && (
        <>
          <Panel
            label="summary"
            title={<span className="font-mono">{report.domain}</span>}
            actions={
              <div className="no-print flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  className="btn btn-ghost h-8"
                  onClick={async () => {
                    const ok = await copyText(window.location.href);
                    toast(t(ok ? 'Link copied' : 'Clipboard unavailable'), ok ? 'good' : 'bad');
                  }}
                >
                  <Link2 size={12} /> {t('Share link')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost h-8"
                  onClick={async () => {
                    const ok = await copyText(reportToMarkdown(report, t));
                    toast(t(ok ? 'Markdown copied' : 'Clipboard unavailable'), ok ? 'good' : 'bad');
                  }}
                >
                  <FileText size={12} /> {t('Copy Markdown')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost h-8"
                  onClick={() =>
                    downloadFile(`netscope-report-${report.domain}.json`, JSON.stringify(report, null, 2), 'application/json')
                  }
                >
                  <Download size={12} /> JSON
                </button>
                <button type="button" className="btn btn-ghost h-8" onClick={() => window.print()}>
                  <Printer size={12} /> {t('Print / PDF')}
                </button>
              </div>
            }
          >
            <div className="grid items-center gap-6 md:grid-cols-[auto_1fr]">
              <div className="flex flex-col items-center gap-2">
                <Gauge score={report.overall.score} grade={report.overall.grade} />
                <span className="label">{t('overall')}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                {report.sections.map((section) => (
                  <div key={section.id} className="border border-line bg-inset p-3">
                    <p className="label">{t(section.label)}</p>
                    <p className="mt-2 flex items-baseline gap-2 font-mono">
                      <span className="text-[24px] leading-none text-ink">{section.score ?? '—'}</span>
                      <Badge tone={tone(section.score)}>{section.grade}</Badge>
                    </p>
                    {section.note && <p className="mt-1.5 text-[10.5px] text-dim">{t(section.note)}</p>}
                  </div>
                ))}
              </div>
            </div>
            <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.12em] text-dim">
              {t('generated')} {new Date(report.generatedAt).toLocaleString()} · {report.elapsedMs} ms
            </p>
          </Panel>

          <Panel
            label="findings"
            title={t('{n} issues to review', { n: problems.length })}
            actions={
              <Badge tone={problems.some((finding) => finding.severity === 'fail') ? 'bad' : problems.length ? 'warn' : 'good'} dot>
                {problems.length ? t('action needed') : t('all clear')}
              </Badge>
            }
            bodyClassName="p-0"
          >
            <ul className="divide-y divide-line">
              {problems.map((finding) => (
                <FindingRow key={finding.id} section={finding.section} severity={finding.severity} text={findingText(finding, t)} />
              ))}
              {problems.length === 0 && (
                <li className="px-4 py-6 text-center text-[12px] text-muted">{t('No issues found.')}</li>
              )}
            </ul>
            {passed.length > 0 && (
              <div className="border-t border-line">
                <button
                  type="button"
                  className="no-print w-full px-4 py-2.5 text-left font-mono text-[10px] uppercase tracking-[0.14em] text-dim hover:text-ink"
                  aria-expanded={showPassed}
                  onClick={() => setShowPassed((open) => !open)}
                >
                  {t(showPassed ? 'Hide {n} passed checks' : 'Show {n} passed checks', { n: passed.length })}
                </button>
                <ul className={cn('divide-y divide-line border-t border-line', !showPassed && 'hidden print:block')}>
                  {passed.map((finding) => (
                    <FindingRow key={finding.id} section={finding.section} severity="pass" text={findingText(finding, t)} />
                  ))}
                </ul>
              </div>
            )}
          </Panel>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel label="dns" title="Records">
              <KVGrid
                stacked
                rows={[
                  { label: 'A', value: report.dns?.a.join(', ') || '—', mono: true },
                  { label: 'AAAA', value: report.dns?.aaaa.join(', ') || '—', mono: true },
                  { label: 'NS', value: report.dns?.ns.join(', ') || '—', mono: true },
                  { label: 'MX', value: report.dns?.mx.join(', ') || '—', mono: true },
                  { label: 'CAA', value: report.dns?.caa.join(', ') || '—', mono: true },
                  { label: 'DNSSEC', value: report.dns?.dnssec ? t('signed') : t('unsigned'), mono: true },
                ]}
              />
            </Panel>
            <Panel label="registry" title="RDAP">
              <KVGrid
                stacked
                rows={[
                  { label: 'Registrar', value: report.rdap?.registrar || '—' },
                  { label: 'Registered', value: fmtDate(report.rdap?.events.registration) },
                  { label: 'Expires', value: fmtDate(report.rdap?.events.expiration) },
                  { label: 'Status', value: report.rdap?.statuses.join(', ') || '—', mono: true },
                ]}
              />
            </Panel>
          </div>

          <div className="no-print grid gap-3 sm:grid-cols-3">
            {[
              { view: 'dns' as const, params: { name: report.domain, type: 'A' }, title: 'DNS resolver', icon: Network },
              { view: 'email' as const, params: { domain: report.domain }, title: 'Email audit', icon: Mail },
              { view: 'website' as const, params: { url: `https://${report.domain}/` }, title: 'Website inspector', icon: ShieldCheck },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.view}
                  type="button"
                  className="panel panel-hover group flex items-center gap-3 p-4 text-left"
                  onClick={() => goTo(card.view, card.params)}
                >
                  <Icon size={16} className="text-dim group-hover:text-acid" />
                  <span className="flex-1 font-mono text-[10.5px] uppercase tracking-[0.1em] text-ink">{t(card.title)}</span>
                  <span className="text-[11px] text-dim">{t('details')} →</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function FindingRow({ section, severity, text }: { section: SectionId; severity: 'pass' | 'warn' | 'fail'; text: string }) {
  const t = useT();
  return (
    <li className="flex items-start gap-3 px-4 py-2.5">
      <span className="mt-1.5">
        <StatusDot status={severity} />
      </span>
      <span className="w-16 shrink-0 font-mono text-[9.5px] uppercase tracking-[0.12em] text-dim">{t(sectionLabel(section))}</span>
      <span className="flex-1 text-[12.5px] leading-relaxed text-ink">{text}</span>
      <span className="sr-only">{t(severity)}</span>
    </li>
  );
}
