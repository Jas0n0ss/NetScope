import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { StatusBar } from './components/StatusBar';
import { CommandPalette } from './components/CommandPalette';
import { SettingsDialog } from './components/SettingsDialog';
import { Toaster, toast } from './components/toast';
import { healthCheck, myAddresses } from './lib/net';
import { clearDnsHistory, clearHistory } from './lib/store';
import { copyText } from './lib/format';
import { VIEWS, viewById, type ViewId } from './lib/views';
import { goTo, parseHash } from './lib/route';
import { promptInstall, useCanInstall } from './lib/pwa';
import { useT } from './lib/i18n';
import { Overview } from './views/Overview';
import { Busy } from './components/ui';

// Every view except the landing Overview is split into its own chunk and loaded on first visit.
const Lookup = lazy(() => import('./views/Lookup').then((module) => ({ default: module.Lookup })));
const Dns = lazy(() => import('./views/Dns').then((module) => ({ default: module.Dns })));
const Email = lazy(() => import('./views/Email').then((module) => ({ default: module.Email })));
const Website = lazy(() => import('./views/Website').then((module) => ({ default: module.Website })));
const Report = lazy(() => import('./views/Report').then((module) => ({ default: module.Report })));
const Tools = lazy(() => import('./views/Tools').then((module) => ({ default: module.Tools })));
const Speed = lazy(() => import('./views/Speed').then((module) => ({ default: module.Speed })));
const Browser = lazy(() => import('./views/Browser').then((module) => ({ default: module.Browser })));

const readHash = (): ViewId => parseHash().view;

export function App() {
  const t = useT();
  const [view, setView] = useState<ViewId>(readHash);
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [ip, setIp] = useState<string | null>(null);
  const [apiOnline, setApiOnline] = useState(false);
  const canInstall = useCanInstall();
  // Views stay mounted after their first visit so switching away keeps their results.
  const [visited, setVisited] = useState<Set<ViewId>>(() => new Set([readHash()]));

  const navigate = useCallback((id: ViewId) => {
    if (parseHash().view !== id) goTo(id);
    setView(id);
    setMenuOpen(false);
  }, []);

  useEffect(() => {
    setVisited((previous) => (previous.has(view) ? previous : new Set(previous).add(view)));
    window.scrollTo({ top: 0 });
  }, [view]);

  const recheckApi = useCallback(async () => {
    const health = await healthCheck(true);
    setApiOnline(health.online);
    return health.online;
  }, []);

  useEffect(() => {
    const onHash = () => setView(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    myAddresses()
      .then((addresses) => setIp(addresses.ipv4 || addresses.ipv6))
      .catch(() => setIp(null));
    void recheckApi();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (event.key === 'Escape') return;
      if (!typing && !event.metaKey && !event.ctrlKey && !event.altKey && /^[1-9]$/.test(event.key)) {
        const next = VIEWS.find((entry) => entry.key === event.key);
        if (next) {
          event.preventDefault();
          navigate(next.id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  useEffect(() => {
    document.title = `NetScope — ${t(viewById(view).title)}`;
  }, [view, t]);

  const meta = viewById(view);

  const paletteActions = useMemo(
    () => [
      {
        id: 'copy-ip',
        label: t('Copy public IP'),
        hint: ip ?? t('not resolved yet'),
        run: async () => {
          if (!ip) return toast(t('Public IP not resolved yet'), 'warn');
          const ok = await copyText(ip);
          toast(ok ? t('Copied {value}', { value: ip }) : t('Clipboard unavailable'), ok ? 'good' : 'bad');
        },
      },
      {
        id: 'dns-quick',
        label: t('Resolve cloudflare.com A'),
        hint: t('DNS · DoH'),
        run: () => goTo('dns', { name: 'cloudflare.com', type: 'A' }),
      },
      {
        id: 'clear',
        label: t('Clear local history'),
        hint: t('lookups · dns'),
        run: () => {
          clearHistory();
          clearDnsHistory();
          toast(t('Local history cleared'), 'good');
        },
      },
      ...(canInstall
        ? [
            {
              id: 'install',
              label: t('Install app'),
              hint: t('PWA · works offline'),
              run: () => void promptInstall(),
            },
          ]
        : []),
    ],
    [ip, navigate, t, canInstall],
  );

  const views: Record<ViewId, JSX.Element> = {
    overview: <Overview onNavigate={navigate} />,
    lookup: <Lookup />,
    dns: <Dns />,
    email: <Email />,
    website: <Website apiOnline={apiOnline} onOpenSettings={() => setSettingsOpen(true)} onRetry={recheckApi} />,
    report: <Report apiOnline={apiOnline} />,
    tools: <Tools apiOnline={apiOnline} />,
    speed: <Speed apiOnline={apiOnline} />,
    browser: <Browser />,
  };

  return (
    <div className="min-h-screen lg:pl-[252px]">
      <a href="#main" className="skip-link" onClick={(event) => {
        event.preventDefault();
        document.getElementById('main')?.focus();
      }}>
        {t('Skip to content')}
      </a>
      <Sidebar
        active={view}
        onNavigate={navigate}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        apiOnline={apiOnline}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <TopBar
        view={meta}
        ip={ip}
        apiOnline={apiOnline}
        onOpenMenu={() => setMenuOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main id="main" tabIndex={-1} className="mx-auto w-full outline-none max-w-[1340px] px-4 pb-16 pt-6 sm:px-6">
        {VIEWS.filter((entry) => visited.has(entry.id)).map((entry) => (
          <section key={entry.id} hidden={entry.id !== view} aria-label={t(entry.title)}>
            <Suspense fallback={<Busy label={t('Loading')} />}>{views[entry.id]}</Suspense>
          </section>
        ))}
      </main>

      <StatusBar apiOnline={apiOnline} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onNavigate={navigate} actions={paletteActions} />
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        apiOnline={apiOnline}
        onChanged={setApiOnline}
        onClearData={() => {
          clearHistory();
          clearDnsHistory();
        }}
      />
      <Toaster />
    </div>
  );
}
