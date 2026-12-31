import { CurrencySettings } from './CurrencySettings';
import { EnergyTariffSettings } from './EnergyTariffSettings';
import { LimitsSettings } from './LimitsSettings';

export function GeneralSettings() {
  return (
    <div className="page-sections">
      <CurrencySettings />
      <EnergyTariffSettings />
      <LimitsSettings />
    </div>
  );
}
