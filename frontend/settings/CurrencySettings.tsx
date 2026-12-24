import { useState } from 'react';
import i18n from '../i18n';
import { api } from '../api';
import { Field } from '../components/Field';
import { Panel } from '../components/Panel';
import { Select } from '../components/Select';
import { setCurrency, useCurrency } from '../currency';
import type { Currency } from '../currency';

export function CurrencySettings() {
  const currency = useCurrency();
  const [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false),
    [error, setError] = useState('');
  const save = async (next: Currency) => {
    setBusy(true);
    setSaved(false);
    setError('');
    try {
      const result = await api<{ currency: Currency }>('/api/display-settings', 'PATCH', { currency: next });
      setCurrency(result.currency);
      setSaved(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel>
      <Panel.Title>{i18n.t('Currency')}</Panel.Title>
      <div className="form">
        <Field
          label={i18n.t('Display currency')}
          help={i18n.t('Changes only the symbol. Nothing is converted, including forecasts already approved.')}
          explanation={i18n.t(
            'Existing amounts keep their numbers. Roll prices from Spoolman are used only while Spoolman is set to the same currency.'
          )}
        >
          <Select<Currency>
            value={currency}
            disabled={busy}
            pick={(next) => void save(next)}
            options={[
              { id: 'BRL', text: `BRL · ${i18n.t('Brazilian real')}` },
              { id: 'USD', text: `USD · ${i18n.t('US dollar')}` },
              { id: 'EUR', text: `EUR · ${i18n.t('Euro')}` },
              { id: 'GBP', text: `GBP · ${i18n.t('Pound sterling')}` },
            ]}
          />
        </Field>
        {saved && (
          <p className="dlg-hint" role="status">
            {i18n.t('Saved')}
          </p>
        )}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
      </div>
    </Panel>
  );
}
