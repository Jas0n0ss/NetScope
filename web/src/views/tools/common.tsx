import type { ReactNode } from 'react';
import { CopyButton } from '../../components/ui';
import { cn } from '../../lib/format';
import { useT } from '../../lib/i18n';

export type ValueRow = { label: string; value: string; tone?: 'good' | 'warn' | 'bad'; copy?: boolean };

/** Label / value list with an optional copy button per row. Labels are translated; values are not. */
export function ValueList({ rows }: { rows: ValueRow[] }) {
  const t = useT();
  return (
    <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
      {rows.map((row, index) => (
        <div key={`${row.label}-${index}`} className="flex flex-col gap-1 bg-panel px-4 py-2.5 sm:flex-row sm:items-center sm:gap-4">
          <span className="shrink-0 text-[13px] text-muted sm:w-40">{t(row.label)}</span>
          <span
            className={cn(
              'min-w-0 flex-1 break-all font-mono text-[12.5px] text-ink',
              row.tone === 'good' && 'text-good',
              row.tone === 'warn' && 'text-amber',
              row.tone === 'bad' && 'text-danger',
            )}
          >
            {row.value || '—'}
          </span>
          {row.copy !== false && row.value && <CopyButton value={row.value} className="self-start sm:self-auto" />}
        </div>
      ))}
    </div>
  );
}

export function TextArea({
  value,
  onChange,
  placeholder,
  rows = 5,
  readOnly = false,
  label,
}: {
  value: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  rows?: number;
  readOnly?: boolean;
  label?: string;
}) {
  const t = useT();
  return (
    <textarea
      className="input min-h-0 resize-y py-2 font-mono text-[12px] leading-relaxed"
      value={value}
      rows={rows}
      readOnly={readOnly}
      aria-label={label ? t(label) : undefined}
      placeholder={placeholder ? t(placeholder) : undefined}
      spellCheck={false}
      onChange={(event) => onChange?.(event.target.value)}
    />
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const t = useT();
  return (
    <div className="seg flex-wrap" role="group">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          className={cn('rounded-[7px] px-3 py-1 text-[13px] font-medium transition-all', value === option.id ? 'bg-seg text-ink shadow-[0_1px_3px_rgb(0_0_0/0.15)]' : 'text-muted hover:text-ink')}
          onClick={() => onChange(option.id)}
        >
          {t(option.label)}
        </button>
      ))}
    </div>
  );
}

export function OutputBox({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  const t = useT();
  return (
    <div className="overflow-hidden rounded-[12px] bg-inset">
      <div className="flex items-center justify-between border-b border-line px-3.5 py-2">
        <span className="label">{t(label)}</span>
        <div className="flex items-center gap-1">
          {children}
          {value && <CopyButton value={value} />}
        </div>
      </div>
      <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-all px-3 py-2.5 font-mono text-[11.5px] leading-relaxed text-ink" tabIndex={0}>
        {value || '—'}
      </pre>
    </div>
  );
}

export function Warnings({ items }: { items: string[] }) {
  const t = useT();
  if (items.length === 0) return null;
  return (
    <ul className="space-y-1 rounded-[12px] bg-amber/[0.1] px-3.5 py-2.5 text-[12.5px] text-amber">
      {items.map((item) => (
        <li key={item}>• {t(item)}</li>
      ))}
    </ul>
  );
}
