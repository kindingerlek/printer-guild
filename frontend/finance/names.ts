import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import i18n from '../i18n';
import { filamentName, type InventorySpool } from '../spools/SpoolDialog';
import type { Report } from '../spools/SpoolsPage';

export type Names = {
  spool: (id: string | number) => string;
  // Null while it isn't known.
  print: (job: string) => string | null;
};

type Usage = Pick<Report['usage'][number], 'job' | 'print'>;

export function makeNames(usage: Usage[] | undefined, spools: Pick<InventorySpool, 'id' | 'filament'>[]): Names {
  const prints = new Map(usage?.map((row) => [row.job, row.print]));
  const filaments = new Map(spools.map((spool) => [String(spool.id), filamentName(spool.filament)]));
  return {
    spool: (id) => {
      const name = filaments.get(String(id));
      return name ? `${name} (#${id})` : i18n.t('Spool number', { id });
    },
    print: (job) => {
      if (!prints.has(job)) return null;
      const print = prints.get(job);
      return print ? print.title || i18n.t('Print removed from the log') : i18n.t('Someone else’s print');
    },
  };
}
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
