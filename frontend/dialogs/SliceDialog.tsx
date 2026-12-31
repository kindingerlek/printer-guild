import i18n from '../i18n';
import { SlidingThumb } from '../components/SlidingThumb';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';
import { mayPrintDirect } from '../permissions';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Checkbox';
import { Field } from '../components/Field';
import { Modal } from '../components/Modal';
import { Select } from '../components/Select';
import { Hint, IconButton } from '../components/Tooltip';
import { Note } from '../printing/Note';
import { noInfo } from '../library/folders';
import { ProjectChoice, choiceOf, firstChoice, settlePlace } from '../library/ProjectChoice';
import { projectNameFor } from '../library/uploads';
import type { LibraryItem } from '../library/types';

type Profiles = {
  processes: string[];
  filaments: string[];
  imported?: string[];
  defaults: { process: string; filament: string; bedType?: string };
  bedTypes?: { label: string; value: string }[];
};
type ProjectColor = { index: number; color: string; type?: string; preset?: string };
type Extra = { id: string; name: string; copies: number };
const MAX_MODELS = 16,
  MAX_OBJECTS = 64;
const clampCopies = (value: unknown) => Math.max(1, Math.min(MAX_OBJECTS, Math.round(Number(value) || 1)));
type Result = LibraryItem & { nozzleTemp?: number };
type Saved = {
  printerId?: string;
  copies?: number;
  infill?: number;
  supports?: string;
  walls?: number;
  brim?: boolean;
  orient?: boolean;
  more?: Record<string, string>;
  byPrinter?: Record<string, { process: string; filament: string; bedType?: string }>;
};
const groups = {
  strength: ['infillPattern', 'topLayers', 'bottomLayers'],
  surface: ['seam', 'ironing', 'fuzzySkin'],
  support: ['supportAngle', 'supportWhere', 'brimWidth', 'skirtLoops'],
};
const labels: Record<string, string> = {
  infillPattern: 'Infill pattern',
  seam: 'Seam',
  ironing: 'Ironing',
  fuzzySkin: 'Fuzzy skin',
  supportWhere: 'Supports start from',
};
const choices: Record<string, [string, string][]> = {
  infillPattern: [
    ['grid', 'Grid'],
    ['gyroid', 'Gyroid'],
    ['cubic', 'Cubic'],
    ['adaptivecubic', 'Adaptive cubic'],
    ['honeycomb', 'Honeycomb'],
    ['triangles', 'Triangles'],
    ['lightning', 'Lightning'],
    ['rectilinear', 'Rectilinear'],
  ],
  seam: [
    ['aligned', 'Aligned'],
    ['nearest', 'Nearest'],
    ['back', 'Back'],
    ['random', 'Random'],
  ],
  ironing: [
    ['no ironing', 'Off'],
    ['topmost', 'Topmost surface'],
    ['top', 'All top surfaces'],
    ['solid', 'All solid layers'],
  ],
  fuzzySkin: [
    ['none', 'Off'],
    ['external', 'Outer walls'],
    ['allwalls', 'All walls'],
  ],
  supportWhere: [
    ['any', 'Anywhere'],
    ['plate', 'Build plate only'],
  ],
};
const numberFields: Record<string, [string, number, number]> = {
  topLayers: ['Top layers', 0, 30],
  bottomLayers: ['Bottom layers', 0, 30],
  supportAngle: ['Support overhangs steeper than (°)', 0, 90],
  brimWidth: ['Brim width (mm)', 1, 30],
  skirtLoops: ['Skirt loops', 0, 10],
};
function savedSettings(): Saved {
  try {
    return JSON.parse(localStorage.getItem('lastSlice') || '{}');
  } catch {
    return {};
  }
}
// Whether an advanced option differs, taking a missing one as "From the preset".
const optionsDiffer = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys({ ...a, ...b }).some((key) => (a[key] || '') !== (b[key] || ''));

export function SliceDialog({
  model,
  preferredPrinter,
  close,
}: {
  model: LibraryItem;
  preferredPrinter?: string;
  close: () => void;
}) {
  const [saved] = useState(savedSettings),
    printers = (window.PrinterDashboard?.list() || []).filter((p) =>
      window.LibraryBridge.snapshot().slicer.printers.includes(p.id)
    );
  const [printerId, setPrinterId] = useState(
      () => printers.find((p) => p.id === (preferredPrinter || saved.printerId))?.id || printers[0]?.id || ''
    ),
    [profiles, setProfiles] = useState<Profiles | null>(null),
    [profileError, setProfileError] = useState(''),
    [process, setProcess] = useState(''),
    [filament, setFilament] = useState(''),
    [bedType, setBedType] = useState('');
  const [project, setProject] = useState<ProjectColor[]>([]),
    [projectLoading, setProjectLoading] = useState(() => /\.3mf$/i.test(model.name)),
    [tab, setTab] = useState<keyof typeof groups | 'basics'>('basics'),
    [more, setMore] = useState<Record<string, string>>(saved.more || {}),
    [copies, setCopies] = useState(saved.copies || 1),
    [extras, setExtras] = useState<Extra[]>([]),
    [infill, setInfill] = useState(saved.infill ?? 15),
    [supports, setSupports] = useState(saved.supports || 'off'),
    [walls, setWalls] = useState(saved.walls || 2),
    [brim, setBrim] = useState(!!saved.brim),
    [orient, setOrient] = useState(!!saved.orient),
    [vase, setVase] = useState(false),
    [busy, setBusy] = useState(false),
    [slicing, setSlicing] = useState(false),
    [error, setError] = useState(''),
    [result, setResult] = useState<Result | null>(null);
  // What the dialog filled in by itself, to tell what the person changed.
  // Someone who can only use the model keeps the result in a project of their own.
  const [library] = useState(() => {
      const { folders, info = noInfo } = window.LibraryBridge.snapshot();
      return { folders, info: { ...info, shared: [] } };
    }),
    apart = !!model.access && !['owner', 'edit'].includes(model.access),
    [place, setPlace] = useState(() => firstChoice(library.info, projectNameFor(model.name)));
  const [filled, setFilled] = useState({
    ...{ printerId, copies, infill, supports, walls, brim, orient, more },
    ...{ process: '', filament: '', bedType: '' },
  });
  const reasonId = useId();
  useEffect(() => {
    if (!printerId) return;
    let active = true;
    setProfiles(null);
    setProcess('');
    setFilament('');
    setFilled((old) => ({ ...old, process: '', filament: '' }));
    setProfileError('');
    api<Profiles>(`/api/slicer/profiles?printerId=${encodeURIComponent(printerId)}`)
      .then((data) => {
        if (!active) return;
        const memory = saved.byPrinter?.[printerId];
        setProfiles(data);
        const chosen = {
          process: memory && data.processes.includes(memory.process) ? memory.process : data.defaults.process,
          filament: memory && data.filaments.includes(memory.filament) ? memory.filament : data.defaults.filament,
          bedType:
            memory?.bedType && data.bedTypes?.some((b) => b.value === memory.bedType)
              ? memory.bedType
              : data.defaults.bedType || data.bedTypes?.[0]?.value || '',
        };
        setProcess(chosen.process);
        setFilament(chosen.filament);
        setBedType(chosen.bedType);
        setFilled((old) => ({ ...old, ...chosen }));
      })
      .catch((err: Error) => {
        if (active) setProfileError(err.message);
      });
    return () => {
      active = false;
    };
  }, [printerId]);
  useEffect(() => {
    if (!/\.3mf$/i.test(model.name)) return;
    let active = true;
    api<ProjectColor[]>(`/api/library/${encodeURIComponent(model.id)}/project`)
      .then((colors) => {
        if (active && colors.length) {
          setProject(colors);
          setCopies(1);
          setFilled((old) => ({ ...old, copies: 1 }));
          setVase(false);
          // Its colors need the plate as it was saved.
          if (colors.length > 1) setExtras([]);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setProjectLoading(false);
      });
    return () => {
      active = false;
    };
  }, [model.id, model.name]);
  const printer = printers.find((p) => p.id === printerId),
    canPrint = !!printer?.online && !!printer.capabilities?.files && ['idle', 'completed'].includes(printer.status);
  // A project on its own prints its plate as saved; a one-color one can share.
  const keepProject = project.length > 1 || (project.length === 1 && !extras.length),
    ownCopies = vase || keepProject ? 1 : clampCopies(copies),
    total = ownCopies + extras.reduce((sum, extra) => sum + clampCopies(extra.copies), 0);
  const addable = (window.LibraryBridge.snapshot().library || [])
    .filter((item) => item.kind === 'model' && item.id !== model.id && !extras.some((extra) => extra.id === item.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const setOption = (key: string, value: string) => setMore((old) => ({ ...old, [key]: value }));
  const changed =
    !result &&
    (printerId !== filled.printerId ||
      process !== filled.process ||
      filament !== filled.filament ||
      bedType !== filled.bedType ||
      copies !== filled.copies ||
      infill !== filled.infill ||
      supports !== filled.supports ||
      walls !== filled.walls ||
      brim !== filled.brim ||
      orient !== filled.orient ||
      vase ||
      extras.length > 0 ||
      optionsDiffer(more, filled.more));
  const profileName = (value: string) => value.replace(/ @.*$/, '');
  // The imported ones first, each kind under its title.
  const profileOptions = (list: string[] = []) => {
    const imported = new Set(profiles?.imported || []),
      mine = list.filter((value) => imported.has(value)),
      stock = list.filter((value) => !imported.has(value)),
      entries = (names: string[], group: string) =>
        names.map((id) => ({ id, text: profileName(id), group: mine.length ? i18n.t(group) : undefined }));
    const own = window.LibraryBridge.snapshot().slicer.engine === 'pancake' ? 'My presets' : 'Imported';
    return [...entries(mine, own), ...entries(stock, 'Stock')];
  };
  const field = (key: string) =>
    choices[key] ? (
      <Field key={key} label={i18n.t(labels[key])}>
        <Select
          value={more[key] || ''}
          disabled={
            (vase && ['ironing', 'supportWhere'].includes(key)) || (key === 'supportWhere' && supports === 'off')
          }
          pick={(value) => setOption(key, value)}
          options={[
            { id: '', text: i18n.t('From the preset') },
            ...choices[key].map(([id, label]) => ({ id, text: i18n.t(label) })),
          ]}
        />
      </Field>
    ) : (
      <Field key={key} label={i18n.t(numberFields[key][0])}>
        <input
          type="number"
          min={numberFields[key][1]}
          max={numberFields[key][2]}
          placeholder={i18n.t('Preset')}
          disabled={
            (vase && ['topLayers', 'supportAngle'].includes(key)) ||
            (key === 'supportAngle' && supports === 'off') ||
            (key === 'brimWidth' && !brim)
          }
          value={more[key] || ''}
          onChange={(event) => setOption(key, event.target.value)}
        />
      </Field>
    );
  // Closed while slicing, the outcome is told in a message instead.
  const left = useRef(false);
  const toast = (message: string, bad = false) =>
    window.dispatchEvent(new CustomEvent('hub:toast', { detail: { message, bad } }));
  const slice = async () => {
    if (!process || !filament || !printerId) return;
    const body = {
      printerId,
      process,
      filament,
      bedType: bedType || undefined,
      copies: ownCopies,
      ...(extras.length ? { extras: extras.map((e) => ({ id: e.id, copies: clampCopies(e.copies) })) } : {}),
      orient,
      options: {
        infill: Number(infill),
        supports,
        brim,
        walls: Number(walls) || 2,
        infillPattern: more.infillPattern || '',
        topLayers: more.topLayers || '',
        bottomLayers: more.bottomLayers || '',
        seam: more.seam || '',
        ironing: more.ironing || '',
        fuzzySkin: more.fuzzySkin || '',
        supportAngle: more.supportAngle || '',
        ...(more.supportWhere ? { supportBuildPlateOnly: more.supportWhere === 'plate' } : {}),
        brimWidth: more.brimWidth || '',
        skirtLoops: more.skirtLoops || '',
        vase,
      },
    };
    const memory = {
      printerId,
      copies: Number(copies) || 1,
      infill,
      supports,
      brim,
      walls,
      orient,
      more,
      byPrinter: { ...saved.byPrinter, [printerId]: { process, filament, bedType } },
    };
    try {
      localStorage.setItem('lastSlice', JSON.stringify(memory));
    } catch {
      /* storage unavailable */
    }
    setBusy(true);
    setSlicing(true);
    setError('');
    setTab('basics');
    try {
      const folder = apart ? (await settlePlace(place)).folder : undefined;
      // Made once, also if slicing fails and is tried again.
      if (folder) setPlace(choiceOf(folder));
      const sliced = await api<Result>(`/api/library/${encodeURIComponent(model.id)}/slice`, 'POST', {
        ...body,
        ...(folder ? { folder } : {}),
      });
      if (left.current) toast(`${i18n.t('Slicing finished')}: ${sliced.name}`);
      setResult(sliced);
    } catch (err) {
      if (left.current) toast(`${i18n.t('Slicing failed')}: ${model.name}. ${(err as Error).message}`, true);
      setError((err as Error).message);
    } finally {
      setSlicing(false);
      setBusy(false);
    }
  };
  // Why it can't be sliced yet.
  const reason = !printerId
    ? i18n.t('No printer is set up for slicing.')
    : profileError
      ? i18n.t('The slicing profiles could not be loaded.')
      : projectLoading
        ? i18n.t('Reading the project…')
        : !profiles
          ? i18n.t('Loading the slicing profiles…')
          : !process
            ? i18n.t('Choose a quality.')
            : !filament
              ? i18n.t('Choose a filament.')
              : total > MAX_OBJECTS
                ? i18n.t('At most 64 objects fit on one plate.')
                : apart && (!place.at || (place.at === '//new' && !place.name.trim()))
                  ? i18n.t('Choose a project for the sliced file.')
                  : null;
  return (
    <Modal
      size="medium"
      title={`${i18n.t('Slice')} ${model.name}`}
      onClose={close}
      dirty={changed}
      busy={busy}
      className="slice-dialog"
    >
      <Modal.Body className="form">
        {!result && (
          <>
            <div className="seg seg-full" role="tablist" aria-label={i18n.t('Slice settings')}>
              <SlidingThumb />
              {(['basics', 'strength', 'surface', 'support'] as const).map((name) => (
                <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)}>
                  {i18n.t(name[0].toUpperCase() + name.slice(1))}{' '}
                  {name !== 'basics' && (
                    <span className="count">
                      {groups[name].filter((key) => more[key]).length + (name === 'surface' && vase ? 1 : 0) || ''}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div className="sd-panel" hidden={tab !== 'basics'}>
              {apart && (
                <ProjectChoice
                  info={library.info}
                  folders={
                    place.at && !place.at.startsWith('//')
                      ? [...new Set([...library.folders, place.at])]
                      : library.folders
                  }
                  value={place}
                  change={setPlace}
                />
              )}
              <div className="form-row">
                <Field label={i18n.t('Printer')}>
                  <Select
                    value={printerId}
                    pick={setPrinterId}
                    options={printers.map((p) => ({ id: p.id, text: p.name }))}
                  />
                </Field>
                <Field label={i18n.t('Quality')} error={profileError}>
                  <Select
                    value={process}
                    pick={setProcess}
                    disabled={!profiles}
                    placeholder={profileName(process) || (profiles || profileError ? undefined : i18n.t('Loading…'))}
                    options={profileOptions(profiles?.processes)}
                  />
                </Field>
              </div>
              <div className="form-row">
                {!keepProject && (
                  <Field label={i18n.t('Filament')}>
                    <Select
                      value={filament}
                      pick={setFilament}
                      disabled={!profiles}
                      placeholder={profileName(filament) || (profiles || profileError ? undefined : i18n.t('Loading…'))}
                      options={profileOptions(profiles?.filaments)}
                    />
                  </Field>
                )}
                <Field label={i18n.t('Build plate')}>
                  <Select
                    value={bedType}
                    pick={setBedType}
                    disabled={!profiles?.bedTypes?.length}
                    placeholder={bedType || i18n.t('From the preset')}
                    options={(profiles?.bedTypes || []).map((bed) => ({ id: bed.value, text: bed.label }))}
                  />
                </Field>
              </div>
              {keepProject && (
                <div className="sd-project">
                  <h4>{i18n.t('Colors from this project')}</h4>
                  <div className="sd-project-colors">
                    {project.map((color) => (
                      <Hint key={color.index} className="sd-color" text={color.preset || ''}>
                        <span className="swatch" style={{ background: color.color }} />
                        {color.index + 1} · {color.type || i18n.t('Filament')}
                      </Hint>
                    ))}
                  </div>
                  <p className="dlg-hint">
                    {i18n.t(
                      "The file's colors and part assignments are kept. You'll match them to your slots when you print."
                    )}
                  </p>
                </div>
              )}
              <div className="form-row">
                <Field label={i18n.t('Copies on the plate')}>
                  <input
                    type="number"
                    min="1"
                    max="64"
                    value={keepProject ? 1 : copies}
                    disabled={vase || keepProject}
                    onChange={(event) => setCopies(Number(event.target.value))}
                  />
                </Field>
                <Field label={`${i18n.t('Infill')} ${infill}%`}>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={infill}
                    disabled={vase}
                    onChange={(event) => setInfill(Number(event.target.value))}
                  />
                </Field>
              </div>
              {project.length < 2 && !vase && (
                <div className="sd-plate">
                  <h4>{i18n.t('Also on this plate')}</h4>
                  {!!extras.length && (
                    <ul className="sd-plate-list">
                      {extras.map((extra) => (
                        <li key={extra.id} className="sd-plate-row">
                          <Hint className="sd-plate-name" text={extra.name} whenCut>
                            <span>{extra.name}</span>
                          </Hint>
                          <input
                            type="number"
                            min="1"
                            max={MAX_OBJECTS}
                            value={extra.copies || ''}
                            aria-label={i18n.t('Copies of {{name}}', { name: extra.name })}
                            onChange={(event) => {
                              const value = Number(event.target.value);
                              setExtras((old) => old.map((e) => (e.id === extra.id ? { ...e, copies: value } : e)));
                            }}
                          />
                          <IconButton
                            label={i18n.t('Remove {{name}} from the plate', { name: extra.name })}
                            hint={i18n.t('Remove from the plate')}
                            onClick={() => setExtras((old) => old.filter((e) => e.id !== extra.id))}
                          >
                            <path d="M6 6l12 12M18 6 6 18" />
                          </IconButton>
                        </li>
                      ))}
                    </ul>
                  )}
                  <Select
                    label={i18n.t('Add another model to the plate')}
                    value=""
                    disabled={projectLoading || !addable.length || extras.length >= MAX_MODELS - 1}
                    pick={(id) => {
                      const item = addable.find((entry) => entry.id === id);
                      if (item) setExtras((old) => [...old, { id: item.id, name: item.name, copies: 1 }]);
                    }}
                    placeholder={
                      addable.length ? i18n.t('Choose from the library…') : i18n.t('No other models in the library')
                    }
                    options={addable.map((item) => ({
                      id: item.id,
                      text: item.name,
                      detail: (item.access && item.access !== 'owner' && item.ownerName) || undefined,
                    }))}
                  />
                  {!!extras.length && (
                    <p className={`dlg-hint sd-plate-total${total > MAX_OBJECTS ? ' err' : ''}`} role="status">
                      {total > MAX_OBJECTS
                        ? i18n.t('At most 64 objects fit on one plate.')
                        : i18n.t("{{models}} models, {{total}} objects in all. They're arranged automatically.", {
                            models: extras.length + 1,
                            total,
                          })}
                    </p>
                  )}
                </div>
              )}
              <div className="form-row">
                <Field label={i18n.t('Supports')}>
                  <Select
                    value={supports}
                    disabled={vase}
                    pick={setSupports}
                    options={[
                      { id: 'off', text: i18n.t('Off') },
                      { id: 'normal', text: i18n.t('Normal (auto)') },
                      { id: 'tree', text: i18n.t('Tree (auto)') },
                    ]}
                  />
                </Field>
                <Field label={i18n.t('Walls')}>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={walls}
                    disabled={vase}
                    onChange={(event) => setWalls(Number(event.target.value))}
                  />
                </Field>
              </div>
              <Checkbox label={i18n.t('Brim')} checked={brim} onChange={(event) => setBrim(event.target.checked)} />
              <Checkbox
                label={i18n.t('Auto-orient the model')}
                checked={orient}
                onChange={(event) => setOrient(event.target.checked)}
              />
              {vase && (
                <p className="dlg-hint">
                  {i18n.t("Vase mode is on, so copies, infill, walls and supports don't apply.")}
                </p>
              )}
            </div>
            {(['strength', 'surface', 'support'] as const).map((name) => (
              <div key={name} className="sd-panel" hidden={tab !== name}>
                <p className="dlg-hint">{i18n.t('Blank or “From the preset” uses the quality preset.')}</p>
                {groups[name].map(field)}
                {name === 'surface' && (
                  <>
                    <Checkbox
                      label={i18n.t('Vase mode: one continuous spiral wall, open top')}
                      checked={vase}
                      disabled={!!extras.length}
                      onChange={(event) => setVase(event.target.checked)}
                    />
                    <p className="dlg-hint">
                      {extras.length
                        ? i18n.t('Vase mode prints one model at a time. Slice the other models separately.')
                        : i18n.t("Vase mode needs one solid part and one copy. It's off again next time.")}
                    </p>
                  </>
                )}
              </div>
            ))}
          </>
        )}
        {error && (
          <Note key={error} tone="danger" reveal>
            {error}
          </Note>
        )}
        {result && (
          <div className="sd-result">
            <Badge tone="ok">{i18n.t('Sliced')}</Badge>
            <span>
              {[
                result.estimate,
                result.grams && `${Math.round(result.grams)} g`,
                i18n.t(result.plate ? '{{count}} objects' : '{{count}} copies', { count: result.copies || 1 }),
                result.colors &&
                  result.colors.length > 1 &&
                  i18n.t('{{count}} colors', { count: result.colors.length }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <span className="lib-sub">
              {[
                result.bedTemp != null && i18n.t('Bed {{temp}}°C', { temp: result.bedTemp }),
                result.nozzleTemp && i18n.t('nozzle {{temp}}°C', { temp: result.nozzleTemp }),
                result.bedType,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <span className="lib-sub">{result.name}</span>
            {result.bedTemp != null && result.bedTemp < 45 && (
              <Note tone="warn">
                {i18n.t('Heads up: the bed only heats to')} {result.bedTemp}
                {i18n.t('°C on this plate setting.')}
              </Note>
            )}
          </div>
        )}
        {(!result || mayPrintDirect()) && (
          <Modal.Actions>
            {(busy || (result ? !canPrint : reason)) && (
              <p id={reasonId} className="dlg-reason" role="status">
                {slicing
                  ? `${i18n.t('Slicing for')} ${printer?.name}${i18n.t('. Large models can take a few minutes.')}`
                  : busy
                    ? i18n.t('Sending…')
                    : result
                      ? i18n.t('{{name}} can’t take a print now. The sliced file is in the library.', {
                          name: printer?.name,
                        })
                      : reason}
              </p>
            )}
            {!result && (Object.values(more).some(Boolean) || vase) && (
              <Button
                variant="ghost"
                className="grow-left"
                disabled={busy}
                onClick={() => {
                  setMore({});
                  setVase(false);
                }}
              >
                {i18n.t('Reset to preset')}
              </Button>
            )}
            {slicing ? (
              <Button
                variant="ghost"
                onClick={() => {
                  left.current = true;
                  close();
                }}
              >
                {i18n.t('Continue in the background')}
              </Button>
            ) : (
              <Modal.Cancel>{result ? i18n.t('Done') : i18n.t('Cancel')}</Modal.Cancel>
            )}
            {result ? (
              <Button
                variant="primary"
                disabled={!canPrint || busy}
                aria-describedby={reasonId}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const { content } = await api<{ content?: string }>(
                      `/api/library/${encodeURIComponent(result.id)}/send`,
                      'POST',
                      { printerId }
                    );
                    close();
                    setTimeout(
                      () => window.PrinterFilesBridge.openPrint(printerId, result.name, { id: result.id, content }),
                      0
                    );
                  } catch (err) {
                    setError((err as Error).message);
                    setBusy(false);
                  }
                }}
              >
                {i18n.t('Send & print…')}
              </Button>
            ) : (
              <Button
                variant="primary"
                disabled={busy || !!reason}
                aria-describedby={reasonId}
                onClick={() => void slice()}
              >
                {i18n.t('Slice')}
              </Button>
            )}
          </Modal.Actions>
        )}
      </Modal.Body>
    </Modal>
  );
}
export function SliceDialogHost() {
  const [request, setRequest] = useState<{ model: LibraryItem; preferredPrinter?: string } | null>(null);
  useEffect(() => {
    const open = (event: Event) =>
      setRequest((event as CustomEvent<{ model: LibraryItem; preferredPrinter?: string }>).detail);
    window.addEventListener('hub:slice', open);
    return () => window.removeEventListener('hub:slice', open);
  }, []);
  return (
    request && (
      <SliceDialog model={request.model} preferredPrinter={request.preferredPrinter} close={() => setRequest(null)} />
    )
  );
}
