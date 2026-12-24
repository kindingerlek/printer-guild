import { CurrencySettings } from './CurrencySettings';
import { EnergyTariffSettings } from './EnergyTariffSettings';

export function GeneralSettings() {
  return (
    <div className="form-width page-sections">
      <CurrencySettings />
      <EnergyTariffSettings />
    </div>
  );
}
