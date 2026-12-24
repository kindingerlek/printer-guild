import i18n from '../i18n';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { may } from '../permissions';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { askConfirm } from '../components/ConfirmDialog';
import { DateTime } from '../components/DateTime';
import { Modal } from '../components/Modal';
import { PageHeader } from '../components/PageHeader';
import { Panel } from '../components/Panel';
import { RowActions } from '../components/RowActions';
import { Hint } from '../components/Tooltip';
import { bytes } from '../library/types';

export interface Timelapse {
  id: string;
  file: string;
  status: string;
  printerName: string;
  startedAt: number;
  seconds?: number;
  size?: number;
  outcome?: string;
  frames?: number;
  error?: string;
}
interface NativePrinter {
  printerId: string;
  printerName: string;
  items: { name: string; date?: number; size?: number }[];
}
interface Storage {
  timelapses: { count: number; bytes: number };
  disk?: { free: number };
}
type Video = { title: string; url: string; download: string; name?: string };
const status: Record<string, string> = { recording: 'Recording', encoding: 'Making video', failed: 'Failed' };
const outcomes: Record<string, string> = {
  cancelled: 'Cancelled',
  failed: 'Failed',
  error: 'Failed',
  unknown: 'Unknown',
};
const downloadIcon = <path d="M12 4v11m-4-4 4 4 4-4M5 20h14" />;

// A printer's own videos come without a header that says to save them.
function save({ download, name = '' }: Video) {
  const link = document.createElement('a');
  link.href = download;
  link.download = name;
  link.click();
}

function StateBadge({ item }: { item: Timelapse }) {
  if (item.status === 'failed') return <Badge tone="danger">{i18n.t('Failed')}</Badge>;
  if (item.status !== 'ready') return <Badge tone="info">{i18n.t(status[item.status] || item.status)}</Badge>;
  // How the print ended, when it isn't what is expected.
  if (!item.outcome || item.outcome === 'completed') return null;
  return (
    <Badge tone={outcomes[item.outcome] === 'Failed' ? 'danger' : 'neutral'}>
      {i18n.t('Print: {{outcome}}', { outcome: i18n.t(outcomes[item.outcome] || 'Stopped') })}
    </Badge>
  );
}

export function TimelapseCard({
  item,
  play,
  remove,
}: {
  item: Timelapse;
  play: (video: Video) => void;
  remove: (item: Timelapse) => void;
}) {
  const [poster, setPoster] = useState(true);
  const ready = item.status === 'ready',
    url = `/api/timelapses/${encodeURIComponent(item.id)}/video`,
    video = { title: item.file, url, download: `${url}?download` };
  const facts = [
    item.printerName,
    item.seconds && `${Math.round(item.seconds)} s`,
    item.size && bytes(item.size),
    item.status === 'recording' && item.frames && i18n.t('{{count}} frames', { count: item.frames }),
  ].filter(Boolean);
  return (
    <article className="tl-card">
      <button
        type="button"
        className="tl-media"
        disabled={!ready}
        // The Play button below says and does the same.
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => play(video)}
      >
        {ready && poster ? (
          <img
            src={`/api/timelapses/${encodeURIComponent(item.id)}/poster`}
            alt=""
            loading="lazy"
            onError={() => setPoster(false)}
          />
        ) : (
          <span className="tl-wait">{ready ? '▶' : i18n.t(status[item.status] || item.status)}</span>
        )}
      </button>
      <div className="tl-info">
        <Hint text={item.file} whenCut>
          <strong className="tl-file">{item.file}</strong>
        </Hint>
        <span className="tl-meta">
          <DateTime value={item.startedAt} /> · {facts.join(' · ')}
        </span>
        {item.error && !ready && <span className="tl-error">{item.error}</span>}
        <div className="tl-actions">
          <StateBadge item={item} />
          <RowActions
            label={i18n.t('More actions for {{name}}', { name: item.file })}
            main={
              ready && {
                label: i18n.t('Play'),
                name: i18n.t('Play {{name}}', { name: item.file }),
                run: () => play(video),
              }
            }
            secondary={[ready && { label: i18n.t('Download'), href: video.download, icon: downloadIcon }]}
            more={[
              may('timelapses:manage') &&
                item.status !== 'recording' && { label: i18n.t('Delete'), danger: true, run: () => remove(item) },
            ]}
          />
        </div>
      </div>
    </article>
  );
}

export function TimelapsesPage() {
  const [items, setItems] = useState<Timelapse[] | null>(null),
    [printers, setPrinters] = useState<NativePrinter[]>([]),
    [storage, setStorage] = useState<Storage | null>(null);
  const [message, setMessage] = useState(''),
    // The list itself couldn't be read, which can be tried again.
    [loadError, setLoadError] = useState(''),
    [video, setVideo] = useState<Video | null>(null),
    [revision, setRevision] = useState(0);
  const refresh = () => setRevision((value) => value + 1);
  async function remove(item: Timelapse) {
    const sure = await askConfirm({
      title: i18n.t('Delete this timelapse?'),
      message: i18n.t('The video of {{file}} is deleted for good.', { file: item.file }),
      action: i18n.t('Delete'),
      danger: true,
    });
    if (!sure) return;
    setMessage('');
    try {
      await api(`/api/timelapses/${encodeURIComponent(item.id)}`, 'DELETE');
      refresh();
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  useEffect(() => {
    let active = true;
    api<Timelapse[]>('/api/timelapses')
      .then((list) => {
        if (!active) return;
        setItems(list);
        setLoadError('');
      })
      .catch((e: Error) => {
        if (active) setLoadError(e.message);
      });
    api<NativePrinter[]>('/api/timelapses/printers')
      .then((list) => {
        if (active) setPrinters(list);
      })
      .catch(() => {
        if (active) setPrinters([]);
      });
    api<Storage>('/api/storage')
      .then((result) => {
        if (active) setStorage(result);
      })
      .catch(() => {
        if (active) setStorage(null);
      });
    const update = (event: Event) => {
      setItems((event as CustomEvent<Timelapse[]>).detail);
      refresh();
    };
    window.addEventListener('hub:timelapses', update);
    return () => {
      active = false;
      window.removeEventListener('hub:timelapses', update);
    };
  }, [revision]);
  const usage = storage && [
    i18n.t('{{count}} timelapses', { count: storage.timelapses.count }),
    i18n.t('{{size}} on disk', { size: bytes(storage.timelapses.bytes) }),
    storage.disk && i18n.t('{{size}} free', { size: bytes(storage.disk.free) }),
  ];
  return (
    <>
      <PageHeader
        title={i18n.t('Timelapses')}
        description={
          <>
            {i18n.t(
              "Recorded from each printer's camera and cropped like the camera. How often it takes a frame, how long the video is, and whether to record at all are set per printer in"
            )}{' '}
            <a href="#settings">{i18n.t('Settings')}</a>.
          </>
        }
      />
      {message && (
        <p role="alert" className="err">
          {message}
        </p>
      )}
      {loadError && (
        <div role="alert" className="tl-failed">
          <p className="err">{loadError}</p>
          <Button size="small" onClick={refresh}>
            {i18n.t('Try again')}
          </Button>
        </div>
      )}
      {!items && !loadError && <p className="tl-empty">{i18n.t('Loading…')}</p>}
      {!!items?.length && (
        <section>
          {usage && <p className="storage-line">{usage.filter(Boolean).join(' · ')}</p>}
          <div className="tl-grid">
            {items.map((item) => (
              <TimelapseCard key={item.id} item={item} play={setVideo} remove={remove} />
            ))}
          </div>
        </section>
      )}
      {items?.length === 0 && (
        <p className="tl-empty">
          {i18n.t(
            "No timelapses yet. They're made automatically for printers with a camera: start a print and it'll appear here when it finishes."
          )}
        </p>
      )}
      {printers.length > 0 && (
        <Panel>
          <Panel.Header>
            <Panel.Title>{i18n.t('On your printers')}</Panel.Title>
          </Panel.Header>
          <Panel.Description>
            {i18n.t('Timelapses stored on Klipper (moonraker-timelapse) and OctoPrint printers.')}
          </Panel.Description>
          <ul className="tl-native">
            {printers.flatMap((printer) =>
              printer.items.map((item) => {
                const url = `/api/printers/${encodeURIComponent(printer.printerId)}/timelapse?name=${encodeURIComponent(item.name)}`,
                  native = { title: item.name, url, download: url, name: item.name.split('/').pop() };
                return (
                  <li key={`${printer.printerId}:${item.name}`}>
                    <div className="tl-info">
                      <strong>{item.name}</strong>
                      <span className="tl-meta">
                        {printer.printerName}
                        {!!item.date && (
                          <>
                            {' · '}
                            <DateTime value={item.date} />
                          </>
                        )}
                        {!!item.size && ` · ${bytes(item.size)}`}
                      </span>
                    </div>
                    <RowActions
                      label={i18n.t('More actions for {{name}}', { name: item.name })}
                      main={{
                        label: i18n.t('Play'),
                        name: i18n.t('Play {{name}}', { name: item.name }),
                        run: () => setVideo(native),
                      }}
                      secondary={[{ label: i18n.t('Download'), run: () => save(native), icon: downloadIcon }]}
                    />
                  </li>
                );
              })
            )}
          </ul>
        </Panel>
      )}
      {video && (
        <Modal size="media" title={video.title} onClose={() => setVideo(null)}>
          <Modal.Body>
            <video className="tl-video" controls playsInline autoPlay src={video.url} />
            <Modal.Actions>
              <Button onClick={() => save(video)}>{i18n.t('Download')}</Button>
            </Modal.Actions>
          </Modal.Body>
        </Modal>
      )}
    </>
  );
}
