import i18n from '../i18n';
import { currentUser, firstView } from '../permissions';

const names: Record<string, string> = {
  printers: 'Printers',
  library: 'Library',
  jobs: 'Job log',
  timelapses: 'Timelapses',
  'my-requests': 'My requests',
  queue: 'Print queue',
  spools: 'Spools',
  maintenance: 'Maintenance',
  statement: 'Statement',
  settings: 'Settings',
  users: 'Users',
  storage: 'Storage',
  profiles: 'Slicer profiles',
  'home-assistant': 'Home Assistant',
  account: 'Account',
};

// For an address the user can't open. It never says whether what they asked for exists.
export function NoAccess() {
  const view = firstView(currentUser());
  return (
    <div className="no-access">
      <svg viewBox="0 0 240 160" aria-hidden="true">
        <path className="frame" d="M34 144V14h172v130" />
        <rect className="part" x="98" y="6" width="44" height="26" rx="4" />
        <path className="part" d="M110 32h20l-6 12h-8z" />
        <path className="thread" d="M120 45c0 7 5 6 4 11" />
        <g transform="rotate(-7 120 92)">
          <rect className="print" x="88" y="62" width="64" height="52" rx="6" />
          <path className="face" d="M101 80l9 4-9 4M139 80l-9 4 9 4M113 102c4-5 10-5 14 0" />
        </g>
        <path className="goo" d="M88 128c6-2 4-12 5-16h54c1 8 0 14 7 16z" />
        <rect className="part" x="22" y="126" width="196" height="12" rx="3" />
        <path className="frame" d="M20 148h200" />
        <path className="pull" d="M74 74l-12-6M72 88H58M166 66l12-7M169 80h14" />
      </svg>
      <h2 className="page-h">{i18n.t("This page is stuck to someone else's bed.")}</h2>
      <p>{i18n.t("You don't have access to this page. Ask an admin if you need it.")}</p>
      <a className="btn primary" href={`#${view}`}>
        {i18n.t('Go to {{page}}', { page: i18n.t(names[view] || view) })}
      </a>
    </div>
  );
}
