import { useEffect, useState } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import { FilterBar } from '../components/FilterBar';
import { search } from '../components/search';
import { Select } from '../components/Select';
import { outcomeName, outcomes, outcomeTone } from '../jobs/model';

export type FilamentPrint = {
  id: string;
  item: string;
  file: string;
  printer: string | null;
  startedAt: number;
  outcome: string;
  person: string | null;
  grams: number | null;
  confirmed: boolean;
};
const PAGE = 10;

export function FilamentPrintList({ prints }: { prints: FilamentPrint[] }) {
  const [query, setQuery] = useState(''),
    [outcome, setOutcome] = useState(''),
    [shown, setShown] = useState(PAGE);
  if (!prints.length) return <p className="finance-caption">{i18n.t('No recorded prints with this filament.')}</p>;
  const found = search(
    prints.filter((print) => !outcome || print.outcome === outcome),
    query,
    (print) => [print.item, print.file, print.person, print.printer].join(' ')
  );
  return (
    <>
      <FilterBar
        search={{ value: query, onChange: setQuery, label: i18n.t('Search files, people and printers') }}
        chips={outcome ? [{ key: 'outcome', label: outcomeName(outcome), remove: () => setOutcome('') }] : []}
        onClear={() => {
          setQuery('');
          setOutcome('');
        }}
        count={found.length}
      >
        <Select
          label={i18n.t('Outcome')}
          value={outcome}
          pick={setOutcome}
          active={!!outcome}
          options={[
            { id: '', text: i18n.t('All outcomes') },
            ...outcomes.map((id) => ({ id: id as string, text: outcomeName(id) })),
          ]}
        />
      </FilterBar>
      {!found.length && <p className="table-empty">{i18n.t('No prints match these filters.')}</p>}
      <ul className="filament-prints">
        {found.slice(0, shown).map((print) => (
          <li key={print.id}>
            <div>
              <a href={`#jobs/print/${encodeURIComponent(print.id)}`}>{print.item}</a>
              <small>
                {[print.person || i18n.t('Nobody confirmed'), print.printer].filter(Boolean).join(' · ')} ·{' '}
                <DateTime value={print.startedAt} />
              </small>
            </div>
            <Badge tone={outcomeTone(print.outcome)}>
              {print.outcome === 'printing' ? i18n.t('Printing') : outcomeName(print.outcome)}
            </Badge>
            <span className="num">
              {print.grams == null ? '—' : `${print.grams.toLocaleString(i18n.language)} g`}
              {!print.confirmed && <small>{i18n.t('Not confirmed')}</small>}
            </span>
          </li>
        ))}
      </ul>
      {found.length > shown && (
        <Button size="small" onClick={() => setShown(shown + PAGE)}>
          {i18n.t('Show more')}
        </Button>
      )}
    </>
  );
}

// The prints made with any roll of this filament.
export function FilamentPrints({ id }: { id: number }) {
  const [prints, setPrints] = useState<FilamentPrint[] | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<FilamentPrint[]>(`/api/filament-prints/${id}`)
      .then((list) => active && setPrints(list))
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [id]);
  return (
    <section className="filament-section" aria-label={i18n.t('Prints with this filament')}>
      <h4>{i18n.t('Prints with this filament')}</h4>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {!prints && !error && <p role="status">{i18n.t('Loading…')}</p>}
      {prints && <FilamentPrintList prints={prints} />}
    </section>
  );
}
