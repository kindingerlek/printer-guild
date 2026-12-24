import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import * as text from '../../lib/statement-text';
import type { Names } from '../../lib/statement-text';
import type { InventorySpool } from '../spools/SpoolDialog';
import type { Report } from '../spools/SpoolsPage';
import { translate } from './labels';

export type { Names };
type Usage = Pick<Report['usage'][number], 'job' | 'print'>;

export const makeNames = (usage: Usage[] | undefined, spools: Pick<InventorySpool, 'id' | 'filament'>[]): Names =>
  text.makeNames(usage, spools, translate);
export const noNames = makeNames(undefined, []);

// The ledger only has numbers and IDs. The Spools page's own data names them,
// so it's read when something on screen needs it.
export function useNames({ prints = false, spools = false }: { prints?: boolean; spools?: boolean }): Names {
  const [usage, setUsage] = useState<Usage[]>();
  const [rolls, setRolls] = useState<InventorySpool[]>([]);
  useEffect(() => {
    if (!prints) return;
    let active = true;
    api<Report>('/api/spool-accounts')
      .then((report) => active && setUsage(report.usage))
      .catch(() => {}); // the entries still read well without the names
    return () => {
      active = false;
    };
  }, [prints]);
  useEffect(() => {
    if (!spools) return;
    let active = true;
    api<{ spools: InventorySpool[] }>('/api/spool-accounts/spools')
      .then((result) => active && setRolls(result.spools))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [spools]);
  return useMemo(() => makeNames(usage, rolls), [usage, rolls]);
}
