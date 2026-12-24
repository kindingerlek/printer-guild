import i18n from '../i18n';
import { may } from '../permissions';
import { Field } from '../components/Field';
import { Select } from '../components/Select';

// A library file to print instead of an uploaded one.
export function LibraryFileSelect({ value, change }: { value: string; change: (id: string) => void }) {
  if (typeof window === 'undefined' || !may('library:view')) return null;
  const items = window.LibraryBridge?.snapshot().library || [];
  if (!items.length) return null;
  return (
    <Field label={i18n.t('Or use a file from the library')}>
      <Select
        value={value}
        pick={change}
        searchable
        searchPlaceholder={i18n.t('Search files')}
        options={[
          { id: '', text: i18n.t('None, upload a file') },
          ...items.map((item) => ({
            id: item.id,
            text: item.name,
            trailing: item.version && item.version > 1 ? `v${item.version}` : undefined,
          })),
        ]}
      />
    </Field>
  );
}
