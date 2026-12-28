import i18n from '../i18n';
import { formatNumber } from '../number';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';
import { may } from '../permissions';
import { Button } from '../components/Button';
import { Checkbox } from '../components/Checkbox';
import { Modal, useModalClose } from '../components/Modal';
import { Select } from '../components/Select';
import { SpoolSelect } from '../components/SpoolSelect';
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
  unknownPrinter?: boolean;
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

// Why a print can't start yet, in the order a person would fix it.
export function startBlock({
  options,
  mapping,
  confirmed,
  failed = false,
  unconfirmed = false,
}: {
  options: Options | null;
  mapping: Record<number, string>;
  confirmed: boolean;
  failed?: boolean;
  unconfirmed?: boolean;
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
  if (options.colors.length > 1 && !confirmed) return i18n.t('Check the colors and slots, then tick the box.');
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
  const far =
    slotColor &&
    color.color &&
    color.color.reduce((sum, value, i) => sum + (value - (slotColor[i] ?? 0)) ** 2, 0) > 120 ** 2;
  const expected = family(color.material);
  const rollMaterial = family(slot?.roll?.material);
  const printerMaterial = family(slot?.type);
  // These keep the print from starting. A different color only asks for attention.
  const problems = [
    !expected && i18n.t('The material required by the file is not recognized. Check the sliced file.'),
    slot &&
      !slot.ready &&
      i18n.t('The printer reports that this slot is empty. Load filament into it or choose another slot.'),
    slot && !slot.roll && i18n.t('No roll is registered for this slot. Select a roll under Change rolls.'),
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

// Leaves the roll choices without closing the dialog, asking first if one changed.
function CancelRolls({ changed, disabled, leave }: { changed: boolean; disabled: boolean; leave: () => void }) {
  const ask = useModalClose();
  return (
    <Button variant="ghost" disabled={disabled} onClick={() => (changed ? ask(leave) : leave())}>
      {i18n.t('Cancel')}
    </Button>
  );
}

function Dialog({ request, close }: { request: PrintTarget; close: () => void }) {
  const [options, setOptions] = useState<Options | null>(null),
    [mapping, setMapping] = useState<Record<number, string>>({}),
    [checks, setChecks] = useState<Record<string, boolean>>({});
  const [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0),
    [editingRolls, setEditingRolls] = useState(false);
  const [catalogRolls, setCatalogRolls] = useState<CatalogRoll[]>([]),
    [rollChoices, setRollChoices] = useState<Record<number, string>>({}),
    [loadingRolls, setLoadingRolls] = useState(false);
  const latestOptions = useRef<Options | null>(null);
  useEffect(() => {
    latestOptions.current = options;
  }, [options]);
  const [fileName, setFileName] = useState(request.file);
  const [readAt, setReadAt] = useState(0),
    [unconfirmed, setUnconfirmed] = useState(false),
    [attempts, setAttempts] = useState(0);
  const fileSent = useRef(false);
  const [confirmation, setConfirmation] = useState<'rolls' | 'print' | null>(null);
  useEffect(() => {
    let active = true;
    setOptions(null);
    setError('');
    const base = `/api/printers/${encodeURIComponent(request.printerId)}`,
      queued = request.queued;
    const load = async () => {
      if (queued && !fileSent.current) {
        await api(`${base}/request-file`, 'POST', { id: queued.id, version: queued.version });
        fileSent.current = true;
      }
      return api<Options>(
        `${base}/print-options?${
          queued
            ? `request=${encodeURIComponent(queued.id)}&version=${queued.version}`
            : `file=${encodeURIComponent(fileName)}`
        }`
      );
    };
    load()
      .then((value) => {
        if (!active) return;
        if (request.content && value.content !== undefined && value.content !== request.content)
          throw new Error(
            i18n.t('Another file with this name was sent to the printer. Send yours again before printing.')
          );
        setOptions(value);
        setReadAt(Date.now());
        setMapping(
          Object.fromEntries(value.colors.map((color) => [color.index, color.slot == null ? '' : String(color.slot)]))
        );
        setChecks(Object.fromEntries(value.options.map((option) => [option.key, !!option.default])));
        setConfirmed(false);
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [request, revision, fileName]);
  useEffect(() => {
    const refreshRolls = () => {
      setConfirmation(null);
      setConfirmed(false);
      setRevision((value) => value + 1);
    };
    window.addEventListener('hub:roll-saved', refreshRolls);
    return () => window.removeEventListener('hub:roll-saved', refreshRolls);
  }, []);
  useEffect(() => {
    const onSpools = () => {
      const previous = latestOptions.current;
      const rolls = window.ControlBridge?.spools();
      if (!previous || !rolls) return;
      const slots: Slot[] = previous.slots.map((slot) => {
        const roll = rolls.find((entry) => entry.printerId === request.printerId && entry.slot === slot.index);
        // Only the print options know whether the person who asked for the print may use it.
        const usable = roll && roll.id === slot.roll?.id ? slot.roll.usable : roll?.usable;
        return { ...slot, roll: roll ? { ...roll, usable } : null };
      });
      const signature = (items: Slot[]) =>
        JSON.stringify(
          items.map((slot) => ({
            id: slot.roll?.id,
            material: slot.roll?.material,
            brand: slot.roll?.brand,
            color: slot.roll?.color,
            remaining: slot.roll?.remainingGrams,
            spoolmanId: slot.roll?.spoolmanId,
            spoolmanMissing: slot.roll?.spoolmanMissing,
            spoolmanArchived: slot.roll?.spoolmanArchived,
          }))
        );
      if (signature(slots) === signature(previous.slots)) return;
      const identityChanged = slots.some((slot, index) => slot.roll?.id !== previous.slots[index].roll?.id);
      const next = { ...previous, slots };
      latestOptions.current = next;
      setOptions(next);
      setReadAt(Date.now());
      setConfirmation(null);
      setConfirmed(false);
      if (identityChanged && editingRolls) {
        setEditingRolls(false);
        setError(i18n.t('Rolls changed. Review and confirm them again.'));
      }
    };
    let active = true;
    let sequence = 0;
    const onCatalog = () => {
      if (!editingRolls) return;
      const current = ++sequence;
      api<{ spools: CatalogRoll[] }>('/api/spoolman')
        .then((result) => {
          if (active && current === sequence) setCatalogRolls(result.spools);
        })
        .catch(() => {
          if (active && current === sequence) setError(i18n.t('Spoolman is unavailable'));
        });
    };
    window.addEventListener('hub:spools', onSpools);
    window.addEventListener('hub:spoolman-change', onCatalog);
    return () => {
      active = false;
      window.removeEventListener('hub:spools', onSpools);
      window.removeEventListener('hub:spoolman-change', onCatalog);
    };
  }, [request.printerId, editingRolls]);
  const chosenIds =
    options?.slots.flatMap((slot) => {
      const choice = rollChoices[slot.index];
      const id = choice === 'current' ? slot.roll?.spoolmanId : Number(choice);
      return id ? [id] : [];
    }) || [];
  const duplicateRolls = new Set(chosenIds).size !== chosenIds.length;
  const missingRollChoice =
    editingRolls &&
    Object.values(rollChoices).some(
      (choice) => choice && choice !== 'current' && !catalogRolls.some((roll) => String(roll.id) === choice)
    );
  const loadedIds = options?.slots.flatMap((slot) => (slot.roll?.spoolmanId ? [slot.roll.spoolmanId] : [])) || [];
  const duplicateLoadedRolls = new Set(loadedIds).size !== loadedIds.length;
  const shortages = options ? shortageDetails(options, mapping) : [];
  const selectedSlots = new Set(
    options?.colors.map((color) => mapping[color.index]).filter((slot) => slot !== '' && slot != null) || []
  );
  const singleShortage = selectedSlots.size === 1 && shortages.length > 0;
  const weightUnknown =
    !!options && options.colors.some((color) => !Number.isFinite(color.grams) || !(color.grams! > 0));
  const balanceUnknown =
    !!options &&
    options.colors.some((color) => {
      const slot = options.slots.find((entry) => String(entry.index) === mapping[color.index]);
      return !!slot?.roll && (slot.roll.remainingGrams == null || !Number.isFinite(slot.roll.remainingGrams));
    });
  const ready =
    options &&
    options.colors.length > 0 &&
    options.colors.every((color) =>
      validSlot(
        color,
        options.slots.find((slot) => String(slot.index) === mapping[color.index])
      )
    ) &&
    (options.colors.length <= 1 || confirmed) &&
    !editingRolls &&
    !unconfirmed &&
    !duplicateLoadedRolls &&
    !singleShortage;
  const saveRolls = async () => {
    if (!options) return;
    const changes = options.slots.flatMap((slot) => {
      const value = rollChoices[slot.index];
      return value && value !== 'current'
        ? [{ slot: slot.index, expectedRollId: slot.roll?.id || null, spoolmanId: Number(value) }]
        : [];
    });
    if (!changes.length) {
      setConfirmation(null);
      setEditingRolls(false);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/api/spools/assignments', 'POST', { printerId: request.printerId, assignments: changes });
      setConfirmation(null);
      setEditingRolls(false);
      setRevision((value) => value + 1);
    } catch {
      setConfirmation(null);
      setEditingRolls(false);
      setError(
        i18n.t('Could not confirm roll changes. Reload the print dialog and review the slots before trying again.')
      );
    } finally {
      setBusy(false);
    }
  };
  const startPrint = async () => {
    if (!options || !ready) return;
    setBusy(true);
    setError('');
    try {
      await api(`/api/printers/${encodeURIComponent(request.printerId)}/print`, 'POST', {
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
      });
      close();
      location.hash = `#control/${encodeURIComponent(request.printerId)}`; // to follow the print
    } catch (err) {
      setConfirmation(null);
      setAttempts((n) => n + 1);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const reason = startBlock({ options, mapping, confirmed, failed: !!error, unconfirmed });
  // Only what the person changed: the slots and options the hub filled in don't count.
  const rollsChanged = editingRolls && Object.values(rollChoices).some((choice) => choice && choice !== 'current');
  const changed =
    rollsChanged ||
    confirmed ||
    !!options?.colors.some(
      (color) => (mapping[color.index] ?? '') !== (color.slot == null ? '' : String(color.slot))
    ) ||
    !!options?.options.some((option) => !!checks[option.key] !== !!option.default);
  const reasonId = useId();
  return (
    <Modal
      size="medium"
      title={`${i18n.t('Print on')} ${request.printerName}`}
      subtitle={[request.queued?.title, fileName].filter(Boolean).join(' · ')}
      onClose={() => (confirmation ? setConfirmation(null) : close())}
      dirty={confirmation ? false : changed}
      busy={busy}
      className="print-dialog"
    >
      <Modal.Body>
        <div className="print-sections">
          <UnconfirmedStart
            printerId={request.printerId}
            check={attempts}
            changed={setUnconfirmed}
            settled={(started) => {
              if (started) {
                close();
              } else setRevision((n) => n + 1);
            }}
          />
          {!options && !error && (
            <p className="dlg-hint" role="status">
              {i18n.t(request.queued ? 'Sending the approved file to the printer…' : 'Loading print options…')}
            </p>
          )}
          {error && (
            <Note key={error} tone="danger" reveal>
              <p>{error}</p>
              {request.queued && !options && (
                <Button disabled={busy} onClick={() => setRevision((n) => n + 1)}>
                  {i18n.t('Try again')}
                </Button>
              )}
              {request.libraryItem && (
                <Button
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await api(`/api/library/${encodeURIComponent(request.libraryItem!.id)}/send`, 'POST', {
                        printerId: request.printerId,
                      });
                      setFileName(request.libraryItem!.name);
                      setRevision((n) => n + 1);
                    } catch (e) {
                      setError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {i18n.t('Send from library first')}
                </Button>
              )}
            </Note>
          )}
          {options && (
            <>
              <section className="print-section">
                <div className="print-rolls-heading">
                  <h4>{i18n.t('Loaded rolls')}</h4>
                  {!editingRolls && may('spools:manage') && (
                    <Button
                      size="small"
                      variant="ghost"
                      disabled={busy || !options.slots.length}
                      onClick={async () => {
                        setEditingRolls(true);
                        setLoadingRolls(true);
                        setError('');
                        setConfirmed(false);
                        setRollChoices(
                          Object.fromEntries(options.slots.map((slot) => [slot.index, slot.roll ? 'current' : '']))
                        );
                        try {
                          const result = await api<{ configured: boolean; spools: CatalogRoll[] }>('/api/spoolman');
                          if (!result.configured) throw new Error(i18n.t('Spoolman is not configured'));
                          setCatalogRolls(result.spools);
                        } catch (err) {
                          setError((err as Error).message);
                        } finally {
                          setLoadingRolls(false);
                        }
                      }}
                    >
                      {i18n.t('Change rolls')}
                    </Button>
                  )}
                </div>
                {options.slots.length ? (
                  <div className="print-loaded-rolls">
                    {options.slots.map((slot) =>
                      editingRolls ? (
                        <div className="print-roll-select" key={slot.index}>
                          <span>
                            <strong>
                              {i18n.t('Slot')} {slot.index + 1}
                            </strong>
                            {!slot.ready ? ` · ${i18n.t('Empty')}` : ''}
                          </span>
                          <SpoolSelect
                            label={`${i18n.t('Roll for slot')} ${slot.index + 1}`}
                            value={rollChoices[slot.index] || ''}
                            disabled={busy || loadingRolls}
                            change={(value) => {
                              setConfirmation(null);
                              setRollChoices({ ...rollChoices, [slot.index]: value });
                            }}
                            options={[
                              ...(!slot.roll
                                ? [{ value: '', name: i18n.t('Roll not set') }]
                                : [
                                    {
                                      value: 'current',
                                      name: `${i18n.t('Current')}: ${slot.roll.material || i18n.t('Unknown')}`,
                                      detail: [
                                        slot.roll.brand,
                                        slot.roll.spoolmanId ? `Spoolman #${slot.roll.spoolmanId}` : i18n.t('Local'),
                                      ]
                                        .filter(Boolean)
                                        .join(' · '),
                                      color: slot.roll.color
                                        ? `#${slot.roll.color.map((v) => v.toString(16).padStart(2, '0')).join('')}`
                                        : null,
                                      remaining: slot.roll.remainingGrams,
                                    },
                                  ]),
                              ...catalogRolls
                                .filter((item) => item.id !== slot.roll?.spoolmanId)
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
                        </div>
                      ) : (
                        <div className="print-roll-select" key={slot.index}>
                          <span>
                            <strong>
                              {i18n.t('Slot')} {slot.index + 1}
                            </strong>
                            {!slot.ready ? ` · ${i18n.t('Empty')}` : ''}
                          </span>
                          <div className="print-roll-card">
                            <span
                              className="roll-swatch"
                              style={{ background: slot.roll?.color ? rgb(slot.roll.color) : undefined }}
                            />
                            <span className="roll-result-name">
                              <strong>{slot.roll?.material || i18n.t('Roll not set')}</strong>
                              {slot.roll && (
                                <small>
                                  {[
                                    slot.roll.brand,
                                    slot.roll.spoolmanId ? `Spoolman #${slot.roll.spoolmanId}` : i18n.t('Local'),
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </small>
                              )}
                            </span>
                            {slot.roll?.remainingGrams != null && (
                              <span className="roll-result-meta">
                                {formatNumber(slot.roll.remainingGrams)} g
                                <small>
                                  {i18n.t('read at {{time}}', {
                                    time: new Date(
                                      (slot.roll.spoolmanId && slot.roll.spoolmanUpdatedAt) || readAt
                                    ).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }),
                                  })}
                                </small>
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    )}
                  </div>
                ) : (
                  <p className="dlg-hint">{i18n.t('No printer slots are available.')}</p>
                )}
                {duplicateLoadedRolls && !editingRolls && (
                  <Note tone="danger">{i18n.t('A roll cannot be assigned to more than one slot')}</Note>
                )}
                {editingRolls && duplicateRolls && (
                  <Note tone="danger">{i18n.t('A roll cannot be assigned to more than one slot')}</Note>
                )}
                {missingRollChoice && (
                  <Note tone="danger">
                    {i18n.t('The selected Spoolman roll is no longer available. Choose another roll.')}
                  </Note>
                )}
              </section>
              <section className="print-section">
                {!options.colors.length && (
                  <Note tone="danger">{i18n.t('Cannot determine the model filament and colors')}</Note>
                )}
                {options.colors.length > 0 && (
                  <h4>
                    {options.colors.length > 1
                      ? i18n.t('Check these {{count}} colors', { count: options.colors.length })
                      : i18n.t('Filament for each color')}
                  </h4>
                )}
                {options.colors.length > 1 && (
                  <p className="dlg-hint">
                    {i18n.t('Each color prints from the slot beside it. Check they match what is loaded.')}
                  </p>
                )}
                {options.colors.map((color) => (
                  <SlotRow
                    key={color.index}
                    color={color}
                    slots={options.slots}
                    selected={mapping[color.index] ?? ''}
                    change={(value) => {
                      setConfirmation(null);
                      setMapping({ ...mapping, [color.index]: value });
                      setConfirmed(false);
                    }}
                  />
                ))}
                {shortages.map((shortage) => (
                  <Note key={shortage.slot} tone={singleShortage ? 'danger' : 'warn'} role="alert">
                    {i18n.t('Slot {{slot}} needs {{needed}} g, but the roll has {{available}} g.', {
                      slot: shortage.slot + 1,
                      needed: formatNumber(shortage.requiredGrams, 6),
                      available: formatNumber(shortage.remainingGrams, 6),
                    })}{' '}
                    {i18n.t(
                      singleShortage
                        ? 'Choose a roll with enough filament.'
                        : 'Before continuing, check whether the printer can switch to another available roll or pause automatically when filament runs out.'
                    )}
                  </Note>
                ))}
                {(weightUnknown || balanceUnknown) && (
                  <Note tone="warn">
                    {i18n.t('The required weight or available balance is unknown; sufficiency could not be checked.')}
                  </Note>
                )}
                {options.colors.length > 1 && (
                  <Checkbox
                    className="print-colors-ok"
                    label={i18n.t('I checked the colors and slots')}
                    checked={confirmed}
                    onChange={(event) => {
                      setConfirmation(null);
                      setConfirmed(event.target.checked);
                    }}
                  />
                )}
              </section>
              <section className="print-section">
                {options.options.length > 0 && <h4>{i18n.t('Print options')}</h4>}
                {options.options.map((option) => (
                  <Checkbox
                    key={option.key}
                    label={i18n.t(option.label)}
                    checked={!!checks[option.key]}
                    onChange={(event) => {
                      setConfirmation(null);
                      setChecks({ ...checks, [option.key]: event.target.checked });
                    }}
                  />
                ))}
                {options.unknownPrinter && (
                  <Note tone="warn" role="note">
                    {i18n.t('Target printer unknown, check before printing')}
                  </Note>
                )}
                <Note tone="warn" role="note">
                  {i18n.t('Make sure the bed is clear before starting.')}
                </Note>
              </section>
            </>
          )}
        </div>
        <Modal.Actions>
          {confirmation && options && (
            <Note tone="warn">
              <strong>{i18n.t(confirmation === 'rolls' ? 'Confirm loaded rolls' : 'Confirm print')}</strong>
              <p>
                {i18n.t(
                  confirmation === 'rolls'
                    ? 'Check that these rolls match the ones physically loaded in the printer.'
                    : 'Check the selected rolls and make sure the bed is clear before starting.'
                )}
              </p>
              {confirmation === 'print' && shortages.length > 0 && (
                <p>
                  {i18n.t(
                    'Some rolls may run out. Before continuing, check whether the printer can switch to another available roll or pause automatically when filament runs out.'
                  )}
                </p>
              )}
            </Note>
          )}
          {editingRolls ? (
            <>
              {(duplicateRolls || missingRollChoice || loadingRolls) && (
                <p id={reasonId} className="dlg-reason" role="status">
                  {loadingRolls
                    ? i18n.t('Loading the rolls…')
                    : duplicateRolls
                      ? i18n.t('Choose a different roll for each slot.')
                      : i18n.t('Choose another roll for the one that is gone.')}
                </p>
              )}
              {confirmation ? (
                <Modal.Cancel>{i18n.t('Back')}</Modal.Cancel>
              ) : (
                <CancelRolls
                  changed={rollsChanged}
                  disabled={busy}
                  leave={() => {
                    setEditingRolls(false);
                    setError('');
                  }}
                />
              )}
              <Button
                variant="primary"
                className={confirmation ? 'confirm-warning' : ''}
                disabled={busy || loadingRolls || duplicateRolls || missingRollChoice}
                aria-describedby={reasonId}
                onClick={() => (confirmation === 'rolls' ? void saveRolls() : setConfirmation('rolls'))}
              >
                {i18n.t(confirmation === 'rolls' ? 'Confirm' : 'Save rolls')}
              </Button>
            </>
          ) : (
            <>
              {(busy || reason) && (
                <p id={reasonId} className="dlg-reason" role="status">
                  {busy ? i18n.t('Waiting for the printer…') : reason}
                </p>
              )}
              <Modal.Cancel>{confirmation ? i18n.t('Back') : i18n.t('Cancel')}</Modal.Cancel>
              <Button
                variant="primary"
                className={confirmation === 'print' ? 'confirm-warning' : ''}
                disabled={!ready || busy}
                aria-describedby={reasonId}
                onClick={() => (confirmation === 'print' ? void startPrint() : setConfirmation('print'))}
              >
                {i18n.t(confirmation === 'print' ? 'Confirm' : 'Start print')}
              </Button>
            </>
          )}
        </Modal.Actions>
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
