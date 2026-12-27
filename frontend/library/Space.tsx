import i18n from '../i18n';
import { Icon } from './LibrarySidebar';
import { bytes } from './types';

// `quota` is null without a limit. Older versions count, preview pictures don't.
// `older` and `requests` are the parts of `used` that they and print requests take.
export type Space = { used: number; older?: number; requests?: number; quota: number | null };
const size = (value: number) => (value ? bytes(value) : '0 KB');

export function spaceText({ used, quota }: Space) {
  if (quota === null) return i18n.t('{{used}} used, no limit', { used: size(used) });
  return used > quota
    ? i18n.t('{{used}} of {{quota}} used, {{over}} over the limit', {
        used: size(used),
        quota: size(quota),
        over: size(used - quota),
      })
    : i18n.t('{{used}} of {{quota}} used, {{available}} available', {
        used: size(used),
        quota: size(quota),
        available: size(quota - used),
      });
}

export function SpaceLine({ space }: { space: Space }) {
  const { used, quota } = space;
  return (
    <div className="lib-space">
      <p className="storage-line">
        {i18n.t('Your files, with older versions and print requests:')} {spaceText(space)}
      </p>
      {quota !== null && (
        <div className="disk-meter" aria-hidden="true">
          <span
            className={`disk-hub${used >= quota ? ' full' : ''}`}
            style={{ width: `${Math.min(100, (used / quota) * 100)}%` }}
          />
        </div>
      )}
      {quota !== null && used >= quota && (
        <p className="dlg-hint warn">
          {i18n.t('Your library is full. Nothing is deleted, but new files and versions are refused.')}
        </p>
      )}
    </div>
  );
}

// The user's space, below the places: files, their older versions and what is
// left, of their limit or else of the disk.
export function StorageMeter({ space, disk }: { space: Space; disk: number | null }) {
  const { used, older = 0, requests = 0, quota } = space;
  // A full disk stops uploads before the limit does.
  const left = quota === null ? disk : Math.min(Math.max(0, quota - used), disk ?? Infinity),
    whole = Math.max(quota ?? 0, used + (left ?? 0)),
    over = quota !== null && used > quota;
  const parts = [
    { key: 'files', label: i18n.t('Files'), value: used - older - requests },
    { key: 'older', label: i18n.t('Older versions'), value: older },
    ...(requests ? [{ key: 'requests', label: i18n.t('Print requests'), value: requests }] : []),
    ...(left === null ? [] : [{ key: 'free', label: i18n.t('Free'), value: left }]),
  ];
  return (
    <section className="lib-storage" aria-labelledby="lib-storage-title">
      <h3 id="lib-storage-title">
        <Icon name="disk" /> {i18n.t('Storage')}
      </h3>
      <div className="lib-storage-bar" aria-hidden="true">
        {parts
          .filter(({ key, value }) => key !== 'free' && value > 0)
          .map(({ key, value }) => (
            <span key={key} className={`lib-space-${key}`} style={{ width: `${(value / whole) * 100}%` }} />
          ))}
      </div>
      <p>
        {over
          ? spaceText(space)
          : quota === null
            ? i18n.t('{{used}} used', { used: size(used) })
            : i18n.t('{{used}} of {{quota}} used', { used: size(used), quota: size(quota) })}
      </p>
      <ul>
        {parts.map(({ key, label, value }) => (
          <li key={key}>
            <span className={`lib-space-${key}`} aria-hidden="true" /> {label} <strong>{size(value)}</strong>
          </li>
        ))}
      </ul>
      {quota !== null && used >= quota && (
        <p className="warn">
          {i18n.t('Your library is full. Nothing is deleted, but new files and versions are refused.')}
        </p>
      )}
    </section>
  );
}
