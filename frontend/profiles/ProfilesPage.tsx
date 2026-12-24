import { FileDrop } from '../components/FileDrop';
import i18n from '../i18n';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { can } from '../permissions';
import type { User } from '../types';
import { Button } from '../components/Button';
import { askConfirm } from '../components/askConfirm';
import { DateTime } from '../components/DateTime';
import { Field } from '../components/Field';
import { Panel } from '../components/Panel';
import { RowActions } from '../components/RowActions';
import { Select } from '../components/Select';
import { compareValues } from '../components/SortHeader';
import { askReplacePresets } from '../settings/SlicerServicePanel';

interface Printer {
  id: string;
  name: string;
  type: string;
}
interface Preset {
  kind: string;
  name: string;
  inherits: string;
  source?: string;
  at?: number;
}
interface ImportResult {
  imported: { kind: string; name: string; changes: number; base: string }[];
  skipped: { name: string; reason: string }[];
  conflicts?: { name: string }[]; // PancakeSlicer has them with other values
}
const links: Record<string, { title: string; url: string; about: string }[]> = {
  flashforge: [
    {
      title: 'Adventurer 5M Pro Orca profile',
      url: 'https://www.printables.com/model/998738-flashforge-adventurer-5m-pro-orca-profile-new-04mm',
      about: 'Viking3DK, on Printables · Tuned PLA for 0.4 and 0.6 mm nozzles; PETG, ASA and TPU in progress.',
    },
    {
      title: 'Orca filament profiles',
      url: 'https://eolasprints.com/en-us/blogs/3d-filament-print-profiles/orca-flashforge-flash-studio-filament-profiles-eolas-prints',
      about: 'Eolas Prints · 18 presets for Eolas PLA, PETG, ABS, ASA and TPU.',
    },
  ],
  anycubic: [
    {
      title: 'Anycubic Kobra LAN (OrcaSlicer add-on)',
      url: 'https://cloud.orcaslicer.com/p/530b0570abc7',
      about: "OrcaSlicer cloud · Anycubic Slicer Next's qualities and filaments for the Kobra X.",
    },
  ],
};

export function ProfilesPage() {
  const [printers, setPrinters] = useState<Printer[]>([]),
    [printerId, setPrinterId] = useState(''),
    [available, setAvailable] = useState<boolean | null>(null), // null until the slicer was asked
    [pancake, setPancake] = useState(false),
    [attempt, setAttempt] = useState(0),
    [presets, setPresets] = useState<Preset[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [authorized, setAuthorized] = useState(false);
  useEffect(() => {
    let active = true;
    setError('');
    api<{ user: User }>('/api/auth/me')
      .then(({ user }) => {
        if (!can(user, 'slicer:manage')) throw new Error(i18n.t('Permission denied'));
        if (active) setAuthorized(true);
        return Promise.all([
          api<{ available: boolean; engine?: string; printers: string[] }>('/api/slicer'),
          api<Printer[]>('/api/printers'),
        ]);
      })
      .then(([slicer, list]) => {
        if (!active) return;
        const choices = slicer.available ? list.filter((p) => slicer.printers.includes(p.id)) : [];
        setAvailable(slicer.available);
        setPancake(slicer.engine === 'pancake');
        setPrinters(choices);
        setPrinterId((current) => (choices.some((p) => p.id === current) ? current : choices[0]?.id || ''));
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  useEffect(() => {
    let active = true;
    if (!printerId) {
      setPresets([]);
      return;
    }
    api<Preset[]>(`/api/slicer/imported?printerId=${encodeURIComponent(printerId)}`)
      .then((list) => {
        if (active) setPresets(list);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [printerId, revision]);
  const community = links[printers.find((p) => p.id === printerId)?.type || ''] || [];
  const problem = error && (
    <p className="err" role="alert">
      {error}
    </p>
  );
  if (!authorized) return problem || null;
  if (!printers.length)
    return (
      <Panel>
        <Panel.Title>{i18n.t('Imported slicer profiles')}</Panel.Title>
        <div className="form">
          {problem || (
            <p role="status">
              {available === null
                ? i18n.t('Loading…')
                : available
                  ? i18n.t('None of your printers can slice in the hub yet.')
                  : i18n.t("The slicer service isn't running, so profiles can't be imported right now.")}
            </p>
          )}
          {(problem || available === false) && (
            <div>
              <Button onClick={() => setAttempt((n) => n + 1)}>{i18n.t('Try again')}</Button>
            </div>
          )}
        </div>
      </Panel>
    );
  const remove = async (preset: Preset) => {
    if (
      !(await askConfirm({
        title: i18n.t('Remove {{name}}?', { name: preset.name }),
        message: i18n.t('Files already sliced with it stay as they are.'),
        action: i18n.t('Remove'),
        danger: true,
      }))
    )
      return;
    try {
      await api(`/api/slicer/imported?printerId=${encodeURIComponent(printerId)}`, 'DELETE', {
        kind: preset.kind,
        name: preset.name,
      });
      setError('');
      setRevision((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="page-sections">
      {problem}
      <Panel>
        <Panel.Title>{pancake ? i18n.t('PancakeSlicer presets') : i18n.t('Imported slicer profiles')}</Panel.Title>
        <Panel.Description>
          {pancake ? (
            i18n.t('The Slice dialog offers the presets saved in PancakeSlicer. Files imported here are added there.')
          ) : (
            <>
              {i18n.t(
                'Add print and filament settings other people share, or your own from OrcaSlicer, and pick them in the Slice dialog under'
              )}{' '}
              <strong>{i18n.t('Imported')}</strong>
              {i18n.t(". Each one builds on this printer's stock preset and keeps only what it changes.")}
            </>
          )}
        </Panel.Description>
        <div className="form">
          <Field label={i18n.t('Printer')}>
            <Select
              value={printerId}
              disabled={busy}
              pick={(id) => {
                setPrinterId(id);
                setResult(null);
              }}
              options={printers.map((p) => ({ id: p.id, text: p.name }))}
            />
          </Field>
        </div>
        <form
          className="form"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();

            if (!file || !printerId) return;
            setBusy(true);
            try {
              const send = async (replace: boolean): Promise<ImportResult | null> => {
                const response = await fetch(
                  `/api/slicer/import?printerId=${encodeURIComponent(printerId)}&name=${encodeURIComponent(file.name)}${replace ? '&replace=1' : ''}`,
                  { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file }
                );
                const body = await response.json().catch(() => ({}));
                if (response.status === 401) {
                  location.replace('/login?next=%23profiles');
                  return null;
                }
                if (!response.ok)
                  throw new Error(body.error || i18n.t('Import failed ({{status}})', { status: response.status }));
                return body;
              };
              const body = await send(false);
              if (!body) return;
              const { conflicts = [] } = body;
              if (conflicts.length) {
                const replaced = (await askReplacePresets(conflicts)) ? await send(true) : null;
                if (replaced) body.imported.push(...replaced.imported);
                else
                  body.skipped.push(
                    ...conflicts.map(({ name }) => ({ name, reason: i18n.t('Kept as it is in PancakeSlicer') }))
                  );
              }
              setResult(body);
              setFile(null);
              setRevision((n) => n + 1);
            } catch (e) {
              setResult({ imported: [], skipped: [{ name: file.name, reason: (e as Error).message }] });
            } finally {
              setBusy(false);
            }
          }}
        >
          <FileDrop
            key={revision}
            hint={i18n.t('Preset file')}
            accept=".json,.3mf,.zip,.orca_printer,.orca_filament"
            disabled={busy}
            previewModel={false}
            onChange={setFile}
          />
          <p className="dlg-hint">
            {i18n.t(
              'Import an OrcaSlicer preset, preset bundle, or 3MF project. Printer settings and post-processing scripts are never imported.'
            )}
          </p>
          <div>
            <Button variant="primary" type="submit" disabled={busy || !file}>
              {busy ? i18n.t('Importing…') : i18n.t('Import')}
            </Button>
          </div>
          {result && (
            <div className={`sp-result ${result.imported.length ? 'ok' : 'err'}`} role="status">
              <p>
                {result.imported.length
                  ? i18n.t('Imported {{count}} preset(s).', { count: result.imported.length })
                  : i18n.t('Nothing was imported.')}
              </p>
              <ul>
                {result.imported.map((p, i) => (
                  <li className="ok" key={`i${i}`}>
                    <strong>{p.name}</strong> · {p.kind === 'process' ? i18n.t('Print settings') : i18n.t('Filament')},{' '}
                    {p.changes} {i18n.t('changes from')} {p.base}
                  </li>
                ))}
                {result.skipped.map((p, i) => (
                  <li className="err" key={`s${i}`}>
                    <strong>{p.name}</strong> {i18n.t('· not imported:')} {i18n.t(p.reason)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </form>
      </Panel>
      <Panel>
        <Panel.Title>{i18n.t('Where to find profiles')}</Panel.Title>
        <p className="dlg-hint">
          {i18n.t('Profiles other people share for this printer. Check their settings before importing.')}
        </p>
        <ul className="ps-list sp-links">
          {community.length ? (
            community.map((link) => (
              <li key={link.url}>
                <div className="ps-info">
                  <a href={link.url} target="_blank" rel="noopener noreferrer">
                    {link.title}
                  </a>
                  <span className="ps-where">{link.about}</span>
                </div>
              </li>
            ))
          ) : (
            <li className="ps-empty">{i18n.t('No shared profiles listed for this printer yet.')}</li>
          )}
          <li className="ps-empty">
            {i18n.t(
              'Your own: in OrcaSlicer, File → Export → Export Preset Bundle, or import a .3mf project you printed well.'
            )}
          </li>
        </ul>
      </Panel>
      {(['process', 'filament'] as const).map((kind) => {
        const list = presets.filter((p) => p.kind === kind).sort((a, b) => compareValues(a.name, b.name));
        return (
          <Panel key={kind}>
            <Panel.Title>{kind === 'process' ? i18n.t('Print settings') : i18n.t('Filaments')}</Panel.Title>
            {list.length ? (
              <ul className="ps-list">
                {list.map((p) => (
                  <li key={p.name}>
                    <div className="ps-info">
                      <strong>{p.name}</strong>
                      <span className="ps-where">
                        {[
                          p.inherits && i18n.t('Based on {{name}}', { name: p.inherits }),
                          p.source && i18n.t('from {{name}}', { name: p.source }),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                        {p.at && (
                          <>
                            {' · '}
                            <DateTime value={p.at} />
                          </>
                        )}
                      </span>
                    </div>
                    <RowActions
                      label={i18n.t('More actions for {{name}}', { name: p.name })}
                      more={[
                        {
                          label: i18n.t('Download'),
                          href: `/api/slicer/preset?printerId=${encodeURIComponent(printerId)}&kind=${p.kind}&name=${encodeURIComponent(p.name)}`,
                        },
                        // Those in PancakeSlicer are removed there.
                        ...(pancake ? [] : [{ label: i18n.t('Remove'), danger: true, run: () => void remove(p) }]),
                      ]}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ps-empty">
                {pancake
                  ? i18n.t('None saved in PancakeSlicer yet. The stock presets are always there.')
                  : i18n.t('None imported yet. The stock presets are always there.')}
              </p>
            )}
          </Panel>
        );
      })}
    </div>
  );
}
