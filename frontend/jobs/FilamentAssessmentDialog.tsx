import { useEffect, useState } from 'react';
import i18n from '../i18n';
import { formatFullDate } from '../dates';
import { formatNumber } from '../number';
import { api } from '../api';
import { formatMoney, useCurrency } from '../currency';
import { Modal } from '../components/Modal';
import type { Job } from './model';
import { SpoolReconciliation } from './SpoolReconciliation';
import { StoppedPrint, stopReason, usageBySpool } from './StoppedPrint';
import type { Stop } from './StoppedPrint';

type Assessment = {
  available: boolean;
  observedAt?: number;
  estimatedCents?: number | null;
  reason?: string;
  stop?: Stop | null;
  slots?: { slot: number; spoolmanId: number | null; material: string | null }[];
  lines?: {
    slot: number | null;
    grams: number;
    uncertain: boolean;
    spool: {
      spoolmanId: number | null;
      material: string | null;
      brand: string | null;
      currency: string | null;
      spoolPrice: number | null;
      filamentPrice: number | null;
    } | null;
  }[];
};
export function FilamentAssessmentDialog({ job, close }: { job: Job; close: () => void }) {
  useCurrency();
  const [data, setData] = useState<Assessment | null>(null),
    [error, setError] = useState(''),
    [changed, setChanged] = useState(false),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Assessment>(`/api/jobs/${encodeURIComponent(job.id)}/filament-assessment`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [job.id]);
  return (
    <Modal
      size="medium"
      title={i18n.t('Filament estimate')}
      subtitle={job.file}
      onClose={close}
      dirty={changed}
      busy={busy}
      className="filament-assessment-dialog"
    >
      <Modal.Body className="form">
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        {data && !data.available && <p>{i18n.t('No slot snapshot was recorded for this job.')}</p>}
        {data?.available && (
          <>
            <p>
              {i18n.t('Slots observed at {{date}}. Review the mapping and weights; they are estimates.', {
                date: formatFullDate(data.observedAt),
              })}
            </p>
            {data.stop && <StoppedPrint stop={data.stop} lines={data.lines || []} />}
            {data.lines?.length ? (
              <ul>
                {data.lines.map((line, index) => (
                  <li key={index}>
                    {line.slot == null ? i18n.t('Unassigned slot') : `${i18n.t('Slot')} ${line.slot + 1}`} ·{' '}
                    {formatNumber(line.grams)} g ·{' '}
                    {line.spool?.spoolmanId ? `Spoolman #${line.spool.spoolmanId}` : i18n.t('Spool unknown')}{' '}
                    {line.spool?.material || ''} {line.uncertain ? `· ${i18n.t('Needs review')}` : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <p>{i18n.t('Filament weight is unavailable.')}</p>
            )}
            <p>
              {i18n.t('Estimated filament cost')}:{' '}
              {data.estimatedCents == null
                ? i18n.t('Unavailable — review spool and price')
                : formatMoney(data.estimatedCents)}
            </p>
            <p className="dlg-hint">{i18n.t('This estimate does not debit inventory or create a financial charge.')}</p>
          </>
        )}
        <SpoolReconciliation
          job={job}
          slots={data?.slots || []}
          suggested={data?.stop ? usageBySpool(data.lines || []) : undefined}
          suggestedReason={data?.stop ? stopReason(data.stop) : ''}
          busy={busy}
          setBusy={setBusy}
          report={setChanged}
        />
      </Modal.Body>
    </Modal>
  );
}
