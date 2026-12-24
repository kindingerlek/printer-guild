import { CurrencySettings } from './CurrencySettings';
import { EnergyTariffSettings } from './EnergyTariffSettings';

export function GeneralSettings() {
  return (
    <div className="page-sections">
      <CurrencySettings />
      <EnergyTariffSettings />
    </div>
  );
}
