import { useState } from 'react';
import { api } from '../api';
import { Badge } from '../components/Badge';
import type { BadgeTone } from '../components/Badge';
import { Button } from '../components/Button';
import { DateTime } from '../components/DateTime';
import i18n from '../i18n';
import { may } from '../permissions';

type Box = { x: number; y: number; w: number; h: number }; // centered on x and y, in pixels
export type Failure = {
  id: number;
  at: number;
  level: 'suspect' | 'failure';
  pause?: 'sent' | 'done' | 'failed' | null;
  boxes: Box[];
  width: number;
  height: number;
};
// What failure detection makes of a running print (lib/failure-watch.js).
export type Watch = {
  state: 'watching' | 'suspect' | 'blind';
  reason?: 'silenced' | 'missing' | 'camera' | 'detector';
  alert?: Failure & { resumes: boolean };
};
type Watched = { id: string; status: string; watch?: Watch };

const states: Record<Watch['state'], [string, BadgeTone]> = {
  watching: ['Watching', 'ok'],
  suspect: ['Possible failure', 'warn'],
  blind: ['Not watching', 'neutral'],
};
const reasons: Record<string, string> = {
  silenced: 'silenced for this print',
  missing: 'detector not installed',
  camera: 'no picture from the camera',
  detector: 'the detector isn’t answering',
};
export const failureTitle = (level: Failure['level']) =>
  i18n.t(level === 'failure' ? 'The print is probably failing' : 'Possible print failure');

// Over the camera, only while a print is watched.
export function WatchBadge({ watch }: { watch?: Watch }) {
  if (!watch) return null;
  const [text, tone] = states[watch.state];
  return (
    <span className="cam-watch">
      <Badge tone={tone}>
        {[i18n.t(text), watch.reason && i18n.t(reasons[watch.reason])].filter(Boolean).join(' · ')}
      </Badge>
    </span>
  );
}

// The picture that raised it, with what the detector saw marked.
export function FailurePicture({ failure, src }: { failure: Failure; src: string }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <p className="dlg-hint">{i18n.t('The picture is no longer available.')}</p>;
  const { width, height, boxes } = failure;
  return (
    <div className="failure-picture" style={{ aspectRatio: `${width} / ${height}` }}>
      <img src={src} alt={i18n.t('Camera picture with the possible failure marked')} onError={() => setMissing(true)} />
      <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        {boxes.map(({ x, y, w, h }, index) => (
          <rect key={index} x={x - w / 2} y={y - h / 2} width={w} height={h} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
    </div>
  );
}

// Waits for someone to say whether it's a failure.
export function FailureAlert({ printer }: { printer: Watched }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const alert = printer.watch?.alert;
  if (!alert) return null;
  const answer = async (action: 'watch' | 'silence') => {
    setBusy(true);
    setError('');
    try {
      await api(`/api/printers/${encodeURIComponent(printer.id)}/watch`, 'POST', {
        alert: alert.id,
        action,
        resume: alert.resumes,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const waiting = busy || printer.status === 'pausing';
  return (
    <section className="panel failure-alert" aria-labelledby="failure-title">
      <FailurePicture
        key={alert.id}
        failure={alert}
        src={`/api/printers/${encodeURIComponent(printer.id)}/watch/${alert.id}`}
      />
      <div className="failure-text">
        <h3 id="failure-title">{failureTitle(alert.level)}</h3>
        <p>
          <DateTime value={alert.at} focusable />
        </p>
        <p className={alert.pause === 'failed' ? 'err' : undefined}>
          {i18n.t(
            alert.pause === 'failed'
              ? 'The hub couldn’t pause it: it’s still printing. Check the printer.'
              : alert.resumes
                ? 'The hub paused the print. Check it before you go on.'
                : 'Check the camera. If the print is failing, pause or cancel it.'
          )}
        </p>
        {may('print:control') && (
          <>
            <p className="dlg-hint">{i18n.t('Is it a false alarm?')}</p>
            <div className="failure-actions">
              <Button disabled={waiting} onClick={() => void answer('watch')}>
                {i18n.t(alert.resumes ? 'Resume and keep watching' : 'Keep watching')}
              </Button>
              <Button disabled={waiting} onClick={() => void answer('silence')}>
                {i18n.t(alert.resumes ? 'Resume and silence for this print' : 'Silence for this print')}
              </Button>
            </div>
          </>
        )}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
