import { useState } from 'react';
import { api } from '../api';
import i18n from '../i18n';
import { Button } from '../components/Button';
import { useTooltip } from '../components/Tooltip';
import { useInlineFields } from './useInlineFields';
import { may } from '../permissions';
import { DetailSections } from './DetailSections';
import { FilamentPrints } from './FilamentPrints';
import type { Filament } from './SpoolDialog';
import { BED, EXTRUDER } from './temperatures';

export function FilamentDetails({
  filament: f,
  materials = [],
  saved,
}: {
  filament: Filament;
  materials?: (string | undefined)[]; // those in the inventory
  saved?: (filament: Filament) => void; // without it, only to read
}) {
  const [pendingColor, setPendingColor] = useState<string>();
  const hint = useTooltip(i18n.t('Color'));
  const [savingColor, setSavingColor] = useState(false);
  const [colorError, setColorError] = useState('');
  const color = f.color_hex?.replace(/^#/, '').slice(0, 6);
  const swatch = pendingColor ?? (color && /^[a-f0-9]{6}$/i.test(color) ? '#' + color : '#000000');
  const original = {
    diameter: String(f.diameter ?? ''),
    density: String(f.density ?? ''),
    manufacturer: f.vendor?.name ?? '',
    article_number: f.article_number ?? '',
    name: f.name ?? '',
    material: f.material ?? '',
    extruder_temp: String(f.settings_extruder_temp ?? ''),
    bed_temp: String(f.settings_bed_temp ?? ''),
  };
  const { editable: edit, busy } = useInlineFields(
    original,
    async (key, value) => {
      const temperature = key === 'extruder_temp' || key === 'bed_temp';
      const data =
        key === 'diameter' || key === 'density' || (temperature && value !== '') ? Number(value) : value.trim() || null;
      saved?.(await api<Filament>('/api/spoolman/filaments/' + f.id, 'PATCH', { [key]: data }));
    },
    !!pendingColor
  );
  const editable: typeof edit = (key, label, display, ...rest) =>
    saved ? edit(key, label, display, ...rest) : <span className="filament-text">{display || '—'}</span>;
  const number = (n?: number) => (n == null ? '—' : n.toLocaleString(i18n.language, { maximumFractionDigits: 4 }));
  const degrees = (n?: number) => (n == null ? undefined : number(n) + ' °C');
  const general = (
    <>
      <div className="filament-name">
        {saved && (
          <div className="filament-swatch">
            <input
              type="color"
              value={swatch}
              aria-label={i18n.t('Color')}
              {...hint.props}
              disabled={busy || savingColor}
              onChange={(e) => {
                setPendingColor(e.target.value);
                setColorError('');
              }}
            />
            {hint.tooltip}
            {pendingColor && (
              <div className="swatch-actions">
                <p>{i18n.t('This color applies to all spools using this filament.')}</p>
                {colorError && <p role="alert">{colorError}</p>}
                <Button size="small" disabled={busy || savingColor} onClick={() => setPendingColor(undefined)}>
                  {i18n.t('Cancel')}
                </Button>
                <Button
                  size="small"
                  variant="primary"
                  disabled={busy || savingColor}
                  onClick={async () => {
                    setSavingColor(true);
                    setColorError('');
                    try {
                      const filament = await api<Filament>('/api/spoolman/filaments/' + f.id, 'PATCH', {
                        color: pendingColor,
                      });
                      saved?.(filament);
                      setPendingColor(undefined);
                    } catch (e) {
                      setColorError((e as Error).message);
                    } finally {
                      setSavingColor(false);
                    }
                  }}
                >
                  {i18n.t('Save')}
                </Button>
              </div>
            )}
          </div>
        )}
        {editable('name', 'Name', f.name)}
      </div>
      {(saved || f.diameter != null || f.density != null) && (
        <div className="finance-caption filament-measurements">
          {editable('density', 'Density (g/cm³)', number(f.density) + ' g/cm³', 'number')}
          <span aria-hidden>·</span>
          {editable('diameter', 'Diameter (mm)', number(f.diameter) + ' mm', 'number')}
        </div>
      )}
      <dl className="filament-properties">
        <div>
          <dt>{i18n.t('Manufacturer')}</dt>
          <dd>{editable('manufacturer', 'Manufacturer', f.vendor?.name)}</dd>
        </div>
        <div>
          <dt>{i18n.t('Material')}</dt>
          <dd>{editable('material', 'Material', f.material, 'text', { known: materials })}</dd>
        </div>
        {(saved || f.settings_extruder_temp != null) && (
          <div>
            <dt>{i18n.t('Extruder temperature (°C)')}</dt>
            <dd>
              {editable(
                'extruder_temp',
                'Extruder temperature (°C)',
                degrees(f.settings_extruder_temp),
                'number',
                EXTRUDER
              )}
            </dd>
          </div>
        )}
        {(saved || f.settings_bed_temp != null) && (
          <div>
            <dt>{i18n.t('Bed temperature (°C)')}</dt>
            <dd>{editable('bed_temp', 'Bed temperature (°C)', degrees(f.settings_bed_temp), 'number', BED)}</dd>
          </div>
        )}
        {(saved || f.article_number) && (
          <div>
            <dt>{i18n.t('Article number')}</dt>
            <dd>{editable('article_number', 'Article number', f.article_number)}</dd>
          </div>
        )}
        {(saved || f.vendor?.empty_spool_weight != null) && (
          <div>
            <dt>{i18n.t('Default empty spool weight')}</dt>
            <dd>{f.vendor?.empty_spool_weight != null ? number(f.vendor.empty_spool_weight) + ' g' : '—'}</dd>
          </div>
        )}
        {f.vendor?.comment && (
          <div className="filament-wide">
            <dt>{i18n.t('Manufacturer notes')}</dt>
            <dd>{f.vendor.comment}</dd>
          </div>
        )}
      </dl>
      {saved && <p className="finance-caption">{i18n.t('This change applies to all spools using this filament.')}</p>}
    </>
  );
  return (
    <section className="filament-panel" id={'filament-' + f.id} aria-label={i18n.t('Filament details')}>
      <DetailSections
        kind="filament"
        id={f.id}
        sections={[
          { id: 'general', label: 'General information', content: general },
          ...(may('history:view') ? [{ id: 'prints', label: 'Prints', content: <FilamentPrints id={f.id} /> }] : []),
        ]}
      />
    </section>
  );
}
