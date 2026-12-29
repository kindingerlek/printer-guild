import i18n from '../i18n';

export type Access = '' | 'public' | 'private';
export const accessHelp = {
  public: 'Everyone who opens the Spools page sees it, and whoever can print can use it.',
  private: 'Other partners don’t see it or print with it. Only its owners and those who manage spool ownership do.',
} as const;

// Who can see a spool that is being registered. Nothing comes chosen: a wrong guess
// would show someone's spool to everyone, or hide one meant for all.
export function SpoolAccess({
  value,
  pick,
  error,
  disabled = false,
}: {
  value: Access;
  pick: (value: Access) => void;
  error?: string;
  disabled?: boolean;
}) {
  return (
    <fieldset className="spool-access" aria-describedby={error ? 'field-error-access' : undefined}>
      <legend>{i18n.t('Who can see this spool')}</legend>
      {(['public', 'private'] as const).map((id) => (
        <label className="check" key={id}>
          <input
            type="radio"
            name="access"
            value={id}
            required
            checked={value === id}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            onChange={() => pick(id)}
          />
          <span>
            {i18n.t(id === 'public' ? 'Public' : 'Private')}
            <small>{i18n.t(accessHelp[id])}</small>
          </span>
        </label>
      ))}
      {error && (
        <p id="field-error-access" className="hub-field-error">
          {i18n.t('Choose who can see this spool')}
        </p>
      )}
    </fieldset>
  );
}
