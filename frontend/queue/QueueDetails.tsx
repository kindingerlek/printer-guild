import i18n from '../i18n';
import { formatNumber } from '../number';
import { DateTime } from '../components/DateTime';
import type { QueueItem } from '../types';

function Detail({ label, value }: { label: string; value?: string | null }) {
  return (
    <span className="queue-detail">
      <span className={value ? 'request-meta-label' : undefined}>{i18n.t(label)}: </span>
      {value || i18n.t('Not available')}
    </span>
  );
}

// What the print takes, for everyone; the file, notes and approval only with access to the request.
export function QueueDetails({ item }: { item: QueueItem }) {
  const { request, grams } = item;
  return (
    <span className="queue-details">
      {/* On a phone these are left to the request's own page. */}
      {request && <span className="queue-extra">{request.fileName}</span>}
      {request?.notes && <span className="queue-extra">{request.notes}</span>}
      {request?.decidedAt && (
        <span className="queue-extra">
          {i18n.t('Approved on')}: <DateTime value={request.decidedAt} />
        </span>
      )}
      <span className="queue-print">
        <Detail label="Estimated time" value={item.estimate} />
        <Detail label="Material" value={item.material} />
        <Detail label="Estimated filament" value={grams == null ? null : `${formatNumber(grams, 2)} g`} />
        {item.filament && <Detail label="Filament" value={item.filament} />}
      </span>
    </span>
  );
}
