import i18n from '../i18n';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { may } from '../permissions';
import { Button } from '../components/Button';
import { askConfirm } from '../components/ConfirmDialog';
import { DateTime } from '../components/DateTime';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { Panel } from '../components/Panel';
import { RowActions } from '../components/RowActions';
import { Select } from '../components/Select';
import { SlicerServicePanel } from './SlicerServicePanel';

type Preset = { name: string | null; filamentId: string };
type Slot = {
  index: number;
  ready: boolean;
  material: string | null;
  brand: string | null;
  color: string | null;
  preset: Preset | null;
};
type Printer = { id: string; name: string; key: { createdAt: number } | null; slots: Slot[] };

const filamentName = (slot: Slot) => [slot.brand, slot.material].filter(Boolean).join(' ');

// The ID in a preset file exported from OrcaSlicer.
export function readPresetFile(text: string): Preset {
  let preset: Record<string, unknown> | null = null;
  try {
    preset = JSON.parse(text);
  } catch {
    // Not JSON: the same answer as for any other file.
  }
  if (!preset || typeof preset !== 'object' || !('filament_settings_id' in preset || 'filament_id' in preset))
    throw new Error(i18n.t('This isn’t an OrcaSlicer filament preset'));
  const id = Array.isArray(preset.filament_id) ? preset.filament_id[0] : preset.filament_id;
  if (typeof id !== 'string' || !id)
    throw new Error(
      i18n.t('The file has no filament ID. Presets based on another one share its ID, so pick that one or type the ID.')
    );
  return { filamentId: id, name: typeof preset.name === 'string' ? preset.name : null };
}

function PresetDialog({
  slot,
  printerId,
  close,
  saved,
}: {
  slot: Slot;
  printerId: string;
  close: () => void;
  saved: () => void;
}) {
  const [presets, setPresets] = useState<Preset[]>([]),
    [chosen, setChosen] = useState<Preset>(slot.preset || { name: null, filamentId: '' }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<Preset[]>(`/api/slicer-bridge/presets?printerId=${encodeURIComponent(printerId)}`)
      .then((list) => {
        if (active) setPresets(list);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [printerId]);
  const listed = presets.some((entry) => entry.name === chosen.name);
  return (
    <Modal
      size="small"
      title={i18n.t('Preset for {{filament}}', { filament: filamentName(slot) })}
      onClose={close}
      busy={busy}
      dirty={chosen.filamentId !== (slot.preset?.filamentId || '')}
    >
      <Modal.Body className="form">
        <form
          className="form"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            try {
              const { brand, material } = slot;
              await api('/api/slicer-bridge/presets', 'PUT', { brand, material, ...chosen });
              saved();
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          {!!presets.length && (
            <Field label={i18n.t('Preset')}>
              <Select
                value={listed ? chosen.name || '' : ''}
                pick={(name) =>
                  setChosen(presets.find((entry) => entry.name === name) || { name: null, filamentId: '' })
                }
                options={[
                  { id: '', text: chosen.filamentId ? i18n.t('Type the ID') : i18n.t('By material') },
                  ...presets.map((entry) => ({ id: entry.name || '', text: entry.name || '' })),
                ]}
              />
            </Field>
          )}
          <Field
            label={i18n.t('Filament ID')}
            help={i18n.t(
              'The slicer matches presets by this ID, such as GFL99. It’s the filament_id in an exported preset.'
            )}
          >
            <input
              value={chosen.filamentId}
              maxLength={64}
              placeholder="GFL99"
              spellCheck={false}
              onChange={(event) => setChosen({ name: null, filamentId: event.target.value })}
            />
          </Field>
          <Field label={i18n.t('Read from a preset file')}>
            <input
              type="file"
              accept=".json"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                try {
                  setChosen(readPresetFile(await file.text()));
                  setError('');
                } catch (err) {
                  setError((err as Error).message);
                }
              }}
            />
          </Field>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <Modal.Actions>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy}>
              {i18n.t('Save')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}

export function SlicerConnectionPage() {
  // Changing the slicer changes the presets offered below.
  const [round, setRound] = useState(0);
  return (
    <div className="page-sections">
      {may('settings:manage') && <SlicerServicePanel changed={() => setRound((n) => n + 1)} />}
      {(may('library:upload') || may('slicer:manage')) && <DesktopSlicers key={round} />}
    </div>
  );
}

function DesktopSlicers() {
  const [printers, setPrinters] = useState<Printer[]>([]),
    [issued, setIssued] = useState<{ printerId: string; key: string } | null>(null),
    [editing, setEditing] = useState<{ printerId: string; slot: Slot } | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const refresh = () =>
    api<{ printers: Printer[] }>('/api/slicer-bridge')
      .then(({ printers }) => setPrinters(printers))
      .catch((err: Error) => setError(err.message));
  useEffect(() => {
    void refresh();
  }, []);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await work();
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const warning = i18n.t('The current key stops working in every slicer that uses it.');
  const keyUrl = (id: string) => `/api/slicer-bridge/keys/${encodeURIComponent(id)}`;
  return (
    <>
      <Panel>
        <Panel.Header>
          <Panel.Title>{i18n.t('Connect your slicer')}</Panel.Title>
        </Panel.Header>
        <Panel.Description>
          {i18n.t(
            'Connect OrcaSlicer to read which filament is in each slot and send files to your library. PancakeSlicer can send files. Prints still start in the hub.'
          )}
        </Panel.Description>
        <Panel.Description>
          {i18n.t(
            'In the slicer, choose Moonraker (Klipper) as the connection type and enter this address and your key for the printer.'
          )}
        </Panel.Description>
        <p>
          {i18n.t('Address')}: <code>{location.origin}</code>
        </p>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <ul className="ps-list">
          {printers.map((printer) => (
            <li key={printer.id} className="slicer-key">
              <div className="ps-info">
                <strong>{printer.name}</strong>
                <span className="ps-where">
                  {printer.key ? (
                    <>
                      {i18n.t('Key created')} <DateTime value={printer.key.createdAt} />
                    </>
                  ) : (
                    i18n.t('No key yet')
                  )}
                </span>
                {issued?.printerId === printer.id && (
                  <span role="status">
                    <code className="slicer-key-value">{issued.key}</code>
                    <br />
                    {i18n.t('Copy this key now. It won’t be shown again.')}
                  </span>
                )}
              </div>
              <Button
                disabled={busy}
                onClick={async () => {
                  if (
                    printer.key &&
                    !(await askConfirm({
                      title: i18n.t('Replace the key for {{name}}?', { name: printer.name }),
                      message: warning,
                      action: i18n.t('Replace key'),
                    }))
                  )
                    return;
                  await run(async () => {
                    const { key } = await api<{ key: string }>(keyUrl(printer.id), 'POST');
                    setIssued({ printerId: printer.id, key });
                  });
                }}
              >
                {printer.key ? i18n.t('Replace key') : i18n.t('Create key')}
              </Button>
              {printer.key && (
                <RowActions
                  label={i18n.t('More actions for {{name}}', { name: printer.name })}
                  more={[
                    {
                      label: i18n.t('Remove key'),
                      danger: true,
                      run: async () => {
                        if (
                          !(await askConfirm({
                            title: i18n.t('Remove the key for {{name}}?', { name: printer.name }),
                            message: warning,
                            action: i18n.t('Remove key'),
                            danger: true,
                          }))
                        )
                          return;
                        await run(async () => {
                          await api(keyUrl(printer.id), 'DELETE');
                          setIssued(null);
                        });
                      },
                    },
                  ]}
                />
              )}
            </li>
          ))}
        </ul>
      </Panel>
      <Panel>
        <Panel.Header>
          <Panel.Title>{i18n.t('Filament presets')}</Panel.Title>
        </Panel.Header>
        <Panel.Description>
          {i18n.t(
            'Without a preset, the slicer picks a generic one for the material. The choice follows the brand and material, on every printer.'
          )}
        </Panel.Description>
        {printers.map((printer) => (
          <section key={printer.id} aria-label={printer.name}>
            <h4>{printer.name}</h4>
            {!printer.slots.length && (
              <p className="dlg-hint">{i18n.t('No filament known. Assign a roll to this printer first.')}</p>
            )}
            <ul className="ps-list">
              {printer.slots.map((slot) => {
                const loaded = slot.ready && !!slot.material;
                return (
                  <li key={slot.index}>
                    <span className="swatch" style={loaded && slot.color ? { background: slot.color } : undefined} />
                    <div className="ps-info">
                      <strong>{loaded ? filamentName(slot) : i18n.t('Empty')}</strong>
                      <span className="ps-where">
                        {i18n.t('Slot {{number}}', { number: slot.index + 1 })}
                        {loaded && ` · ${slot.preset?.name || slot.preset?.filamentId || i18n.t('By material')}`}
                      </span>
                    </div>
                    {loaded && may('slicer:manage') && (
                      <Button onClick={() => setEditing({ printerId: printer.id, slot })}>
                        {i18n.t('Set preset')}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </Panel>
      {editing && (
        <PresetDialog
          {...editing}
          close={() => setEditing(null)}
          saved={() => {
            setEditing(null);
            void refresh();
          }}
        />
      )}
    </>
  );
}
