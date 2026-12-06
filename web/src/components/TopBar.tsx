import { useEffect, useState } from 'react';
import { ChevronRight, Command, Download, Menu, Moon, Settings2, Sun, WifiOff } from 'lucide-react';
import { promptInstall, useCanInstall, useOnline } from '../lib/pwa';
import { localClock } from '../lib/format';
import type { ViewMeta } from '../lib/views';
import { useLang, useT, toggleLang } from '../lib/i18n';
import { useResolvedTheme, toggleTheme } from '../lib/theme';

export function TopBar({
  view,
  ip,
  apiOnline,
  onOpenMenu,
  onOpenPalette,
  onOpenSettings,
}: {
  view: ViewMeta;
  ip: string | null;
  apiOnline: boolean;
  onOpenMenu: () => void;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const theme = useResolvedTheme();
  const canInstall = useCanInstall();
  const online = useOnline();
  const [clock, setClock] = useState(() => localClock());

  useEffect(() => {
    const timer = window.setInterval(() => setClock(localClock()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <header className="glass sticky top-0 z-30 flex h-[52px] items-center justify-between gap-3 border-b border-line/70 px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button type="button" className="icon-btn -ml-1 lg:hidden" onClick={onOpenMenu} aria-label={t('Open navigation')}>
          <Menu size={19} />
        </button>
        <div className="flex min-w-0 items-center gap-1.5 text-[13px] text-dim">
          <span className="hidden first-letter:uppercase sm:inline">{t(view.group)}</span>
          <ChevronRight size={13} className="hidden text-dim/60 sm:inline" />
          <span className="truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">{t(view.label)}</span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-3">
        <div
          className="hidden items-center gap-2 rounded-full bg-ink/[0.06] px-3 py-1 sm:flex"
          title={ip ? t('Public IP {ip}', { ip }) : t('Resolving public IP')}
        >
          <span className="text-[11px] font-medium text-dim first-letter:uppercase">{t('exit')}</span>
          <span className="font-mono text-[12px] text-ink">{ip ?? '····'}</span>
        </div>

        <div className="hidden items-center gap-1.5 rounded-full bg-ink/[0.06] px-3 py-1 md:flex">
          <span className="text-[12px] font-medium tabular-nums text-ink">{clock.time}</span>
          <span className="text-[11px] text-dim">{clock.offset || t('local')}</span>
        </div>

        <div
          className="hidden items-center gap-1.5 rounded-full bg-ink/[0.06] px-3 py-1 xl:flex"
          title={t(apiOnline ? 'Inspector API reachable' : 'No inspector API configured')}
        >
          <span className={apiOnline ? 'led bg-good' : 'led bg-dim'} />
          <span className="text-[11px] font-medium uppercase text-dim">
            {t(apiOnline ? 'api' : 'static')}
          </span>
        </div>

        {!online && (
          <span
            className="flex items-center gap-1.5 rounded-full bg-amber/15 px-2.5 py-1 text-[11px] font-medium text-amber"
            title={t('Offline: local tools still work')}
          >
            <WifiOff size={12} /> <span className="hidden sm:inline">{t('offline')}</span>
          </span>
        )}

        {canInstall && (
          <button
            type="button"
            className="icon-btn w-auto gap-1.5 px-3 text-[13px] font-medium text-acid"
            onClick={() => void promptInstall()}
            aria-label={t('Install app')}
            title={t('Install app')}
          >
            <Download size={14} /> <span className="hidden md:inline">{t('Install')}</span>
          </button>
        )}

        <button
          type="button"
          className="icon-btn w-auto min-w-8 gap-1 px-2 text-[12px] font-semibold"
          onClick={() => toggleLang()}
          aria-label={t('Switch language')}
          title={t('Switch language')}
        >
          {lang === 'zh' ? '中' : 'EN'}
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => toggleTheme()}
          aria-label={theme === 'dark' ? t('Switch to light theme') : t('Switch to dark theme')}
          title={theme === 'dark' ? t('Switch to light theme') : t('Switch to dark theme')}
        >
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <button type="button" className="icon-btn" onClick={onOpenPalette} aria-label={t('Command palette')}>
          <Command size={17} />
        </button>
        <button type="button" className="icon-btn" onClick={onOpenSettings} aria-label={t('Settings')}>
          <Settings2 size={17} />
        </button>
      </div>
    </header>
  );
}
