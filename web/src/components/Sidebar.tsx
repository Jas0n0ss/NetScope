import { useEffect, useState } from 'react';
import { Command, Settings2, X } from 'lucide-react';
import { cn } from '../lib/format';
import { GROUPS, VIEWS, type ViewId } from '../lib/views';
import { useT } from '../lib/i18n';

function Mark() {
  return (
    <span className="relative flex h-9 w-9 items-center justify-center rounded-[10px] bg-gradient-to-b from-[#3a9bff] to-[#0062e0] text-white shadow-[0_1px_3px_rgb(0_0_0/0.25)]">
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
        <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.2" opacity="0.55" />
        <circle cx="10" cy="10" r="3" stroke="currentColor" strokeWidth="1.4" />
        <path d="M10 0v4M10 16v4M0 10h4M16 10h4" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="10" cy="10" r="0.9" fill="currentColor" />
      </svg>
    </span>
  );
}

export function Sidebar({
  active,
  onNavigate,
  open,
  onClose,
  apiOnline,
  onOpenPalette,
  onOpenSettings,
}: {
  active: ViewId;
  onNavigate: (id: ViewId) => void;
  open: boolean;
  onClose: () => void;
  apiOnline: boolean;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
}) {
  const t = useT();
  const [desktop, setDesktop] = useState(() => window.matchMedia('(min-width: 1024px)').matches);

  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setDesktop(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // The off-canvas drawer must not be reachable by Tab or screen readers while it is closed.
  const hiddenDrawer = !desktop && !open;

  return (
    <>
      <div
        className={cn(
          'fixed inset-0 z-40 bg-black/40 transition-opacity lg:hidden',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={onClose}
        aria-hidden
      />
      <aside
        className={cn(
          'glass fixed inset-y-0 left-0 z-50 flex w-[252px] flex-col border-r border-line/70 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
        aria-label={t('Primary navigation')}
        aria-hidden={hiddenDrawer || undefined}
        {...(hiddenDrawer ? { inert: '' } : {})}
      >
        <div className="flex items-center justify-between px-4 pb-5 pt-5">
          <a
            href="#/overview"
            onClick={() => onNavigate('overview')}
            className="group flex items-center gap-3"
            aria-label={t('NetScope home')}
          >
            <Mark />
            <span className="leading-tight">
              <span className="block text-[15px] font-semibold tracking-[-0.01em] text-ink">NetScope</span>
              <span className="mt-0.5 block text-[12px] text-dim first-letter:uppercase">
                {t('network toolbox')}
              </span>
            </span>
          </a>
          <button type="button" className="icon-btn lg:hidden" onClick={onClose} aria-label={t('Close navigation')}>
            <X size={15} />
          </button>
        </div>

        <div className="mx-4 mb-4 flex items-center gap-2 rounded-[10px] bg-ink/[0.05] px-3 py-2">
          <span className={cn('led', apiOnline ? 'bg-good' : 'bg-dim')} />
          <span className="text-[12px] text-muted first-letter:uppercase">
            {t(apiOnline ? 'inspector api online' : 'client-side mode')}
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 pb-4">
          {GROUPS.map((group) => (
            <div key={group.id} className="mb-4">
              <p className="px-2.5 pb-1 text-[11px] font-semibold text-dim first-letter:uppercase">{t(group.label)}</p>
              <ul>
                {VIEWS.filter((view) => view.group === group.id).map((view) => {
                  const Icon = view.icon;
                  const isActive = active === view.id;
                  return (
                    <li key={view.id}>
                      <a
                        href={`#/${view.id}`}
                        onClick={() => onNavigate(view.id)}
                        aria-current={isActive ? 'page' : undefined}
                        className={cn(
                          'group relative flex items-center gap-2.5 rounded-[8px] px-2.5 py-[7px] transition-colors',
                          isActive
                            ? 'bg-acid text-white'
                            : 'text-ink/85 hover:bg-ink/[0.06] hover:text-ink',
                        )}
                      >
                        <Icon size={16} strokeWidth={1.9} className={cn('shrink-0', isActive ? 'text-white' : 'text-acid')} />
                        <span className="flex-1 text-[13.5px] font-medium tracking-[-0.01em]">{t(view.label)}</span>
                        <span
                          className={cn(
                            'text-[11px] tabular-nums',
                            isActive ? 'text-white/70' : 'text-dim/70',
                          )}
                        >
                          {view.key}
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-line/70 p-3">
          <button
            type="button"
            onClick={onOpenPalette}
            className="flex w-full items-center justify-between rounded-[10px] bg-ink/[0.05] px-3 py-2 text-muted transition-colors hover:bg-ink/[0.08] hover:text-ink"
          >
            <span className="flex items-center gap-2 text-[13px]">
              <Command size={14} />
              {t('Command palette')}
            </span>
            <kbd className="rounded-[5px] bg-ink/[0.07] px-1.5 py-0.5 font-sans text-[11px] text-dim">⌘K</kbd>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="mt-1 flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-[13px] text-muted transition-colors hover:bg-ink/[0.05] hover:text-ink"
          >
            <Settings2 size={14} />
            {t('Settings')}
          </button>
          <div className="mt-2 flex items-center justify-between px-3 text-[11px] text-dim/80">
            <span>v{__APP_VERSION__}</span>
            <span>{t('local-first')}</span>
          </div>
        </div>
      </aside>
    </>
  );
}
