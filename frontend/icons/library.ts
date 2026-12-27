// Every icon of Lucide, with the words to find it by. Built into a file of its
// own, loaded only where a chosen icon is shown (Icon.tsx).
import nodes from 'lucide-static/icon-nodes.json';
import tags from 'lucide-static/tags.json';
import { plain } from '../components/search';
// Lucide only has English words. `words` has the Portuguese for each of them, the
// one for the names first; those missing are the same in both. `phrases` are parts
// of names that can't be put into Portuguese word by word, and `after` has words
// that say something else when they come after the first part: "com x".
import portuguese from './pt-BR.json';

const words: Record<string, string> = portuguese.words,
  after: Record<string, string> = portuguese.after,
  phrases: Record<string, string> = portuguese.phrases;
const own = (list: Record<string, string>, key: string) =>
  Object.prototype.hasOwnProperty.call(list, key) ? list[key] : undefined;

function inPortuguese(name: string) {
  const parts = name.split('-'),
    said: string[] = [];
  for (let at = 0; at < parts.length;) {
    let end = parts.length,
      found = '';
    const known = (text: string) => (at ? own(after, text) : undefined) || own(phrases, text);
    for (; ; end--) {
      found = parts.slice(at, end).join(' ');
      if (end === at + 1 || known(found)) break;
    }
    said.push(known(found) || own(words, found)?.split(',')[0] || found);
    at = end;
  }
  return said.join(' ');
}

export const icons = nodes;
export const entries = Object.keys(nodes).map((name) => {
  const en = name.replace(/-/g, ' '),
    pt = inPortuguese(name);
  const said = (list: string[]) =>
    ` ${plain([...list, ...list.map((word) => own(words, word) || '')].join(' ')).replace(/,/g, ' ')} `;
  const called = said([en, pt, ...name.split('-')]);
  return { name, en, pt, called, text: called + said(tags[name] || []) };
});
export type Entry = (typeof entries)[number];

// Those with every word typed, in either language. First the ones whose name begins
// with it, then those with it in the name, as a related word, or inside another one.
export function find(query: string): Entry[] {
  const typed = plain(query).split(/\s+/).filter(Boolean);
  if (!typed.length) return entries;
  const whole = typed.join(' '),
    ranks: Entry[][] = [[], [], [], [], []];
  for (const entry of entries) {
    if (!typed.every((word) => entry.text.includes(word))) continue;
    const all = (text: string, end: string) => typed.every((word) => text.includes(` ${word}${end}`));
    const first = [entry.en, plain(entry.pt)].some((name) => `${name} `.startsWith(`${whole} `));
    const rank = first ? 0 : all(entry.called, ' ') ? 1 : all(entry.text, ' ') ? 2 : all(entry.text, '') ? 3 : 4;
    ranks[rank].push(entry);
  }
  // The plain icon before its variants.
  const parts = (entry: Entry) => entry.name.split('-').length;
  return ranks.flatMap((rank) => rank.sort((a, b) => parts(a) - parts(b)));
}
