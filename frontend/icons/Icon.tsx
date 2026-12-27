import { createElement, useEffect, useState } from 'react';
import type * as Library from './library';

const FILE = '/build/icons.js';
export type IconLibrary = typeof Library;
let library: IconLibrary | undefined, loading: Promise<IconLibrary> | undefined;
const load = () =>
  (loading ||= (import(FILE) as Promise<IconLibrary>).then(
    (found) => (library = found),
    (err) => {
      loading = undefined; // the next one tries again
      throw err;
    }
  ));

// The library, once `needed`.
export function useIcons(needed = true) {
  const [icons, setIcons] = useState(library),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!needed || icons) return;
    let active = true;
    load().then(
      (found) => active && setIcons(found),
      () => active && setFailed(true)
    );
    return () => {
      active = false;
    };
  }, [needed, icons]);
  return { icons, failed };
}

// What a button has until someone chooses: it needs no library.
export const DEFAULT_ICON = 'zap';

export function Icon({ name }: { name?: string | null }) {
  const chosen = name && name !== DEFAULT_ICON ? name : '';
  const { icons, failed } = useIcons(!!chosen);
  const nodes =
    chosen && icons && Object.prototype.hasOwnProperty.call(icons.icons, chosen) ? icons.icons[chosen] : null;
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {nodes
        ? nodes.map(([tag, attributes], index) => createElement(tag, { key: index, ...attributes }))
        : // Empty while it loads, so that another icon doesn't flash.
          (!chosen || icons || failed) && <path d="M13 3 4 14h7l-1 7 9-11h-7z" />}
    </svg>
  );
}
