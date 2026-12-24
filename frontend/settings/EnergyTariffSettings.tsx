import { useEffect, useRef, useState } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { Panel } from '../components/Panel';
import { currencySymbol, useCurrency } from '../currency';
import { decimalInput } from '../number';
import { parseDecimal } from '../requests/costText';
import { useLeaveGuard } from '../components/useLeaveGuard';

interface CostSettings {
  energyTariff: string | null;
}
const shown = (settings: CostSettings) => decimalInput(settings.energyTariff);

export function EnergyTariffSettings() {
  useCurrency();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(''),
    [stored, setStored] = useState(''),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false),
    [invalid, setInvalid] = useState(false),
    [error, setError] = useState('');
  const take = (settings: CostSettings) => {
    setValue(shown(settings));
    setStored(shown(settings));
  };
  useEffect(() => {
    api<CostSettings>('/api/cost-settings')
      .then((settings) => {
        take(settings);
        setReady(true);
      })
      .catch((err: Error) => setError(err.message));
  }, []);
  useLeaveGuard(value !== stored, busy);
  return (
    <Panel>
      <Panel.Title>{i18n.t('Energy tariff')}</Panel.Title>
      <form
        className="form"
        noValidate
        onSubmit={async (event) => {
          event.preventDefault();
          const tariff = parseDecimal(value);
          if (value.trim() && tariff == null) {
            setInvalid(true);
            input.current?.focus();
            return;
          }
          setBusy(true);
          setError('');
          try {
            take(await api<CostSettings>('/api/cost-settings', 'PATCH', { energyTariff: tariff }));
            setSaved(true);
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field
          label={i18n.t('Tariff, in {{currency}} per kWh', { currency: currencySymbol() })}
          help={i18n.t(
            'Suggested when approving a request with an energy estimate. Forecasts already approved don’t change.'
          )}
          error={invalid && i18n.t('Enter a valid value')}
        >
          <input
            ref={input}
            className="short"
            inputMode="decimal"
            autoComplete="off"
            value={value}
            disabled={!ready || busy}
            onChange={(event) => {
              setValue(event.target.value);
              setSaved(false);
              setInvalid(false);
            }}
          />
        </Field>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <div className="ps-save">
          {saved && <span role="status">{i18n.t('Saved')}</span>}
          <Button variant="primary" type="submit" disabled={!ready || busy}>
            {i18n.t('Save')}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
