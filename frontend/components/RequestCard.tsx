import i18n from '../i18n';
import { can } from '../permissions';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../api';
import { requestBody } from '../library/RequestFromLibrary';
import { LibraryFileSelect } from '../requests/LibraryFileSelect';
import type { RequestItem, RequestVersion, User } from '../types';
import { FileDrop } from './FileDrop';
import { Badge, type BadgeTone } from './Badge';
import { Button } from './Button';
import { Card } from './Card';
import { Comments } from './Comments';
import { PhotoPicker } from './Photos';
import { DateTime } from './DateTime';
import { checkFields, Field } from './Field';
import { askDiscard } from './leaveGuard';
import { CardActions, CardHead, CardText } from './PrintCard';
import { useTooltip } from './Tooltip';
import { RequestSubmitButton } from './RequestSubmitButton';
import { askConfirm } from './ConfirmDialog';
import type { LibraryItem } from '../library/types';
import { ApprovalDialog } from '../requests/ApprovalDialog';
import { NewRequestDialog } from '../requests/NewRequestDialog';
import { RequestTimeline } from '../requests/RequestTimeline';
import { RequestForecast, isPrintReady } from '../requests/RequestForecast';
import { RichText } from '../richtext/RichText';
import { plainText } from '../../lib/markdown';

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
export const StageBadge = ({ id }: { id: StageId }) => <Badge tone={stageTones[id]}>{i18n.t(stageLabels[id])}</Badge>;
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

export const EmptyThumb = () => (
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
    [reasonPhotos, setReasonPhotos] = useState<string[]>([]),
    [versionPhotos, setVersionPhotos] = useState<string[]>([]),
    [sendingPhotos, setSendingPhotos] = useState(false),
    [repeating, setRepeating] = useState(false),
    [approving, setApproving] = useState<{ enqueue: boolean } | null>(null);
  function keep(next: { reason: string; message: string }) {
    setReason(next.reason);
    setRevisionMessage(next.message);
    if (next.reason || next.message) drafts.set(draftKey, next);
    else drafts.delete(draftKey);
  }
  const sent = () => {
    keep({ reason: '', message: '' });
    setReasonPhotos([]);
    setVersionPhotos([]);
  };
  async function stopRejecting() {
    if ((reason.trim() || reasonPhotos.length) && !(await askDiscard())) return;
    keep({ reason: '', message: revisionMessage });
    setReasonPhotos([]);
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
  const reviews = item.status === 'pending' && can(user, 'print:review');
  const canReview = reviews && item.ownerId !== user.id; // someone else decides on their own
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
  return (
    <Card
      className="request-card"
      onClick={(event) => {
        if (
          (event.target as HTMLElement).closest(
            'button, a, input, select, textarea, label, summary, dialog, .request-details-content, .card-actions'
          )
        )
          return;
        toggleDetails();
      }}
    >
      <CardHead
        badge={<StageBadge id={stageId} />}
        title={
          <button
            type="button"
            className="request-title request-card-toggle"
            aria-expanded={detailsOpen}
            aria-controls={detailsId}
            onClick={toggleDetails}
          >
            {item.title}
          </button>
        }
        owner={item.ownerName}
        ownerId={item.ownerId}
        actions={
          <CardActions
            title={item.title}
            actions={[
              canSubmit &&
                printed && {
                  label: i18n.t('Request again'),
                  name: i18n.t('Request again'),
                  run: () => setRepeating(true),
                },
              canSubmit &&
                !!item.canReopen && {
                  label: i18n.t('Reopen'),
                  name: i18n.t('Reopen request'),
                  primary: true,
                  disabled: busy,
                  run: () => void action('/reopen', { version: item.version }),
                },
              (canReview || canOwnerQueue) &&
                canQueue && {
                  label: i18n.t(canReview ? 'Approve and queue' : 'Add to print queue'),
                  name: i18n.t(canReview ? 'Approve and queue' : 'Add to print queue'),
                  primary: true,
                  disabled: busy,
                  run: () =>
                    canReview ? setApproving({ enqueue: true }) : void action('/enqueue', { version: item.version }),
                },
              canReview && {
                label: i18n.t('Approve'),
                name: i18n.t('Approve request'),
                disabled: busy,
                run: () => setApproving({ enqueue: false }),
              },
              canReview && {
                label: i18n.t('Reject'),
                name: i18n.t('Reject request'),
                danger: true,
                disabled: busy,
                run: () => {
                  setDetailsOpen(true);
                  setRejecting(true);
                  if (detailsOpen && rejecting) reasonInput.current?.focus();
                },
              },
            ]}
          />
        }
      />
      <div className="card-body">
        <Thumbnail item={item} notify={notify} />
        <CardText
          file={item.fileName}
          version={item.version}
          date={item.createdAt}
          estimate={item.estimate}
          material={item.material}
          grams={item.grams}
          notes={item.notes}
        >
          {reviews && !canReview && (
            <p className="request-notes">{i18n.t('Someone else has to review your own request.')}</p>
          )}
          {canSubmit && item.canReopen && (
            <p className="request-notes">
              {i18n.t('It was approved. Reopen it to print the same file without a new review.')}
            </p>
          )}
          {waiting && !canOwnerQueue && (
            <p className="request-notes">
              {i18n.t(
                'Can’t go to the print queue: it needs a G-code or GX file with material, time and weight. Submit a sliced version.'
              )}
            </p>
          )}
          {canOwnerQueue && ['failed', 'cancelled'].includes(item.printOutcome || '') && (
            <p className="request-notes">
              {i18n.t('The last print didn’t finish. You can add it to the queue again.')}
            </p>
          )}
        </CardText>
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
            <span className="request-detail-label">{i18n.t('Model')}</span>
            <a className="request-file" href={`${url}/file`}>
              {item.fileName}
            </a>
            {item.libraryVersion && (
              <p className="request-notes">
                {i18n.t('From the library, version {{number}}', { number: item.libraryVersion })}
              </p>
            )}
          </div>
          {detailsOpen && <RequestForecast item={item} user={user} />}
          {detailsOpen && <RequestTimeline item={item} />}
          {detailsOpen && printed && item.ownerId === user.id && (
            <div className="request-comments">
              <span className="request-detail-label">{i18n.t('Comments on the print')}</span>
              <Comments kind="request" id={item.id} />
            </div>
          )}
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
                {version.decisionReason && ` · ${plainText(version.decisionReason)}`}{' '}
                {version.message && ` · ${plainText(version.message)}`} · SHA-256 {version.fileSha256}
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
                void action('/decision', {
                  decision: 'rejected',
                  reason,
                  version: item.version,
                  photos: reasonPhotos,
                });
              }}
            >
              <div className="request-reason-highlight">
                <Field label={i18n.t('Reason for rejection')} error={reasonError}>
                  <RichText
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
              {can(user, 'photos:upload') && (
                <PhotoPicker photos={reasonPhotos} change={setReasonPhotos} busy={setSendingPhotos} disabled={busy} />
              )}
              <div className="request-decision-actions">
                <Button type="submit" variant="danger" disabled={busy || sendingPhotos}>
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
                    requestBody(
                      { version: item.version, message: revisionMessage, photos: versionPhotos },
                      file,
                      libraryId
                    ),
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
                <RichText
                  name="message"
                  required
                  maxLength={1000}
                  value={revisionMessage}
                  onChange={(event) => keep({ reason, message: event.target.value })}
                  placeholder={i18n.t('Example: Adjusted wall thickness and improved supports')}
                />
              </Field>
              {can(user, 'photos:upload') && (
                <PhotoPicker photos={versionPhotos} change={setVersionPhotos} busy={setSendingPhotos} disabled={busy} />
              )}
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
                <RequestSubmitButton busy={busy || sendingPhotos}>{i18n.t('Submit new version')}</RequestSubmitButton>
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
