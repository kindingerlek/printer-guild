import { formatNumber } from '../number';
import { DateTime } from '../components/DateTime';
import { PrintFacts, shortTime } from '../components/PrintFacts';
import type { QueueItem } from '../types';

// What the print takes, for everyone; the approval only with access to the request.
export function QueueDetails({ item }: { item: QueueItem }) {
  const { request, grams } = item;
  return (
    <PrintFacts
      facts={[
        { label: 'Estimated time', value: shortTime(item.estimate) },
        { label: 'Material', value: [item.material, item.filament].filter(Boolean).join(' · ') },
        { label: 'Estimated filament', value: grams != null && `${formatNumber(grams, 2)} g` },
        // On a phone this is left to the request's own page.
        ...(request
          ? [
              {
                label: 'Approved on',
                value: request.decidedAt && <DateTime value={request.decidedAt} />,
                className: 'queue-extra',
              },
            ]
          : []),
      ]}
    />
  );
}
