export const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

// The items with every word of the query somewhere in their text, ignoring case and accents.
export function search<T>(items: T[], query: string, text: (item: T) => string): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return items.filter((item) => words.every((word) => plain(text(item)).includes(word)));
}
