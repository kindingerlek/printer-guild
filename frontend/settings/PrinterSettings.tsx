import i18n from '../i18n';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { allPrinters } from '../../lib/permissions';
import { currentUser } from '../permissions';
import { Badge } from '../components/Badge';
import type { BadgeTone } from '../components/Badge';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Checkbox';
import { askConfirm } from '../components/askConfirm';
import { Field, checkFields } from '../components/Field';
import { Modal } from '../components/Modal';
import { Panel } from '../components/Panel';
import { RowActions } from '../components/RowActions';
import { Select } from '../components/Select';

type TypeField = { key: string; type: string; label: string; required?: boolean; placeholder?: string; help?: string };
type Profile = { vendor: string; machine: string };
type PrinterType = { type: string; label: string; help?: string; fields: TypeField[]; slicer?: Profile };
type Machine = { vendor: string; machines: string[] };
type Config = {
  id: string;
  name: string;
  type: string;
  host?: string;
  modelMatch?: string;
  timelapse?: boolean;
  timelapseEvery?: { layers?: number; seconds?: number };
  timelapseLength?: number;
  failureWatch?: { action: string; sensitivity: string };
  slicer?: Profile | null;
  [key: string]: unknown;
};
const states: Record<string, [string, BadgeTone]> = {
  offline: ['Offline', 'neutral'],
  idle: ['Ready', 'ok'],
  preparing: ['Preparing', 'info'],
  heating: ['Heating', 'info'],
  printing: ['Printing', 'info'],
  pausing: ['Pausing', 'warn'],
  paused: ['Paused', 'warn'],
  cancelling: ['Cancelling', 'warn'],
  completed: ['Done', 'ok'],
  busy: ['Busy', 'info'],
  error: ['Error', 'danger'],
};
const stateText = (status: string) => i18n.t(states[status]?.[0] || status);

export function PrinterDialog({
  printer,
  live,
  types,
  machines,
  close,
  saved,
}: {
  printer: Config | null;
  live?: { online: boolean; camera?: string; capabilities?: Record<string, boolean> }; // as it is now
  types: PrinterType[];
  machines: Machine[] | null;
  close: () => void;
  saved: (message: string) => void;
}) {
  const [type, setType] = useState(printer?.type || types[0]?.type || ''),
    selectedType = types.find((entry) => entry.type === type);
  const initialProfile = printer?.slicer || selectedType?.slicer || null;
  const [vendor, setVendor] = useState(initialProfile?.vendor || ''),
    [machine, setMachine] = useState(initialProfile?.machine || ''),
    [timelapse, setTimelapse] = useState(printer?.timelapse !== false),
    [watch, setWatch] = useState(!!printer?.failureWatch),
    [detector, setDetector] = useState<{ installed: boolean; ready: boolean } | null>(null),
    [advanced, setAdvanced] = useState(!!printer?.modelMatch),
    [busy, setBusy] = useState(false),
    [errors, setErrors] = useState<Partial<Record<string, string>>>({}),
    [result, setResult] = useState(''),
    [ok, setOk] = useState(false);
  useEffect(() => {
    api<{ installed: boolean; ready: boolean }>('/api/failure-detector')
      .then(setDetector)
      .catch(() => {}); // it can be turned on without knowing
  }, []);
  // While a printer is offline there's no telling whether it has a camera.
  const noCamera = !!live?.online && !live.camera;
  const canPause = live?.capabilities?.pause !== false;
  const every = printer?.timelapseEvery?.seconds
    ? `seconds:${printer.timelapseEvery.seconds}`
    : `layers:${printer?.timelapseEvery?.layers || 1}`;
  const frameOptions = [
    ['layers:1', 'Every layer'],
    ['layers:2', 'Every 2 layers'],
    ['layers:5', 'Every 5 layers'],
    ['layers:10', 'Every 10 layers'],
    ['seconds:30', 'Every 30 seconds'],
    ['seconds:60', 'Every minute'],
    ['seconds:300', 'Every 5 minutes'],
  ];
  const lengthOptions = [
    ['0', 'Automatic'],
    ['15', '15 seconds'],
    ['30', '30 seconds'],
    ['60', '1 minute'],
    ['120', '2 minutes'],
  ];
  if (!frameOptions.some(([value]) => value === every))
    frameOptions.push([
      every,
      every.startsWith('seconds:')
        ? i18n.t('Every {{count}} seconds', { count: every.split(':')[1] })
        : i18n.t('Every {{count}} layers', { count: every.split(':')[1] }),
    ]);
  const length = String(printer?.timelapseLength || 0);
  if (!lengthOptions.some(([value]) => value === length))
    lengthOptions.push([length, i18n.t('{{count}} seconds', { count: length })]);
  const list = machines?.find((entry) => entry.vendor === vendor)?.machines || [];
  function changeVendor(value: string, chosen?: string) {
    const options = machines?.find((entry) => entry.vendor === value)?.machines || [];
    setVendor(value);
    setMachine(
      chosen && options.includes(chosen) ? chosen : options.find((entry) => /\b0\.4\b/.test(entry)) || options[0] || ''
    );
  }
  function values(form: HTMLFormElement) {
    const data = new FormData(form),
      [unit, n] = String(data.get('every')).split(':');
    const body: Record<string, unknown> = {
      type,
      name: String(data.get('name') || '').trim(),
      modelMatch: String(data.get('modelMatch') || '').trim(),
      timelapse,
      timelapseEvery: { [unit]: Number(n) },
      timelapseLength: Number(data.get('length')),
      failureWatch: watch ? { action: data.get('watchAction'), sensitivity: data.get('watchSensitivity') } : null,
    };
    for (const field of selectedType?.fields || [])
      body[field.key] = field.type === 'checkbox' ? data.has(field.key) : String(data.get(field.key) || '').trim();
    if (machines) body.slicer = vendor ? { vendor, machine } : null;
    if (printer) body.id = printer.id;
    return body;
  }
  return (
    <Modal
      size="medium"
      title={printer ? i18n.t('Edit {{name}}', { name: printer.name }) : i18n.t('Add a printer')}
      onClose={close}
      busy={busy}
    >
      <Modal.Body>
        <form
          className="form ps-form"
          noValidate
          onInput={(event) => {
            const { name } = event.target as HTMLInputElement;
            if (errors[name]) setErrors({ ...errors, [name]: undefined });
          }}
          onSubmit={async (event) => {
            event.preventDefault();
            const wrong = checkFields(event.currentTarget, [
              'name',
              ...(selectedType?.fields || []).map((field) => field.key),
            ]);
            setErrors(wrong);
            if (Object.keys(wrong).length) return;
            const body = values(event.currentTarget);
            setBusy(true);
            setResult('');
            try {
              await api(
                printer ? `/api/printer-setup/${encodeURIComponent(printer.id)}` : '/api/printer-setup',
                printer ? 'PATCH' : 'POST',
                body
              );
              saved(`${printer ? i18n.t('Saved') : i18n.t('Added')} ${body.name}`);
              close();
            } catch (err) {
              setOk(false);
              setResult((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <section className="form ps-section" aria-labelledby="ps-connection-title">
            <h4 id="ps-connection-title">{i18n.t('Printer details')}</h4>
            <Field label={i18n.t('Type')} help={selectedType?.help && i18n.t(selectedType.help)}>
              <Select
                value={type}
                disabled={!!printer || busy}
                pick={(value) => {
                  setType(value);
                  setErrors({});
                  const profile = types.find((entry) => entry.type === value)?.slicer;
                  changeVendor(profile?.vendor || '', profile?.machine);
                }}
                options={types.map((entry) => ({ id: entry.type, text: i18n.t(entry.label) }))}
              />
            </Field>
            <Field label={i18n.t('Name')} error={errors.name}>
              <input
                name="name"
                maxLength={40}
                required
                placeholder={i18n.t('e.g. Voron 2.4')}
                defaultValue={printer?.name || ''}
                autoFocus
              />
            </Field>
            {selectedType?.fields.map((field) => {
              const secret = field.type === 'password',
                kept = secret && !!printer?.[`${field.key}Set`];
              // Each type has its own fields, even where their names match.
              const key = `${type} ${field.key}`;
              return field.type === 'checkbox' ? (
                <Checkbox
                  key={key}
                  name={field.key}
                  label={i18n.t(field.label)}
                  defaultChecked={!!printer?.[field.key]}
                />
              ) : (
                <Field
                  key={key}
                  label={`${i18n.t(field.label)}${field.required ? '' : ` (${i18n.t('optional')})`}`}
                  help={field.help && i18n.t(field.help)}
                  error={errors[field.key]}
                >
                  <input
                    name={field.key}
                    type={secret ? 'password' : 'text'}
                    defaultValue={secret ? '' : String(printer?.[field.key] ?? '')}
                    placeholder={
                      kept
                        ? i18n.t('Saved — leave empty to keep it')
                        : field.placeholder
                          ? i18n.t(field.placeholder)
                          : ''
                    }
                    autoComplete={secret ? 'new-password' : 'off'}
                    spellCheck={false}
                    required={!!field.required && !kept}
                  />
                </Field>
              );
            })}
          </section>
          <section className="form ps-section" aria-labelledby="ps-timelapse-title">
            <h4 id="ps-timelapse-title">{i18n.t('Timelapse')}</h4>
            <Checkbox
              label={i18n.t('Record a timelapse of every print (printers with a camera)')}
              checked={timelapse}
              onChange={(event) => setTimelapse(event.target.checked)}
            />
            <div className="form-row" hidden={!timelapse}>
              <Field label={i18n.t('Take a frame')}>
                <Select
                  name="every"
                  defaultValue={every}
                  searchable={false}
                  options={frameOptions.map(([id, label]) => ({ id, text: i18n.t(label) }))}
                />
              </Field>
              <Field
                label={i18n.t('Video length')}
                explanation={i18n.t(
                  'Automatic is 10 seconds plus 5 per hour printed. A video can only be as long as its frames allow. Changes also apply to a print already running, but not to finished videos.'
                )}
              >
                <Select
                  name="length"
                  defaultValue={length}
                  options={lengthOptions.map(([id, label]) => ({ id, text: i18n.t(label) }))}
                />
              </Field>
            </div>
          </section>
          <section className="form ps-section" aria-labelledby="ps-watch-title">
            <h4 id="ps-watch-title">{i18n.t('Failure detection')}</h4>
            <Checkbox
              label={i18n.t('Watch the camera for print failures')}
              checked={watch}
              disabled={noCamera && !watch}
              onChange={(event) => setWatch(event.target.checked)}
            />
            <p className="dlg-hint">
              {noCamera
                ? i18n.t('This printer has no camera.')
                : detector && !detector.installed
                  ? i18n.t(
                      'The detector isn’t installed, so nothing is watched. The installation guide says how to add it.'
                    )
                  : detector && !detector.ready
                    ? i18n.t('The detector isn’t answering now. It may still be starting.')
                    : i18n.t('Looks for spaghetti and loose parts every 10 seconds, on the hub’s own machine.')}
            </p>
            <div className="form-row" hidden={!watch}>
              <Field
                label={i18n.t('If the print is probably failing')}
                explanation={i18n.t(
                  'It can be wrong. Try Only notify for a few prints before letting the hub pause them. The hub never cancels or resumes a print by itself.'
                )}
              >
                <Select
                  name="watchAction"
                  defaultValue={canPause ? printer?.failureWatch?.action || 'notify' : 'notify'}
                  searchable={false}
                  options={[
                    { id: 'notify', text: i18n.t('Only notify') },
                    ...(canPause ? [{ id: 'pause', text: i18n.t('Notify and pause') }] : []),
                  ]}
                />
              </Field>
              <Field
                label={i18n.t('Sensitivity')}
                explanation={i18n.t('High notices failures sooner, with more false alarms. Low is the opposite.')}
              >
                <Select
                  name="watchSensitivity"
                  defaultValue={printer?.failureWatch?.sensitivity || 'medium'}
                  searchable={false}
                  options={[
                    { id: 'low', text: i18n.t('Low') },
                    { id: 'medium', text: i18n.t('Medium') },
                    { id: 'high', text: i18n.t('High') },
                  ]}
                />
              </Field>
            </div>
          </section>
          <section className="form ps-section" aria-labelledby="ps-slicer-title">
            <h4 id="ps-slicer-title">{i18n.t('Slice with')}</h4>
            {machines ? (
              <>
                <Field label={i18n.t('Brand')}>
                  <Select
                    value={vendor}
                    pick={(value) => changeVendor(value)}
                    options={[
                      { id: '', text: i18n.t('Don’t slice for this printer') },
                      ...machines.map((entry) => ({ id: entry.vendor, text: entry.vendor })),
                    ]}
                  />
                </Field>
                {!!list.length && (
                  <Field
                    label={i18n.t('OrcaSlicer printer')}
                    help={i18n.t(
                      'The OrcaSlicer profile used when you slice models for this printer. Pick the closest match.'
                    )}
                  >
                    <Select
                      value={machine}
                      pick={setMachine}
                      options={list.map((entry) => ({ id: entry, text: entry }))}
                    />
                  </Field>
                )}
              </>
            ) : (
              <p className="dlg-hint">
                {[
                  machine,
                  i18n.t('The slicer isn’t running, so the profile can’t be picked now. You can set it later.'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </section>
          <details className="ps-advanced" open={advanced} onToggle={(event) => setAdvanced(event.currentTarget.open)}>
            <summary>{i18n.t('Advanced')}</summary>
            <Field
              label={i18n.t('Sliced-file check')}
              explanation={i18n.t(
                'A pattern matched against the printer name in a G-code file’s header. Files that don’t match are refused. Leave empty to skip the check.'
              )}
            >
              <input
                name="modelMatch"
                placeholder={i18n.t('e.g. voron|v2.4')}
                spellCheck={false}
                defaultValue={printer?.modelMatch || ''}
              />
            </Field>
          </details>
          {result && (
            <p className={`ps-result ${ok ? 'ok' : 'bad'}`} role="status">
              {result}
            </p>
          )}
          <Modal.Actions>
            <Button
              className="grow-left"
              disabled={busy}
              onClick={async (event) => {
                const form = event.currentTarget.closest('form');
                if (!form) return;
                setBusy(true);
                setOk(true);
                setResult(i18n.t('Connecting… (up to 10 seconds)'));
                try {
                  const answer = await api<{
                    ok: boolean;
                    model?: string;
                    firmware?: string;
                    status?: string;
                    error?: string;
                  }>('/api/printer-setup/test', 'POST', values(form));
                  setOk(answer.ok);
                  setResult(
                    answer.ok
                      ? `${i18n.t('Connected')}: ${[answer.model, answer.firmware, answer.status && stateText(answer.status)].filter(Boolean).join(' · ')}`
                      : i18n.t('Couldn’t connect: {{error}}', { error: answer.error })
                  );
                } catch (err) {
                  setOk(false);
                  setResult((err as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {i18n.t('Test connection')}
            </Button>
            <Modal.Cancel />
            <Button variant="primary" type="submit" disabled={busy}>
              {printer ? i18n.t('Save') : i18n.t('Add printer')}
            </Button>
          </Modal.Actions>
        </form>
      </Modal.Body>
    </Modal>
  );
}

export function PrinterSettings() {
  const [printers, setPrinters] = useState<Config[]>([]),
    [types, setTypes] = useState<PrinterType[]>([]),
    [machines, setMachines] = useState<Machine[] | null>(null),
    [live, setLive] = useState(() => window.PrinterDashboard?.list() || []),
    [dialog, setDialog] = useState<Config | null | false>(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const refresh = async () => {
    try {
      const [list, types] = await Promise.all([
        api<Config[]>('/api/printer-setup'),
        api<PrinterType[]>('/api/printer-setup/types'),
      ]);
      setPrinters(list);
      setTypes(types);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const remove = async (printer: Config) => {
    if (
      !(await askConfirm({
        title: i18n.t('Remove {{name}}?', { name: printer.name }),
        message: i18n.t('Its job history and filament rolls stay in the log.'),
        action: i18n.t('Remove'),
        danger: true,
      }))
    )
      return;
    try {
      await api(`/api/printer-setup/${encodeURIComponent(printer.id)}`, 'DELETE');
      setNotice(i18n.t('Removed {{name}}', { name: printer.name }));
      await refresh();
    } catch (err) {
      setNotice('');
      setError((err as Error).message);
    }
  };
  useEffect(() => {
    void refresh();
    api<Machine[]>('/api/printer-setup/machines')
      .then(setMachines)
      .catch(() => setMachines(null));
    const update = (event: Event) => {
      setLive((event as CustomEvent<typeof live>).detail);
    };
    window.addEventListener('hub:printers', update);
    return () => window.removeEventListener('hub:printers', update);
  }, []);
  useEffect(() => {
    const openFromRoute = () => {
      if (location.hash === '#settings/add' && types.length) {
        setDialog(null);
        history.replaceState(null, '', '#settings');
      }
    };
    openFromRoute();
    window.addEventListener('hashchange', openFromRoute);
    return () => window.removeEventListener('hashchange', openFromRoute);
  }, [types]);
  return (
    <>
      <Panel>
        <Panel.Header>
          <Panel.Title>{i18n.t('Printers')}</Panel.Title>
          <Button
            variant="primary"
            disabled={!types.length || !allPrinters(currentUser())}
            onClick={() => setDialog(null)}
          >
            {i18n.t('Add printer')}
          </Button>
        </Panel.Header>
        <Panel.Description className="dlg-hint">
          {i18n.t(
            'Klipper (Moonraker), OctoPrint, Prusa (PrusaLink), FlashForge Adventurer 5M and Anycubic Kobra X printers connect over your network. Job history stays when you remove a printer.'
          )}
        </Panel.Description>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        <ul className="ps-list ps-printers">
          {printers.map((printer) => {
            const state = live.find((entry) => entry.id === printer.id),
              status = state?.online ? state.status : 'offline',
              problem = !state?.online && state?.error,
              where = [i18n.t(types.find((entry) => entry.type === printer.type)?.label || printer.type), printer.host]
                .filter(Boolean)
                .join(' · ');
            return (
              <li key={printer.id}>
                <div className="ps-info">
                  <strong>{printer.name}</strong>
                  <span className="ps-where">{where}</span>
                </div>
                <Badge tone={states[status]?.[1]}>{stateText(status)}</Badge>
                <RowActions
                  label={i18n.t('More actions for {{name}}', { name: printer.name })}
                  main={{ label: i18n.t('Edit'), run: () => setDialog(printer) }}
                  more={[{ label: i18n.t('Remove'), danger: true, run: () => void remove(printer) }]}
                />
                {problem && <span className="ps-error">{problem}</span>}
              </li>
            );
          })}
        </ul>
        {!printers.length && !error && (
          <p className="ps-empty">
            {i18n.t('No printers yet.')} <strong>{i18n.t('Add printer')}</strong> {i18n.t('to connect your first one.')}
          </p>
        )}
      </Panel>
      {dialog !== false && (
        <PrinterDialog
          printer={dialog}
          live={live.find((entry) => entry.id === dialog?.id)}
          types={types}
          machines={machines}
          close={() => setDialog(false)}
          saved={(message) => {
            setNotice(message);
            void refresh();
          }}
        />
      )}
    </>
  );
}
