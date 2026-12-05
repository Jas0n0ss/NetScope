/**
 * Hash routing helpers: `#/<view>?<params>`.
 *
 * - Moving between views pushes a history entry, so Back/Forward work.
 * - A view writes its current query into the hash with `setRouteParams`, which
 *   replaces the entry, so any result can be shared by copying the address bar.
 * - `useRouteParams` replays params on mount and whenever the hash changes to
 *   new params for that view (for example a shared link opened in a live tab).
 */

import { useEffect, useRef } from 'react';
import { VIEWS, type ViewId } from './views';

export type RouteParams = Record<string, string | number | null | undefined>;

export function parseHash(hash = window.location.hash): { view: ViewId; params: URLSearchParams } {
  const raw = hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const id = path.split('/')[0];
  const view = (VIEWS.find((entry) => entry.id === id)?.id ?? 'overview') as ViewId;
  return { view, params: new URLSearchParams(query) };
}

export function buildHash(view: ViewId, params?: RouteParams): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== null && value !== undefined && String(value) !== '') search.set(key, String(value));
  }
  const query = search.toString();
  return `#/${view}${query ? `?${query}` : ''}`;
}

/** Go to a view (new history entry). Optional params pre-fill and run that view's query. */
export function goTo(view: ViewId, params?: RouteParams): void {
  const next = buildHash(view, params);
  if (window.location.hash !== next) window.location.hash = next;
}

const lastApplied = new Map<ViewId, string>();

/** Record the active query of a view in the address bar without adding history. */
export function setRouteParams(view: ViewId, params: RouteParams): void {
  if (parseHash().view !== view) return;
  const next = buildHash(view, params);
  lastApplied.set(view, next.split('?')[1] ?? '');
  if (window.location.hash !== next) {
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}${next}`);
  }
}

/** Call `apply` with the view's params on mount and when the hash brings new params for it. */
export function useRouteParams(view: ViewId, apply: (params: URLSearchParams) => void): void {
  const applyRef = useRef(apply);
  applyRef.current = apply;

  useEffect(() => {
    const check = () => {
      const { view: current, params } = parseHash();
      if (current !== view) return;
      const key = params.toString();
      if (!key || lastApplied.get(view) === key) return;
      lastApplied.set(view, key);
      applyRef.current(params);
    };
    check();
    window.addEventListener('hashchange', check);
    return () => window.removeEventListener('hashchange', check);
  }, [view]);
}
