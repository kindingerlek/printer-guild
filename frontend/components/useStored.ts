import { useState } from 'react';

// Remembered in this browser, when it allows that.
export function useStored<T>(key: string, initial: T, valid: (value: T) => boolean): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      return saved !== null && valid(saved) ? saved : initial;
    } catch {
      return initial;
    }
  });
  return [
    value,
    (next) => {
      setValue(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* storage unavailable */
      }
    },
  ];
}
