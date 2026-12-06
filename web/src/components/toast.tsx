import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '../lib/format';
import { useT } from '../lib/i18n';

type Tone = 'info' | 'good' | 'warn' | 'bad';
type ToastAction = { label: string; run: () => void };
type ToastItem = { id: number; message: string; tone: Tone; action?: ToastAction; sticky?: boolean };

let listeners: ((item: ToastItem) => void)[] = [];
let seed = 0;

export function toast(
  message: string,
  tone: Tone = 'info',
  options: { action?: ToastAction; sticky?: boolean } = {},
): void {
  const item: ToastItem = { id: (seed += 1), message, tone, ...options };
  listeners.forEach((listener) => listener(item));
}

export function Toaster() {
  const t = useT();
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const listener = (item: ToastItem) => {
      setItems((current) => [...current.slice(-3), item]);
      if (!item.sticky) {
        window.setTimeout(() => {
          setItems((current) => current.filter((entry) => entry.id !== item.id));
        }, 3800);
      }
    };
    listeners.push(listener);
    return () => {
      listeners = listeners.filter((entry) => entry !== listener);
    };
  }, []);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-10 right-4 z-[80] flex w-[300px] max-w-[calc(100vw-2rem)] flex-col gap-2 sm:bottom-12">
      {items.map((item) => (
        <div
          key={item.id}
          className={cn(
            'glass animate-sheet pointer-events-auto flex items-start gap-2.5 rounded-[14px] px-3.5 py-3 shadow-float',
          )}
        >
          {item.tone === 'good' ? (
            <CheckCircle2 size={16} className="shrink-0 text-good" />
          ) : item.tone === 'warn' ? (
            <AlertTriangle size={16} className="shrink-0 text-amber" />
          ) : item.tone === 'bad' ? (
            <AlertTriangle size={16} className="shrink-0 text-danger" />
          ) : (
            <Info size={16} className="shrink-0 text-sky" />
          )}
          <div className="flex-1">
            <p className="text-[13px] leading-snug text-ink">{item.message}</p>
            {item.action && (
              <button
                type="button"
                className="mt-1.5 text-[13px] font-semibold text-acid hover:underline"
                onClick={() => {
                  item.action?.run();
                  setItems((current) => current.filter((entry) => entry.id !== item.id));
                }}
              >
                {item.action.label}
              </button>
            )}
          </div>
          <button
            type="button"
            className="text-dim hover:text-ink"
            onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))}
            aria-label={t('Dismiss')}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
