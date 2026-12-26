// Whether a person changed a form, by comparing each field they touched with
// what it had just before. Values that load later, or that follow from another
// field, don't count.
export type FormField = {
  type: string;
  value: string;
  checked?: boolean;
  files?: ArrayLike<unknown> | null;
  selectedOptions?: ArrayLike<{ value: string }>;
  isConnected: boolean;
};

// Looking something up isn't something to save.
const IGNORED = new Set(['search', 'button', 'submit', 'reset', 'image']);

function read(field: FormField) {
  if (field.type === 'checkbox' || field.type === 'radio') return String(field.checked);
  if (field.type === 'file') return field.files?.length ? 'chosen' : '';
  if (field.type === 'select-multiple')
    return JSON.stringify(Array.from(field.selectedOptions || [], (option) => option.value));
  return field.value;
}

export function trackChanges() {
  const before = new WeakMap<FormField, string>(),
    touched = new Map<FormField, string>();
  return {
    // Call it right before a person can change something.
    remember(fields: Iterable<FormField>) {
      for (const field of fields) if (!touched.has(field)) before.set(field, read(field));
    },
    // A dropped file never reaches the field itself, so its value can be given.
    touch(field: FormField, value = read(field)) {
      if (!IGNORED.has(field.type)) touched.set(field, value);
    },
    changed() {
      for (const [field, last] of touched) {
        // A file field is often emptied after its file is taken, and one that is gone can't be restored.
        const now = field.isConnected && field.type !== 'file' ? read(field) : last;
        if (now !== before.get(field)) return true;
      }
      return false;
    },
  };
}
