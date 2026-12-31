import i18n from '../i18n';
import { formatNumber } from '../number';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { may } from '../permissions';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Checkbox';
import { Modal } from '../components/Modal';
import { PrintFacts, shortTime } from '../components/PrintFacts';
import { Select } from '../components/Select';
import { SpoolSelect } from '../components/SpoolSelect';
import { Wizard, type Stage } from '../components/Wizard';
import { SlotCard } from '../control/FilamentPanel';
import type { ControlPrinter, Spool } from '../control/types';
import { Note } from './Note';
import { UnconfirmedStart } from './UnconfirmedStart';

interface Color {
  index: number;
  color: number[] | null;
  material: string;
  grams?: number;
  slot: number | null;
}
interface Slot {
  index: number;
  color: number[] | null;
  roll?: {
    id: string;
    material?: string | null;
    color?: number[] | null;
    brand?: string | null;
    spoolmanId?: number;
    spoolmanMissing?: boolean;
    spoolmanArchived?: boolean;
    usable?: boolean; // false: private, and not of who prints or asked for it
    remainingGrams: number | null;
    spoolmanUpdatedAt?: number;
  } | null;
  type: string;
  ready: boolean;
}
interface CatalogRoll {
  id: number;
  remaining_weight: number | null;
  initial_weight?: number | null;
  filament?: {
    name?: string | null;
    material?: string | null;
    color_hex?: string | null;
    vendor?: { name?: string } | null;
  } | null;
}
interface Options {
  colors: Color[];
  slots: Slot[];
  options: { key: string; label: string; default: boolean }[];
  reported?: boolean; // false: the printer didn't answer, so the slots are the last known ones
  single?: boolean; // one extruder, without slots
  unknownPrinter?: boolean;
  test?: boolean; // the file is marked as a test
  finished?: boolean; // its last print may still be on the bed
  print?: { estimate: string | null; grams: number | null; material: string | null; thumb: string | null } | null;
  content?: string | null; // which of the library's files is on the printer, if known
}
export interface PrintTarget {
  printerId: string;
  printerName: string;
  file: string;
  libraryItem: { id: string; name: string } | null;
  content?: string; // of the file just sent
  // Starting a request from the queue: its approved file goes to the printer first.
  queued?: { id: string; version: number; title: string };
}
const rgb = (color?: number[] | null) => (color ? `rgb(${color.slice(0, 3).join(',')})` : 'transparent');

const family = (value?: string | null) =>
  (value || '')
    .trim()
    .toUpperCase()
    .match(/^(PLA|PETG|ABS|ASA|TPU|TPE|PVA|HIPS|NYLON|PA|PC|PCTG|PP)(?=$|[\s+_-])/)?.[1] || null;
const validSlot = (color: Color, slot?: Slot) => {
  const expected = family(color.material);
  const physical = family(slot?.type);
  return (
    !!expected &&
    !!slot?.ready &&
    !!slot.roll &&
    slot.roll.usable !== false &&
    !slot.roll.spoolmanMissing &&
    !slot.roll.spoolmanArchived &&
    family(slot.roll.material) === expected &&
    (!physical || physical === expected)
  );
};

export function shortageDetails(options: Options, mapping: Record<number, string>) {
  const groups = new Map<
    number,
    { slot: number; rollId: string; requiredGrams: number; remainingGrams: number | null }
  >();
  for (const color of options.colors) {
    const slot = options.slots.find((entry) => String(entry.index) === mapping[color.index]);
    if (!slot?.roll) continue;
    const group = groups.get(slot.index) || {
      slot: slot.index,
      rollId: slot.roll.id,
      requiredGrams: 0,
      remainingGrams: slot.roll.remainingGrams,
    };
    if (Number.isFinite(color.grams) && (color.grams || 0) > 0) group.requiredGrams += color.grams!;
    groups.set(slot.index, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, requiredGrams: Math.round(group.requiredGrams * 1e6) / 1e6 }))
    .filter(
      (group) =>
        typeof group.remainingGrams === 'number' &&
        Number.isFinite(group.remainingGrams) &&
        group.remainingGrams >= 0 &&
        group.requiredGrams > group.remainingGrams + 1e-9
    );
}

const distance = (a?: number[] | null, b?: number[] | null) =>
  a && b ? Math.sqrt(a.reduce((sum, value, i) => sum + (value - (b[i] ?? 0)) ** 2, 0)) : null;
const FOLLOW_MS = 5000; // how often an open dialog reads the slots again
const FAR = 120; // two colors nobody would take for the same

// A slot for each color: the printer's own suggestion if it works, or else the
// closest color among the slots with the right material.
export function suggestMapping({ colors, slots }: Pick<Options, 'colors' | 'slots'>): Record<number, string> {
  return Object.fromEntries(
    colors.map((color) => {
      const own = slots.find((slot) => slot.index === color.slot);
      const near = (slot: Slot) => distance(color.color, slot.roll?.color || slot.color) ?? Infinity;
      const best = validSlot(color, own)
        ? own
        : slots.filter((slot) => validSlot(color, slot)).sort((a, b) => near(a) - near(b))[0];
      return [color.index, best ? String(best.index) : color.slot == null ? '' : String(color.slot)];
    })
  );
}

// How the saved roll of a slot disagrees with what the printer reports there now.
// A different material means it was swapped; a different color only may.
export function slotDisagrees(slot: Slot): 'material' | 'color' | null {
  if (!slot.roll || !slot.ready) return null;
  const reported = family(slot.type),
    saved = family(slot.roll.material);
  if (reported && saved && reported !== saved) return 'material';
  return (distance(slot.color, slot.roll.color) ?? 0) > FAR ? 'color' : null;
}

// Why a print can't start yet, in the order a person would fix it.
export function startBlock({
  options,
  mapping,
  failed = false,
  unconfirmed = false,
  bedClear = true,
}: {
  options: Options | null;
  mapping: Record<number, string>;
  failed?: boolean;
  unconfirmed?: boolean;
  bedClear?: boolean; // only asked about after a finished print
}): string | null {
  if (unconfirmed) return i18n.t('First answer whether the last start worked.');
  if (!options) return failed ? i18n.t('The print options could not be loaded.') : null; // the dialog says it is loading
  if (!options.colors.length) return i18n.t('Cannot determine the model filament and colors');
  const slotOf = (color: Color) => options.slots.find((slot) => String(slot.index) === mapping[color.index]);
  if (options.colors.some((color) => !slotOf(color))) return i18n.t('Pick a slot for every color.');
  const wrong = options.colors.find((color) => !validSlot(color, slotOf(color)));
  if (wrong && slotOf(wrong)?.roll?.usable === false)
    return i18n.t('The spool in slot {{number}} is private. Pick another slot or change the roll.', {
      number: slotOf(wrong)!.index + 1,
    });
  if (wrong) return i18n.t('Fix the slot of color {{number}} first.', { number: wrong.index + 1 });
  const loaded = options.slots.flatMap((slot) => (slot.roll?.spoolmanId ? [slot.roll.spoolmanId] : []));
  if (new Set(loaded).size !== loaded.length) return i18n.t('A roll cannot be assigned to more than one slot');
  const used = new Set(options.colors.map((color) => mapping[color.index]));
  if (used.size === 1 && shortageDetails(options, mapping).length)
    return i18n.t('The chosen roll does not have enough filament.');
  if (options.finished && !bedClear) return i18n.t('Confirm that the bed is clear.');
  return null;
}

export function SlotRow({
  color,
  slots,
  selected,
  change,
}: {
  color: Color;
  slots: Slot[];
  selected: string;
  change: (value: string) => void;
}) {
  const slot = slots.find((item) => String(item.index) === selected);
  const slotColor = slot?.roll?.color || slot?.color;
  const far = (distance(color.color, slotColor) ?? 0) > FAR;
  const expected = family(color.material);
  const rollMaterial = family(slot?.roll?.material);
  const printerMaterial = family(slot?.type);
  // These keep the print from starting. A different color only asks for attention.
  const problems = [
    !expected && i18n.t('The material required by the file is not recognized. Check the sliced file.'),
    slot &&
      !slot.ready &&
      i18n.t('The printer reports that this slot is empty. Load filament into it or choose another slot.'),
    slot && !slot.roll && i18n.t('No roll is registered for this slot. Choose one in the first step.'),
    (slot?.roll?.spoolmanMissing || slot?.roll?.spoolmanArchived) &&
      i18n.t('The selected Spoolman roll is no longer available. Choose another roll.'),
    slot?.roll &&
      !rollMaterial &&
      i18n.t('The registered roll material is missing or not recognized. Check its registration.'),
    slot?.roll &&
      rollMaterial &&
      expected &&
      rollMaterial !== expected &&
      i18n.t('The registered roll is {{actual}}, but the file requires {{expected}}.', {
        actual: slot.roll.material,
        expected: color.material,
      }),
    slot?.ready &&
      printerMaterial &&
      expected &&
      printerMaterial !== expected &&
      i18n.t('The printer reports {{actual}} in this slot, but the file requires {{expected}}.', {
        actual: slot.type,
        expected: color.material,
      }),
  ].filter(Boolean);
  return (
    <>
      <div className="map-row">
        <span className="swatch" style={{ background: rgb(color.color) }} />
        <span className="map-label">
          {i18n.t('Color')} {color.index + 1} · {color.material}
          {color.grams ? ` · ${formatNumber(color.grams, 1)} g` : ''}
        </span>
        <span className="map-arrow">→</span>
        <Select
          label={i18n.t('Slot for color {{number}}', { number: color.index + 1 })}
          invalid={!!slot && problems.length > 0}
          placeholder={i18n.t('Pick a slot')}
          value={selected}
          pick={change}
          options={slots.map((item) => ({
            id: String(item.index),
            text: `${i18n.t('Slot')} ${item.index + 1} · ${item.roll?.material || item.type || i18n.t('Unknown')}${
              item.roll ? '' : ` · ${i18n.t('Roll not set')}`
            }${item.ready ? '' : i18n.t(' (not loaded)')}`,
            icon: <span className="swatch slot-swatch" style={{ background: rgb(item.roll?.color || item.color) }} />,
            trailing: item.roll?.remainingGrams != null && `${formatNumber(item.roll.remainingGrams)} g`,
          }))}
        />
      </div>
      {problems.length > 0 && (
        <Note tone="danger" role="status">
          {problems.map((problem, index) => (
            <p key={index}>{problem}</p>
          ))}
        </Note>
      )}
      {slot?.ready && slot.roll && far && (
        <Note tone="warn">{i18n.t('The roll color looks different from the model color. Check your selection.')}</Note>
      )}
    </>
  );
}

const hex = (color?: number[] | null) =>
  color ? `#${color.map((v) => v.toString(16).padStart(2, '0')).join('')}` : null;
const fromHex = (color?: string | null) =>
  /^#?[0-9a-f]{6}/i.test(color || '')
    ? [0, 2, 4].map((i) => parseInt(color!.replace('#', '').slice(i, i + 2), 16))
    : undefined;

// A spool from the catalog as it would look in a slot, before it's saved there.
const inSlot = (item: CatalogRoll, printerId: string, slot: number): Spool => ({
  id: '',
  printerId,
  slot,
  spoolmanId: item.id,
  material: item.filament?.material || item.filament?.name || undefined,
  brand: item.filament?.vendor?.name,
  color: fromHex(item.filament?.color_hex),
  remainingGrams: item.remaining_weight,
  capacityGrams: item.initial_weight ?? null,
  percent:
    item.initial_weight && item.remaining_weight != null
      ? Math.round((100 * item.remaining_weight) / item.initial_weight)
      : null,
  spoolmanUpdatedAt: Date.now(),
  usedGrams: 0,
  liveGrams: 0,
  baseAt: 0,
});

function LoadedSlot({
  slot,
  options,
  request,
  catalog,
  choice,
  choose,
  disabled,
}: {
  slot: Slot;
  options: Options;
  request: PrintTarget;
  catalog: CatalogRoll[] | null; // null: no Spoolman, so rolls are registered one by one
  choice?: number;
  choose: (spool?: number) => void;
  disabled: boolean;
}) {
  const problem = choice == null ? slotDisagrees(slot) : null;
  const saved = slot.roll;
  const picked = catalog?.find((item) => item.id === choice);
  // The printer is right about the material, so a saved roll of another one isn't there anymore.
  const shown = picked
    ? inSlot(picked, request.printerId, slot.index)
    : saved && problem !== 'material'
      ? (saved as unknown as Spool)
      : undefined;
  const cardSlot = { ...slot, single: options.single };
  return (
    <SlotCard
      slot={cardSlot}
      roll={shown}
      name={options.single ? undefined : i18n.t('Slot {{number}}', { number: slot.index + 1 })}
    >
      {slot.ready && may('spools:manage') && (
        <div className="spool-actions">
          {catalog ? (
            <SpoolSelect
              label={i18n.t('Roll for slot {{number}}', { number: slot.index + 1 })}
              value={choice != null ? String(choice) : shown ? 'current' : ''}
              disabled={disabled}
              change={(value) => choose(value === 'current' || !value ? undefined : Number(value))}
              options={[
                ...(shown || picked ? [] : [{ value: '', name: i18n.t('Choose a roll') }]),
                ...(saved && problem !== 'material'
                  ? [
                      {
                        value: 'current',
                        name: saved.material || i18n.t('Unknown'),
                        detail: [
                          saved.spoolmanId ? `#${saved.spoolmanId}` : i18n.t('Local'),
                          saved.brand,
                          i18n.t('Current'),
                        ]
                          .filter(Boolean)
                          .join(' · '),
                        color: hex(saved.color),
                        remaining: saved.remainingGrams,
                      },
                    ]
                  : []),
                ...catalog
                  .filter((item) => item.id !== saved?.spoolmanId)
                  .map((item) => ({
                    value: String(item.id),
                    name: item.filament?.name || item.filament?.material || i18n.t('Filament'),
                    detail: [`#${item.id}`, item.filament?.vendor?.name, item.filament?.material]
                      .filter(Boolean)
                      .join(' · '),
                    color: item.filament?.color_hex,
                    remaining: item.remaining_weight,
                  })),
              ]}
            />
          ) : (
            window.ControlBridge && (
              <Button
                size="small"
                disabled={disabled}
                onClick={() =>
                  window.ControlBridge.openRoll(
                    'new',
                    { id: request.printerId, name: request.printerName } as ControlPrinter,
                    { ...cardSlot, color: slot.color || undefined },
                    (saved || undefined) as unknown as Spool | undefined
                  )
                }
              >
                {i18n.t('New roll')}
              </Button>
            )
          )}
        </div>
      )}
      {problem && (
        <p className="print-slot-note" role="status">
          {problem === 'material'
            ? i18n.t(
                'The printer reports {{reported}} here, but the saved roll was {{saved}}. Choose the one loaded now.',
                {
                  reported: slot.type,
                  saved: saved!.material,
                }
              )
            : i18n.t('The printer reports another color here. Check that this is still the roll loaded.')}
          {problem === 'color' && <span className="swatch" style={{ background: rgb(slot.color) }} />}
        </p>
      )}
    </SlotCard>
  );
}

function Review({
  request,
  fileName,
  options,
  mapping,
}: {
  request: PrintTarget;
  fileName: string;
  options: Options;
  mapping: Record<number, string>;
}) {
  const { print } = options;
  const [noPicture, setNoPicture] = useState(false);
  const thumb = request.queued
    ? `/api/print-requests/${encodeURIComponent(request.queued.id)}/thumbnail?version=${request.queued.version}`
    : print?.thumb;
  const total = options.colors.reduce((sum, color) => sum + (color.grams || 0), 0) || print?.grams;
  const materials = [...new Set(options.colors.map((color) => color.material).filter(Boolean))].join(', ');
  const needed = new Map<string, number>();
  for (const color of options.colors)
    needed.set(mapping[color.index], (needed.get(mapping[color.index]) || 0) + (color.grams || 0));
  return (
    <>
      <div className="print-review">
        {thumb && !noPicture && <img src={thumb} alt="" onError={() => setNoPicture(true)} />}
        <div className="print-review-text">
          <strong>{request.queued?.title || fileName}</strong>
          {request.queued && <span className="dlg-hint">{fileName}</span>}
          <PrintFacts
            facts={[
              { label: 'Estimated time', value: shortTime(print?.estimate) },
              { label: 'Total filament', value: total ? `${formatNumber(total, 1)} g` : null },
              { label: 'Material', value: materials },
            ].filter((fact) => fact.value)}
          />
        </div>
      </div>
      <ul className="print-review-rolls" aria-label={i18n.t('Filament')}>
        {options.colors.map((color) => {
          const slot = options.slots.find((entry) => String(entry.index) === mapping[color.index]);
          const left =
            slot?.roll?.remainingGrams != null && color.grams
              ? slot.roll.remainingGrams - needed.get(mapping[color.index])!
              : null;
          return (
            <li key={color.index}>
              <span className="swatch" style={{ background: rgb(color.color) }} />
              <span className="map-arrow">→</span>
              <span className="swatch" style={{ background: rgb(slot?.roll?.color || slot?.color) }} />
              <span className="print-review-roll">
                <strong>
                  {options.single ? '' : `${i18n.t('Slot {{number}}', { number: (slot?.index ?? 0) + 1 })} · `}
                  {slot?.roll?.material || i18n.t('Roll not set')}
                </strong>
                <small>
                  {[
                    slot?.roll?.brand,
                    slot?.roll?.spoolmanId && `Spoolman #${slot.roll.spoolmanId}`,
                    left != null &&
                      left >= 0 &&
                      i18n.t('{{grams}} g left after printing', { grams: formatNumber(left) }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              {!!color.grams && <strong>{formatNumber(color.grams, 1)} g</strong>}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Dialog({ request, close }: { request: PrintTarget; close: () => void }) {
  const [options, setOptions] = useState<Options | null>(null),
    [mapping, setMapping] = useState<Record<number, string>>({}),
    [checks, setChecks] = useState<Record<string, boolean>>({}),
    [choices, setChoices] = useState<Record<number, number>>({}), // slot -> spool picked for it
    [bedClear, setBedClear] = useState(false);
  const [error, setError] = useState(''),
    [startFailed, setStartFailed] = useState(false),
    [busy, setBusy] = useState(false);
  const [catalog, setCatalog] = useState<CatalogRoll[] | null>(null),
    [catalogError, setCatalogError] = useState('');
  // Whether it's a test, once someone says so; until then, as the file.
  const [test, setTest] = useState<boolean | null>(null);
  const [fileName, setFileName] = useState(request.file);
  const [unconfirmed, setUnconfirmed] = useState(false),
    [attempts, setAttempts] = useState(0);
  const latest = useRef<Options | null>(null); // for what arrives between renders
  const fileSent = useRef(false),
    saving = useRef(false),
    reads = useRef(0);
  const manages = may('spools:manage');
  const base = `/api/printers/${encodeURIComponent(request.printerId)}`;

  // Reads the slots and the file from the printer. What was picked is kept.
  const read = async (name = fileName) => {
    const turn = ++reads.current,
      { queued } = request;
    try {
      if (queued && !fileSent.current) {
        await api(`${base}/request-file`, 'POST', { id: queued.id, version: queued.version });
        fileSent.current = true;
      }
      const value = await api<Options>(
        `${base}/print-options?${
          queued
            ? `request=${encodeURIComponent(queued.id)}&version=${queued.version}`
            : `file=${encodeURIComponent(name)}`
        }`
      );
      if (turn !== reads.current) return;
      if (request.content && value.content !== undefined && value.content !== request.content)
        throw new Error(
          i18n.t('Another file with this name was sent to the printer. Send yours again before printing.')
        );
      if (!latest.current) setChecks(Object.fromEntries(value.options.map((option) => [option.key, !!option.default])));
      latest.current = value;
      setOptions(value);
      setMapping(suggestMapping(value));
      setError('');
    } catch (e) {
      if (turn === reads.current) setError((e as Error).message);
    }
  };
  // Reads again without anyone asking. What was chosen stays, and a failure
  // changes nothing: starting checks everything with the printer anyway.
  const follow = async () => {
    const before = latest.current,
      { queued } = request;
    if (!before || busy || saving.current || document.hidden) return;
    const turn = reads.current;
    const value = await api<Options>(
      `${base}/print-options?${
        queued
          ? `request=${encodeURIComponent(queued.id)}&version=${queued.version}`
          : `file=${encodeURIComponent(fileName)}`
      }`
    ).catch(() => null);
    const known = latest.current;
    if (!value || !known || turn !== reads.current || saving.current) return;
    if (value.reported === false && known.reported !== false) return; // older than what is shown
    if (request.content && value.content !== undefined && value.content !== request.content)
      return setError(i18n.t('Another file with this name was sent to the printer. Send yours again before printing.'));
    const now = shown.current.mapping,
      suggested = suggestMapping(known);
    const own = known.colors.some((color) => now[color.index] !== suggested[color.index]);
    const next = own ? now : suggestMapping(value);
    const used = (from: Options, map: Record<number, string>) =>
      JSON.stringify(
        from.colors.map((color) => {
          const slot = from.slots.find((entry) => String(entry.index) === map[color.index]);
          return [slot?.index, slot?.ready, slot?.type, slot?.color, slot?.roll?.id];
        })
      );
    latest.current = value;
    setOptions(value);
    if (!value.finished) setBedClear(false); // it was about that print
    setMapping(next);
    // An empty slot has no roll to choose.
    setChoices((picked) =>
      Object.fromEntries(
        Object.entries(picked).filter(([index]) => value.slots.find((slot) => slot.index === Number(index))?.ready)
      )
    );
    if (shown.current.step > 0 && used(known, now) !== used(value, next))
      setError(i18n.t('What is loaded in the printer changed. Check the colors again.'));
  };
  const shown = useRef({ mapping, step: 0 }); // what is on the screen, for answers that arrive later
  const following = useRef(follow);
  const reread = useRef(read);
  useEffect(() => {
    reread.current = read;
    following.current = follow;
    shown.current.mapping = mapping;
  });
  useEffect(() => {
    let timer = 0,
      open = true;
    const tick = async () => {
      await following.current();
      if (open) timer = window.setTimeout(tick, FOLLOW_MS);
    };
    timer = window.setTimeout(tick, FOLLOW_MS);
    return () => {
      open = false;
      clearTimeout(timer);
    };
  }, []);
  const again = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void reread.current();
    const refresh = () => void reread.current();
    window.addEventListener('hub:roll-saved', refresh);
    return () => {
      reads.current++; // nothing that is still on its way counts
      window.removeEventListener('hub:roll-saved', refresh);
    };
  }, []);

  useEffect(() => {
    if (!manages) return;
    let sequence = 0;
    const load = () => {
      const current = ++sequence;
      api<{ configured: boolean; spools: CatalogRoll[] }>('/api/spoolman')
        .then((result) => {
          if (current !== sequence) return;
          setCatalog(result.configured ? result.spools : null);
          setCatalogError('');
        })
        .catch(() => {
          if (current !== sequence) return;
          setCatalog((known) => known || []);
          setCatalogError(i18n.t('Spoolman is unavailable, so the rolls can’t be changed now.'));
        });
    };
    load();
    window.addEventListener('hub:spoolman-change', load);
    return () => {
      sequence = -1;
      window.removeEventListener('hub:spoolman-change', load);
    };
  }, [manages]);

  // The rolls changed somewhere else: balances, or which one is in a slot.
  useEffect(() => {
    const onSpools = () => {
      const previous = latest.current,
        rolls = window.ControlBridge?.spools();
      if (!previous || !rolls) return;
      const slots: Slot[] = previous.slots.map((slot) => {
        const roll = rolls.find((entry) => entry.printerId === request.printerId && entry.slot === slot.index);
        // Only the print options know whether the person who asked for the print may use it.
        const usable = roll && roll.id === slot.roll?.id ? slot.roll.usable : roll?.usable;
        return { ...slot, roll: roll ? ({ ...roll, usable } as unknown as Slot['roll']) : null };
      });
      const swapped = slots.filter((slot, i) => slot.roll?.id !== previous.slots[i].roll?.id);
      latest.current = { ...previous, slots };
      setOptions(latest.current);
      if (!swapped.length || saving.current) return;
      setMapping(suggestMapping(latest.current));
      setChoices((now) =>
        Object.fromEntries(
          Object.entries(now).filter(([index]) => !swapped.some((slot) => slot.index === Number(index)))
        )
      );
      setError(i18n.t('Rolls changed. Review and confirm them again.'));
    };
    window.addEventListener('hub:spools', onSpools);
    return () => window.removeEventListener('hub:spools', onSpools);
  }, [request.printerId]);

  const loaded = (options?.slots || []).flatMap((slot) => {
    const id = choices[slot.index] ?? slot.roll?.spoolmanId;
    return id ? [id] : [];
  });
  const duplicate = new Set(loaded).size !== loaded.length;
  const picks = Object.entries(choices).map(([slot, spoolmanId]) => ({ slot: Number(slot), spoolmanId }));

  // Leaving the first step saves which roll is in each slot, all at once.
  const saveRolls = async () => {
    if (duplicate) return i18n.t('A roll cannot be assigned to more than one slot');
    if (picks.some((pick) => !catalog?.some((item) => item.id === pick.spoolmanId)))
      return i18n.t('The selected Spoolman roll is no longer available. Choose another roll.');
    if (!picks.length || !options) return;
    setBusy(true);
    saving.current = true;
    try {
      await api('/api/spools/assignments', 'POST', {
        printerId: request.printerId,
        assignments: picks.map(({ slot, spoolmanId }) => ({
          slot,
          expectedRollId: options.slots.find((entry) => entry.index === slot)?.roll?.id || null,
          spoolmanId,
        })),
      });
      setChoices({});
    } catch (e) {
      await read();
      return i18n.t('Could not save the rolls: {{message}}', { message: (e as Error).message });
    } finally {
      saving.current = false;
      setBusy(false);
    }
    await read();
  };

  const shortages = options ? shortageDetails(options, mapping) : [];
  const oneRoll = new Set(options?.colors.map((color) => mapping[color.index]) || []).size === 1;
  const unknown =
    !!options &&
    options.colors.some((color) => {
      const roll = options.slots.find((entry) => String(entry.index) === mapping[color.index])?.roll;
      return !color.grams || (!!roll && !Number.isFinite(roll.remainingGrams ?? NaN));
    });
  const startPrint = async () => {
    if (!options) return;
    setBusy(true);
    setStartFailed(false);
    try {
      await api(`${base}/print`, 'POST', {
        ...(request.queued
          ? { request: { id: request.queued.id, version: request.queued.version } }
          : { file: fileName, ...(options.content !== undefined ? { content: options.content } : {}) }),
        confirmedShortages: shortages,
        confirmedRolls: Object.fromEntries(
          options.colors.map((color) => [
            color.index,
            options.slots.find((slot) => String(slot.index) === mapping[color.index])?.roll?.id,
          ])
        ),
        mapping: Object.fromEntries(Object.entries(mapping).map(([key, value]) => [key, Number(value)])),
        ...checks,
        ...(test === null ? {} : { test }),
        ...(options.finished ? { bedClear } : {}),
      });
      close();
      location.hash = `#control/${encodeURIComponent(request.printerId)}`; // to follow the print
    } catch (err) {
      setAttempts((n) => n + 1);
      setStartFailed(true);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const suggested = options ? suggestMapping(options) : {};
  // Only what the person changed: what the hub filled in doesn't count.
  const changed =
    picks.length > 0 ||
    !!options?.colors.some((color) => (mapping[color.index] ?? '') !== suggested[color.index]) ||
    !!options?.options.some((option) => !!checks[option.key] !== !!option.default) ||
    (test !== null && test !== !!options?.test);

  const resend = request.libraryItem && (
    <Button
      disabled={busy}
      onClick={() =>
        void again(async () => {
          await api(`/api/library/${encodeURIComponent(request.libraryItem!.id)}/send`, 'POST', {
            printerId: request.printerId,
          });
          setStartFailed(false);
          setFileName(request.libraryItem!.name);
          await read(request.libraryItem!.name);
        })
      }
    >
      {i18n.t('Send from library first')}
    </Button>
  );
  const shortageNotes = shortages.map((shortage) => (
    <Note key={shortage.slot} tone={oneRoll ? 'danger' : 'warn'} role="alert">
      {i18n.t('Slot {{slot}} needs {{needed}} g, but the roll has {{available}} g.', {
        slot: shortage.slot + 1,
        needed: formatNumber(shortage.requiredGrams, 6),
        available: formatNumber(shortage.remainingGrams, 6),
      })}{' '}
      {i18n.t(
        oneRoll
          ? 'Choose a roll with enough filament.'
          : 'Before continuing, check whether the printer can switch to another available roll or pause automatically when filament runs out.'
      )}
    </Note>
  ));

  const stages: Stage[] = options
    ? [
        {
          title: 'Loaded filament',
          check: saveRolls,
          content: (
            <>
              <p className="dlg-hint">{i18n.t('Check that each slot shows the roll that is physically in it.')}</p>
              {options.colors.length > 0 && (
                <p className="print-needs">
                  {i18n.t('This print needs:')}
                  {options.colors.map((color) => (
                    <span key={color.index}>
                      <span className="swatch" style={{ background: rgb(color.color) }} />
                      {color.material}
                      {color.grams ? ` · ${formatNumber(color.grams, 1)} g` : ''}
                    </span>
                  ))}
                </p>
              )}
              {options.reported === false && !options.single && (
                <Note tone="warn">
                  {i18n.t('The printer didn’t say what is loaded. These are the last rolls saved for it.')}
                </Note>
              )}
              {catalogError && <Note tone="warn">{catalogError}</Note>}
              <div className="print-slots">
                {options.slots.map((slot) => (
                  <LoadedSlot
                    key={slot.index}
                    slot={slot}
                    options={options}
                    request={request}
                    catalog={catalog}
                    choice={choices[slot.index]}
                    choose={(spool) => {
                      setError('');
                      setChoices(({ [slot.index]: _, ...rest }) =>
                        spool == null ? rest : { ...rest, [slot.index]: spool }
                      );
                    }}
                    disabled={busy}
                  />
                ))}
              </div>
              {duplicate && <Note tone="danger">{i18n.t('A roll cannot be assigned to more than one slot')}</Note>}
            </>
          ),
        },
        {
          title: 'Colors',
          check: () => startBlock({ options, mapping }) || undefined,
          content: (
            <>
              {options.colors.length ? (
                <p className="dlg-hint">
                  {i18n.t('Each color prints from the slot beside it. Check they match what is loaded.')}
                </p>
              ) : (
                <Note tone="danger">{i18n.t('Cannot determine the model filament and colors')}</Note>
              )}
              {options.colors.map((color) => (
                <SlotRow
                  key={color.index}
                  color={color}
                  slots={options.slots}
                  selected={mapping[color.index] ?? ''}
                  change={(value) => {
                    setError('');
                    setMapping({ ...mapping, [color.index]: value });
                  }}
                />
              ))}
              {shortageNotes}
              {unknown && (
                <Note tone="warn">
                  {i18n.t('The required weight or available balance is unknown; sufficiency could not be checked.')}
                </Note>
              )}
            </>
          ),
        },
        {
          title: 'Review',
          check: () => startBlock({ options, mapping, unconfirmed, bedClear }) || undefined,
          content: (
            <>
              <Review request={request} fileName={fileName} options={options} mapping={mapping} />
              {options.options.map((option) => (
                <Checkbox
                  key={option.key}
                  label={i18n.t(option.label)}
                  checked={!!checks[option.key]}
                  onChange={(event) => setChecks({ ...checks, [option.key]: event.target.checked })}
                />
              ))}
              <Checkbox
                label={i18n.t('Test print')}
                checked={test ?? !!options.test}
                onChange={(event) => setTest(event.target.checked)}
              />
              {shortageNotes}
              {options.unknownPrinter && (
                <Note tone="warn" role="note">
                  {i18n.t('Target printer unknown, check before printing')}
                </Note>
              )}
              {options.finished ? (
                <Checkbox
                  label={i18n.t('The last print is off the bed and the bed is clear')}
                  checked={bedClear}
                  onChange={(event) => {
                    setError('');
                    setBedClear(event.target.checked);
                  }}
                />
              ) : (
                <Note tone="warn" role="note">
                  {i18n.t('Make sure the bed is clear before starting.')}
                </Note>
              )}
            </>
          ),
        },
      ]
    : [];
  return (
    <Modal
      size="medium"
      title={`${i18n.t('Print on')} ${request.printerName}`}
      subtitle={[request.queued?.title, fileName].filter(Boolean).join(' · ')}
      onClose={close}
      dirty={changed}
      busy={busy}
      className="print-dialog"
    >
      <Modal.Body>
        <UnconfirmedStart
          printerId={request.printerId}
          check={attempts}
          changed={setUnconfirmed}
          settled={(started) => {
            if (started) close();
            else void read();
          }}
        />
        {options ? (
          <Wizard
            stages={stages}
            busy={busy}
            error={error}
            setError={setError}
            onStep={(step) => (shown.current.step = step)}
            finish={startPrint}
            submitLabel={i18n.t('Start print')}
            cancel={close}
          >
            {startFailed && error && resend}
          </Wizard>
        ) : (
          <>
            {error ? (
              <Note tone="danger">
                <p>{error}</p>
                <div className="start-unconfirmed-actions">
                  <Button disabled={busy} onClick={() => void again(() => read())}>
                    {i18n.t('Try again')}
                  </Button>
                  {resend}
                </div>
              </Note>
            ) : (
              <p className="dlg-hint" role="status">
                {i18n.t(request.queued ? 'Sending the approved file to the printer…' : 'Loading print options…')}
              </p>
            )}
            <Modal.Actions>
              <Modal.Cancel>{i18n.t('Cancel')}</Modal.Cancel>
            </Modal.Actions>
          </>
        )}
      </Modal.Body>
    </Modal>
  );
}

export function PrintDialogHost() {
  const [request, setRequest] = useState<PrintTarget | null>(null),
    [key, setKey] = useState(0);
  useEffect(() => {
    const open = (event: Event) => {
      setRequest((event as CustomEvent<PrintTarget>).detail);
      setKey((value) => value + 1);
    };
    window.addEventListener('hub:open-print', open);
    return () => window.removeEventListener('hub:open-print', open);
  }, []);
  return request ? <Dialog key={key} request={request} close={() => setRequest(null)} /> : null;
}
