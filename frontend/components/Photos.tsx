import { useId, useRef, useState } from 'react';
import i18n from '../i18n';
import { Modal } from './Modal';
import { IconButton } from './Tooltip';

export const MAX_PHOTOS = 10;
const MAX_SIDE = 2048;
export const photoUrl = (id: string) => `/api/photos/${encodeURIComponent(id)}`;

// Drawn again, smaller: that also leaves out where and with what it was taken.
async function shrink(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(i18n.t('{{name}} could not be read. Use a JPEG, PNG or WebP photo.', { name: file.name }));
  }
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'white'; // JPEG has no transparency
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) throw new Error(i18n.t('Could not read the file'));
    return blob;
  } finally {
    bitmap.close();
  }
}

async function send(file: File): Promise<string> {
  const response = await fetch('/api/photos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: await shrink(file),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      data.error ? i18n.t(data.error) : i18n.t('Request failed ({{status}})', { status: response.status })
    );
  return data.id;
}

// Photos to go with something. Each is sent when chosen; the hub drops those
// that are never used.
export function PhotoPicker({
  photos,
  change,
  busy,
  disabled = false,
}: {
  photos: string[];
  change: (photos: string[]) => void;
  busy: (sending: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId(),
    [sending, setSending] = useState(0),
    [error, setError] = useState(''),
    latest = useRef(photos);
  latest.current = photos;
  async function add(files: File[]) {
    const room = MAX_PHOTOS - latest.current.length;
    setError(files.length > room ? i18n.t('You can add up to 10 photos') : '');
    const chosen = files.slice(0, room);
    if (!chosen.length) return;
    busy(true);
    try {
      for (const [index, file] of chosen.entries()) {
        setSending(chosen.length - index);
        const photo = await send(file);
        latest.current = [...latest.current, photo];
        change(latest.current);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(0);
      busy(false);
    }
  }
  const locked = disabled || !!sending;
  return (
    <div className="photo-picker">
      {!!photos.length && (
        <ul className="photo-grid" aria-label={i18n.t('Photos')}>
          {photos.map((photo, index) => (
            <li key={photo}>
              <img src={photoUrl(photo)} alt={i18n.t('Photo {{number}}', { number: index + 1 })} />
              <IconButton
                label={i18n.t('Remove photo {{number}}', { number: index + 1 })}
                disabled={locked}
                onClick={() => change(photos.filter((entry) => entry !== photo))}
              >
                <path d="M6 6l12 12M18 6 6 18" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {photos.length < MAX_PHOTOS && (
        <label className="btn small photo-add" data-disabled={locked || undefined} htmlFor={id}>
          <input
            id={id}
            type="file"
            accept="image/*"
            multiple
            disabled={locked}
            onChange={(event) => {
              const files = [...(event.target.files || [])];
              event.target.value = '';
              void add(files);
            }}
          />
          {i18n.t('Add photos')}
        </label>
      )}
      <span role="status">{sending ? i18n.t('Sending photos… {{count}} left', { count: sending }) : ''}</span>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

// Small pictures that open whole.
export function PhotoGrid({ photos }: { photos?: string[] }) {
  const [open, setOpen] = useState<number>();
  if (!photos?.length) return null;
  const name = (index: number) => i18n.t('Photo {{number}} of {{count}}', { number: index + 1, count: photos.length });
  return (
    <>
      <ul className="photo-grid" aria-label={i18n.t('Photos')}>
        {photos.map((photo, index) => (
          <li key={photo}>
            <button
              type="button"
              aria-label={i18n.t('Open photo {{number}}', { number: index + 1 })}
              onClick={() => setOpen(index)}
            >
              <img src={photoUrl(photo)} alt="" loading="lazy" />
            </button>
          </li>
        ))}
      </ul>
      {open !== undefined && (
        <Modal size="large" title={name(open)} onClose={() => setOpen(undefined)} dirty={false}>
          <Modal.Body className="photo-view">
            <img src={photoUrl(photos[open])} alt={name(open)} />
            {photos.length > 1 && (
              <div className="photo-steps">
                <button type="button" className="btn" disabled={!open} onClick={() => setOpen(open - 1)}>
                  {i18n.t('Previous')}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={open === photos.length - 1}
                  onClick={() => setOpen(open + 1)}
                >
                  {i18n.t('Next')}
                </button>
              </div>
            )}
          </Modal.Body>
        </Modal>
      )}
    </>
  );
}
