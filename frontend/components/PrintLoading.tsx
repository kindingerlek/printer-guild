import i18n from '../i18n';
import { useEffect, useState } from 'react';

const PHRASES = [
  'Heating the nozzle… and the expectations',
  'Negotiating with the first layer',
  'Untangling the spool that never tangles',
  'Cleaning the bed. With alcohol this time, promise',
  'Turning spaghetti back into filament',
  'Leveling the bed for the tenth time',
  'Looking for the support that stayed inside',
  'Convincing the PETG not to string',
  'Printing one more boat, just to be sure',
  'Drying the filament and the tears',
  'Blaming the humidity',
  'Pretending the elephant foot was on purpose',
];

// A little boat being printed, for waits of more than a moment.
export function PrintLoading() {
  const [phrase, setPhrase] = useState(() => Math.floor(Math.random() * PHRASES.length));
  useEffect(() => {
    const timer = setInterval(() => setPhrase((now) => (now + 1) % PHRASES.length), 2800);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="pv-msg print-loading">
      <span className="visually-hidden" role="status">
        {i18n.t('Loading…')}
      </span>
      <div aria-hidden="true">
        <div className="print-loading-scene">
          <div className="print-loading-part">
            <i />
          </div>
          <div className="print-loading-nozzle">
            <i />
          </div>
        </div>
        <p key={phrase}>{i18n.t(PHRASES[phrase])}</p>
      </div>
    </div>
  );
}
