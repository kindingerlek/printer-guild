import i18n from '../i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { PrintLoading } from '../components/PrintLoading';
import type { LibraryItem } from '../library/types';
import { GcodeViewer } from '../gcode/GcodeViewer';
import { ModelViewer } from '@chestnutlabs/gcode-preview-react/model';
import { resolveModelScene } from '@chestnutlabs/gcode-model-renderer';
import type { ModelScene } from '@chestnutlabs/gcode-model-renderer';
const modelColor: [number, number, number] = [0.016807, 0.318547, 0.270498];

function ChestnutPreview({ item }: { item: LibraryItem }) {
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [modelScene, setModelScene] = useState<ModelScene | null>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const toolpath =
    /\.(gcode|gx|bgcode)$/i.test(item.name) ||
    /\.gcode\.3mf$/i.test(item.name) ||
    (item.kind === 'print' && /\.3mf$/i.test(item.name));
  useEffect(() => {
    const controller = new AbortController();
    setBytes(null);
    setModelScene(null);
    setError('');
    setReady(false);
    fetch(item.url || `/api/library/${encodeURIComponent(item.id)}/download`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(i18n.t('Could not load the file'));
        return response.arrayBuffer();
      })
      .then((buffer) => setBytes(new Uint8Array(buffer)))
      .catch((err: Error) => {
        if (err.name !== 'AbortError') setError(err.message);
      });
    return () => controller.abort();
  }, [item]);
  const file = useMemo(() => (bytes ? new File([bytes as BlobPart], item.name) : null), [bytes, item.name]);
  useEffect(() => {
    if (!bytes || toolpath) return;
    let active = true;
    setModelScene(null);
    void resolveModelScene({ kind: /\.stl$/i.test(item.name) ? 'stl' : '3mf', bytes })
      .then((scene) => {
        if (!active) return;
        setModelScene({
          ...scene,
          objects: scene.objects.map((object) => ({
            ...object,
            material: { color: modelColor },
            geometry: { ...object.geometry, colors: undefined },
          })),
        });
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [bytes, item.name, toolpath]);
  // From the start, so the dialog has its final size while the file downloads.
  if (toolpath) return <GcodeViewer file={file} failure={error} />;
  return (
    <div className="chestnut-stage">
      {modelScene && !error && (
        <ModelViewer source={modelScene} onReady={() => setReady(true)} onError={(err) => setError(err.message)} />
      )}
      {!ready && !error && <PrintLoading />}
      {error && (
        <p className="pv-msg err" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function PreviewDialog({ item, close }: { item: LibraryItem; close: () => void }) {
  const chestnut = /\.(stl|3mf|gcode|gx|bgcode)$/i.test(item.name);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fallbackImage, setFallbackImage] = useState(false);
  const [message, setMessage] = useState('Loading…'),
    [dimensions, setDimensions] = useState('');
  useEffect(() => {
    if (chestnut || item.imageUrl || !canvas.current) return;
    setMessage('Loading…');
    setDimensions('');
    return window.Preview?.mount(item, canvas.current, {
      ready: (value) => {
        setMessage('');
        setDimensions(value);
      },
      error: (message) => {
        if (item.fallbackImageUrl) setFallbackImage(true);
        else setMessage(message);
      },
      fallback: () => {
        close();
        window.dispatchEvent(new CustomEvent('hub:picture', { detail: { id: item.id, name: item.name } }));
      },
    });
  }, [item]);
  return (
    <Modal full titleId="preview-title" onClose={close} className="preview-dialog">
      <Modal.Body>
        <Modal.Header className="finance-dialog-head">
          <h3 id="preview-title">{item.name}</h3>
          <Button variant="ghost" size="small" onClick={close} aria-label={i18n.t('Close')}>
            ✕
          </Button>
        </Modal.Header>
        {chestnut ? (
          <ChestnutPreview item={item} />
        ) : (
          <>
            <div className="pv-stage">
              {item.imageUrl || fallbackImage ? (
                <img src={item.imageUrl || item.fallbackImageUrl} alt={item.name} className="request-preview-image" />
              ) : (
                <canvas ref={canvas} className="pv-canvas" />
              )}
              {!item.imageUrl &&
                !fallbackImage &&
                message &&
                (message === 'Loading…' ? <PrintLoading /> : <p className="pv-msg dlg-hint">{message}</p>)}
            </div>
            <p className="dlg-hint pv-dims">{dimensions}</p>
          </>
        )}
      </Modal.Body>
    </Modal>
  );
}
export function PreviewDialogHost() {
  const [item, setItem] = useState<LibraryItem | null>(null);
  useEffect(() => {
    const open = (event: Event) => setItem((event as CustomEvent<LibraryItem>).detail);
    window.addEventListener('hub:preview', open);
    return () => window.removeEventListener('hub:preview', open);
  }, []);
  return item && <PreviewDialog item={item} close={() => setItem(null)} />;
}
