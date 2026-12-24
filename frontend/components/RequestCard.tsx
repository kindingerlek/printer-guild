import { Person } from '../components/Avatar';
import i18n from '../i18n';
import { formatNumber } from '../number';
import { can } from '../permissions';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../api';
import { requestFile } from '../library/RequestFromLibrary';
import { LibraryFileSelect } from '../requests/LibraryFileSelect';
import type { RequestItem, RequestVersion, User } from '../types';
import { FileDrop } from './FileDrop';
import { Badge, type BadgeTone } from './Badge';
import { Button } from './Button';
import { Card } from './Card';
import { DateTime } from './DateTime';
import { checkFields, Field } from './Field';
import { askDiscard } from './leaveGuard';
import { useTooltip } from './Tooltip';
import { RequestSubmitButton } from './RequestSubmitButton';
import { askConfirm } from './ConfirmDialog';
import type { LibraryItem } from '../library/types';
import { ApprovalDialog } from '../requests/ApprovalDialog';
import { NewRequestDialog } from '../requests/NewRequestDialog';
import { RequestTimeline } from '../requests/RequestTimeline';
import { RequestForecast, isPrintReady } from '../requests/RequestForecast';

export const stageLabels = {
  pending: 'In review',
  approved: 'Approved',
  queued: 'In the queue',
  printing: 'Printing',
  printed: 'Printed',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};
export type StageId = keyof typeof stageLabels;
const stageTones: Record<StageId, BadgeTone> = {
  pending: 'warn',
  approved: 'ok',
  queued: 'info',
  printing: 'info',
  printed: 'ok',
  rejected: 'danger',
  cancelled: 'neutral',
};
// Typed and not sent yet, by person and request. Kept while the app is open, so that
// changing the filter, the page or the screen doesn't throw it away.
export const drafts = new Map<string, { reason: string; message: string }>();
// Where a request is now: once approved, that's the queue and then the print.
export function stage(item: RequestItem): StageId {
  if (item.status !== 'approved') return item.status;
  if (item.printOutcome === 'completed') return 'printed';
  if (item.printOutcome === 'printing') return 'printing';
  return item.queued ? 'queued' : 'approved';
}
declare global {
  interface Window {
    Preview?: {
      thumbnail: (item: { id: string; name: string; url: string }) => Promise<Blob>;
      mount: (
        item: LibraryItem,
        canvas: HTMLCanvasElement,
        callbacks: { ready: (dimensions: string) => void; error: (message: string) => void; fallback: () => void }
      ) => () => void;
    };
  }
}
let thumbnailWork: Promise<void> = Promise.resolve();

async function normalizeGcodeThumbnail(source: string): Promise<Blob | null> {
  const response = await fetch(source);
  if (!response.ok) return null;
  const bitmap = await createImageBitmap(await response.blob());
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(bitmap, 0, 0);
    const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
    const corner = [data[0], data[1], data[2], data[3]];
    let minX = width,
      minY = height,
      maxX = -1,
      maxY = -1;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const foreground =
          corner[3] < 16
            ? data[i + 3] > 16
            : data[i + 3] > 16 &&
              Math.abs(data[i] - corner[0]) + Math.abs(data[i + 1] - corner[1]) + Math.abs(data[i + 2] - corner[2]) >
                36;
        if (foreground) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
    if (maxX < minX || maxY < minY) return null;
    const w = maxX - minX + 1,
      h = maxY - minY + 1,
      size = Math.ceil(Math.max(w, h) * 1.15);
    const result = document.createElement('canvas');
    result.width = size;
    result.height = size;
    const out = result.getContext('2d');
    if (!out) return null;
    out.drawImage(canvas, minX, minY, w, h, (size - w) / 2, (size - h) / 2, w, h);
    return await new Promise((resolve) => result.toBlob(resolve, 'image/png'));
  } finally {
    bitmap.close();
  }
}

type RequestFile = Pick<RequestItem, 'id' | 'version' | 'fileName'>;
function useThumbnail(item: RequestFile) {
  const [src, setSrc] = useState('');
  const supported = /\.(stl|obj|3mf)$/i.test(item.fileName);
  const gcode = /\.(gcode|gx)$/i.test(item.fileName);
  const threeMf = /\.3mf$/i.test(item.fileName);
  const thumbUrl = `/api/print-requests/${encodeURIComponent(item.id)}/thumbnail?version=${item.version}`;
  useEffect(() => {
    let active = true,
      url = '';
    setSrc('');
    if (gcode) {
      setSrc(thumbUrl);
      void normalizeGcodeThumbnail(thumbUrl)
        .then((blob) => {
          if (!blob || !active) return;
          url = URL.createObjectURL(blob);
          setSrc(url);
        })
        .catch(() => {});
      return () => {
        active = false;
        if (url) URL.revokeObjectURL(url);
      };
    }
    if (threeMf) setSrc(thumbUrl);
    if (supported)
      thumbnailWork = thumbnailWork
        .then(async () => {
          if (!active) return;
          if (!window.Preview && document.readyState !== 'complete')
            await new Promise<void>((resolve) => window.addEventListener('load', () => resolve(), { once: true }));
          if (!window.Preview || !active) return;
          const blob = await window.Preview.thumbnail({
            id: item.id,
            name: item.fileName,
            url: `/api/print-requests/${encodeURIComponent(item.id)}/file?version=${item.version}`,
          });
          if (active) {
            url = URL.createObjectURL(blob);
            setSrc(url);
          }
        })
        .catch(() => {});
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [item.id, item.version, item.fileName]);
  return { src, failed: () => setSrc(''), supported, gcode, threeMf, thumbUrl };
}

const EmptyThumb = () => (
  <svg className="request-thumb-empty" viewBox="0 0 24 24" role="img" aria-label={i18n.t('No preview')}>
    <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" />
  </svg>
);

export function Picture({ src, failed }: { src?: string; failed?: () => void }) {
  const [broken, setBroken] = useState<string>();
  return (
    <span className="request-thumb">
      {src && src !== broken ? (
        <img
          src={src}
          alt=""
          onError={() => {
            setBroken(src);
            failed?.();
          }}
        />
      ) : (
        <EmptyThumb />
      )}
    </span>
  );
}

// What a request looks like, without opening it.
export function RequestPicture({ item }: { item: RequestFile }) {
  const { src, failed } = useThumbnail(item);
  return <Picture src={src} failed={failed} />;
}

export function Thumbnail({ item, notify }: { item: RequestItem; notify: (message: string, error?: boolean) => void }) {
  const { src, failed, supported, gcode, threeMf, thumbUrl } = useThumbnail(item);
  const usable = supported || gcode;
  const hint = useTooltip(
    supported || (gcode && src) ? i18n.t('Preview') : i18n.t('3D preview is not available for this file')
  );
  const picture = (
    <button
      {...hint.props}
      type="button"
      className="request-thumb"
      aria-label={
        supported || gcode ? i18n.t('Open 3D preview of {{file}}', { file: item.fileName }) : i18n.t('No preview')
      }
      aria-disabled={!usable || undefined}
      onClick={(event) => {
        event.stopPropagation();
        hint.hide();
        if (!usable) return;
        if (!gcode && !window.Preview) return notify(i18n.t('3D preview is not available'), true);
        window.dispatchEvent(
          new CustomEvent('hub:preview', {
            detail: {
              id: item.id,
              name: item.fileName,
              url: `/api/print-requests/${encodeURIComponent(item.id)}/file?version=${item.version}`,
              addedAt: item.createdAt,
              fallbackImageUrl: threeMf || gcode ? thumbUrl : undefined,
            },
          })
        );
      }}
    >
      {src ? <img src={src} alt="" onError={failed} /> : <EmptyThumb />}
    </button>
  );
  return (
    <>
      {picture}
      {hint.tooltip}
    </>
  );
}

export function RequestCard({
  item,
  user,
  refresh,
  notify,
  initiallyOpen = false,
  repeated = (created) => {
    location.hash = `#request/${encodeURIComponent(created.id)}`;
  },
}: {
  item: RequestItem;
  user: User;
  refresh: () => Promise<void>;
  initiallyOpen?: boolean;
  repeated?: (created: RequestItem) => void; // after requesting it again
  notify: (message: string, error?: boolean) => void;
}) {
  const draftKey = `${user.id}:${item.id}`;
  const draft = drafts.get(draftKey);
  const [file, setFile] = useState<File | null>(null),
    [libraryId, setLibraryId] = useState(''),
    [reason, setReason] = useState(draft?.reason ?? ''),
    [revisionMessage, setRevisionMessage] = useState(draft?.message ?? ''),
    [reasonError, setReasonError] = useState<string>(),
    [messageError, setMessageError] = useState<string>(),
    [detailsOpen, setDetailsOpen] = useState(initiallyOpen || !!draft),
    [rejecting, setRejecting] = useState(!!draft?.reason),
    [repeating, setRepeating] = useState(false),
    [approving, setApproving] = useState<{ enqueue: boolean } | null>(null);
  function keep(next: { reason: string; message: string }) {
    setReason(next.reason);
    setRevisionMessage(next.message);
    if (next.reason || next.message) drafts.set(draftKey, next);
    else drafts.delete(draftKey);
  }
  const sent = () => keep({ reason: '', message: '' });
  async function stopRejecting() {
    if (reason.trim() && !(await askDiscard())) return;
    keep({ reason: '', message: revisionMessage });
    setReasonError(undefined);
    setRejecting(false);
  }
  const reasonInput = useRef<HTMLTextAreaElement>(null);
  const [versions, setVersions] = useState<RequestVersion[] | null>(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    setVersions(null);
  }, [item.version]);
  useEffect(() => {
    if (detailsOpen && rejecting) reasonInput.current?.focus();
  }, [detailsOpen, rejecting]);
  const canReview = item.status === 'pending' && can(user, 'print:review');
  const canQueue = /\.(gcode|gx)$/i.test(item.fileName);
  const canSubmit = item.ownerId === user.id && can(user, 'print:submit');
  const stageId = stage(item);
  const printed = stageId === 'printed',
    waiting = canSubmit && stageId === 'approved';
  const canOwnerQueue = waiting && isPrintReady(item);
  const url = `/api/print-requests/${encodeURIComponent(item.id)}`;
  const detailsId = `request-details-${item.id}`;
  function toggleDetails() {
    setDetailsOpen((open) => !open);
    if (detailsOpen) setRejecting(false);
  }
  async function action(path: string, body: unknown, method = 'POST') {
    setBusy(true);
    try {
      await api(url + path, method, body);
      sent();
      await refresh();
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  // A print-ready file is approved with its cost; anything else right away.
  const approve = (enqueue: boolean, note: string) => {
    if (isPrintReady(item)) setApproving({ enqueue });
    else void action('/decision', { decision: 'approved', reason: note, version: item.version, enqueue });
  };
  return (
    <Card
      className="request-card"
      onClick={(event) => {
        if (
          (event.target as HTMLElement).closest(
            'button, a, input, select, textarea, label, summary, dialog, .request-details-content, .request-review-actions'
          )
        )
          return;
        toggleDetails();
      }}
    >
      <div className="request-card-heading">
        <Thumbnail item={item} notify={notify} />
        <button
          type="button"
          className="request-info request-card-toggle"
          aria-expanded={detailsOpen}
          aria-controls={detailsId}
          onClick={toggleDetails}
        >
          <span className="request-title">{item.title}</span>
          <Person name={item.ownerName} id={item.ownerId} />
          <span className="request-meta">
            <Badge tone={stageTones[stageId]}>{i18n.t(stageLabels[stageId])}</Badge>
            <span>
              {i18n.t('Version')} {item.version}
            </span>
            <DateTime value={item.createdAt} />
          </span>
          <span className="request-model-name">{item.fileName}</span>
          {(item.estimate || item.material || item.grams != null) && (
            <span className="request-print-meta">
              {item.estimate && (
                <span>
                  <span className="request-meta-label">{i18n.t('Estimated time')}: </span>
                  <strong>{item.estimate}</strong>
                </span>
              )}
              {item.material && (
                <span>
                  <span className="request-meta-label">{i18n.t('Material')}: </span>
                  <strong>{item.material}</strong>
                </span>
              )}
              {item.grams != null && (
                <span>
                  <span className="request-meta-label">{i18n.t('Estimated filament')}: </span>
                  <strong>{formatNumber(item.grams, 2)} g</strong>
                </span>
              )}
            </span>
          )}
          {item.notes && <span className="request-notes request-own-notes">{item.notes}</span>}
          {waiting && !canOwnerQueue && (
            <span className="request-notes">
              {i18n.t(
                'Can’t go to the print queue: it needs a G-code or GX file with material, time and weight. Submit a sliced version.'
              )}
            </span>
          )}
          {canOwnerQueue && ['failed', 'cancelled'].includes(item.printOutcome || '') && (
            <span className="request-notes">
              {i18n.t('The last print didn’t finish. You can add it to the queue again.')}
            </span>
          )}
        </button>
        {canSubmit && printed && (
          <div className="request-review-actions">
            <Button size="small" onClick={() => setRepeating(true)}>
              {i18n.t('Request again')}
            </Button>
          </div>
        )}
        {(canReview || canOwnerQueue) && (
          <div className="request-review-actions" role="group" aria-label={i18n.t('Review actions')}>
            {canQueue && (
              <Button
                size="small"
                className="request-approve-queue"
                disabled={busy}
                onClick={() => (canReview ? approve(true, '') : void action('/enqueue', { version: item.version }))}
              >
                {i18n.t(canReview ? 'Approve and queue' : 'Add to print queue')}
              </Button>
            )}
            {canReview && (
              <>
                <Button
                  size="small"
                  aria-label={i18n.t('Approve request')}
                  disabled={busy}
                  onClick={() => approve(false, reason)}
                >
                  {i18n.t('Approve')}
                </Button>
                <Button
                  size="small"
                  variant="ghost"
                  className="danger"
                  aria-label={i18n.t('Reject request')}
                  disabled={busy}
                  onClick={() => {
                    setDetailsOpen(true);
                    setRejecting(true);
                    if (detailsOpen && rejecting) reasonInput.current?.focus();
                  }}
                >
                  {i18n.t('Reject')}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      <div className="request-details" id={detailsId} hidden={!detailsOpen}>
        <div className="request-details-content">
          <div className="request-info">
            {!initiallyOpen && (
              <a className="request-open" href={`#request/${encodeURIComponent(item.id)}`}>
                {i18n.t('Open request')}
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 12h14m0 0-6-6m6 6-6 6" />
                </svg>
              </a>
            )}
            {(item.printerModel || item.slicer || item.bedTemp != null) && (
              <p className="request-notes">
                {[
                  item.printerModel,
                  item.slicer,
                  item.bedTemp != null
                    ? `${i18n.t('Bed')}: ${item.bedTemp} °C${item.bedType ? ` (${item.bedType})` : ''}`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            {item.notes && <p className="request-notes request-phone-notes">{item.notes}</p>}
            <span className="request-detail-label">{i18n.t('Model')}</span>
            <a className="request-file" href={`${url}/file`}>
              {item.fileName}
            </a>
            {item.libraryVersion && (
              <p className="request-notes">
                {i18n.t('From the library, version {{number}}', { number: item.libraryVersion })}
              </p>
            )}
            {item.decisionReason && (
              <p className="request-notes">
                {i18n.t('Reason:')} {item.decisionReason}
              </p>
            )}
          </div>
          {detailsOpen && <RequestForecast item={item} user={user} />}
          {detailsOpen && <RequestTimeline item={item} />}
          <details
            className="request-history"
            onToggle={(event) => {
              if (event.currentTarget.open && !versions)
                api<RequestVersion[]>(`${url}/history`)
                  .then(setVersions)
                  .catch((err: Error) => notify(err.message, true));
            }}
          >
            <summary>{i18n.t('Version history')}</summary>
            {versions?.map((version) => (
              <p key={version.version}>
                {i18n.t('Version')} {version.version} · {version.fileName} ·{' '}
                {i18n.t(version.decision ? stageLabels[version.decision] : 'No decision')}
                {version.decisionReason && ` · ${version.decisionReason}`} {version.message && ` · ${version.message}`}{' '}
                · SHA-256 {version.fileSha256}
              </p>
            ))}
          </details>
          {canReview && rejecting && (
            <form
              className="form request-decision"
              noValidate
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                const blank = !reason.trim();
                const errors = checkFields(event.currentTarget, ['reason'], { reason: i18n.t('Fill in this field') });
                setReasonError(blank ? i18n.t('Fill in this field') : errors.reason);
                if (blank || errors.reason) return reasonInput.current?.focus();
                void action('/decision', { decision: 'rejected', reason, version: item.version });
              }}
            >
              <div className="request-reason-highlight">
                <Field label={i18n.t('Reason for rejection')} error={reasonError}>
                  <textarea
                    ref={reasonInput}
                    name="reason"
                    rows={3}
                    maxLength={1000}
                    required
                    value={reason}
                    onChange={(event) => keep({ reason: event.target.value, message: revisionMessage })}
                  />
                </Field>
              </div>
              <div className="request-decision-actions">
                <Button type="submit" variant="danger" disabled={busy}>
                  {i18n.t('Reject')}
                </Button>
                <Button variant="ghost" disabled={busy} onClick={() => void stopRejecting()}>
                  {i18n.t('Cancel')}
                </Button>
              </div>
            </form>
          )}
          {canSubmit && item.status !== 'cancelled' && !printed && stageId !== 'printing' && (
            <form
              className="form request-replace"
              noValidate
              onSubmit={async (event) => {
                event.preventDefault();
                const errors = checkFields(event.currentTarget, ['message']);
                setMessageError(errors.message);
                if (errors.message) return;
                try {
                  await action(
                    '/file',
                    {
                      version: item.version,
                      ...(await requestFile(file, libraryId)),
                      message: revisionMessage,
                    },
                    'PUT'
                  );
                } catch (err) {
                  notify((err as Error).message, true);
                }
              }}
            >
              {!libraryId && (
                <FileDrop onChange={setFile} hint={i18n.t('Replacing the file requires a new approval')} />
              )}
              <LibraryFileSelect
                value={libraryId}
                change={(id) => {
                  setLibraryId(id);
                  setFile(null);
                }}
              />
              <Field label={i18n.t('Revision message')} error={messageError}>
                <textarea
                  name="message"
                  required
                  maxLength={1000}
                  value={revisionMessage}
                  onChange={(event) => keep({ reason, message: event.target.value })}
                  placeholder={i18n.t('Example: Adjusted wall thickness and improved supports')}
                />
              </Field>
              <div className="request-replace-actions">
                {['pending', 'approved'].includes(item.status) && (
                  <Button
                    variant="ghost"
                    className="danger request-cancel"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        await askConfirm({
                          title: i18n.t('Cancel “{{name}}”?', { name: item.title }),
                          message: i18n.t('It leaves review and the print queue. This can’t be undone.'),
                          action: i18n.t('Cancel request'),
                          dismiss: i18n.t('Back'),
                          danger: true,
                        })
                      )
                        void action('/cancel', { version: item.version });
                    }}
                  >
                    {i18n.t('Cancel request')}
                  </Button>
                )}
                <RequestSubmitButton busy={busy}>{i18n.t('Submit new version')}</RequestSubmitButton>
              </div>
            </form>
          )}
        </div>
      </div>
      {repeating && <NewRequestDialog from={item} close={() => setRepeating(false)} created={repeated} />}
      {approving && (
        <ApprovalDialog
          item={item}
          enqueue={approving.enqueue}
          reason={approving.enqueue ? '' : reason}
          close={() => setApproving(null)}
          approved={async () => {
            sent();
            await refresh();
          }}
        />
      )}
    </Card>
  );
}
