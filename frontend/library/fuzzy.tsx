import { Fragment } from 'react';
import type { ReactNode } from 'react';

// Where a match is in a text: from, up to but not including.
export type Range = [from: number, to: number];
type Text = { plain: string; at: number[]; starts: number[] };

const letter = /[\p{L}\p{N}]/u;
// Without accents and case. `at` leads back to the original, `starts` are the words.
function read(text: string): Text {
  let plain = '',
    before = '',
    index = 0;
  const at: number[] = [],
    starts: number[] = [];
  for (const char of text) {
    if (letter.test(char) && (!letter.test(before) || (/\p{Ll}/u.test(before) && /\p{Lu}/u.test(char))))
      starts.push(plain.length);
    const folded = char
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    for (let n = 0; n < folded.length; n++) at.push(index);
    plain += folded;
    // An accent on its own belongs to the letter before it.
    if (folded) before = char;
    index += char.length;
  }
  at.push(text.length);
  return { plain, at, starts };
}

// The word with a letter wrong, missing, added or swapped, from the start of a word.
function misspelled(text: Text, word: string): Range | null {
  if (/\d/.test(word)) return null; // 2023 isn't a misspelled 2024
  const allowed = word.length < 8 ? 1 : 2;
  let best: Range | null = null,
    least = allowed + 1;
  for (const start of text.starts) {
    if (word.length < 6 && text.plain[start] !== word[0]) continue;
    const part = text.plain.slice(start, start + word.length + allowed);
    let older: number[] = [],
      row = Array.from({ length: part.length + 1 }, (_, n) => n);
    for (let i = 1; i <= word.length; i++) {
      const next = [i];
      for (let j = 1; j <= part.length; j++) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (word[i - 1] === part[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && word[i - 1] === part[j - 2] && word[i - 2] === part[j - 1])
          next[j] = Math.min(next[j], older[j - 2] + 1);
      }
      older = row;
      row = next;
    }
    row.forEach((distance, length) => {
      if (distance < least || (distance === least && best?.[0] === start)) {
        least = distance;
        best = [start, start + length];
      }
    });
  }
  return best;
}

// "brkt" for "bracket": its letters in order and close together, from the start of a word.
function abbreviated(text: Text, word: string): Range[] | null {
  for (const start of text.starts) {
    if (text.plain[start] !== word[0]) continue;
    const found: Range[] = [];
    let from = start;
    for (const char of word) {
      const index = text.plain.indexOf(char, from);
      if (index < 0 || index >= start + word.length * 2.5) break;
      found.push([index, index + 1]);
      from = index + 1;
    }
    if (found.length === word.length) return found;
  }
  return null;
}

const original = (text: Text, ranges: Range[]): Range[] => ranges.map(([from, to]) => [text.at[from], text.at[to]]);
function exact(text: Text, word: string): Range[] {
  const found: Range[] = [];
  for (let from = text.plain.indexOf(word); from >= 0; from = text.plain.indexOf(word, from + word.length))
    found.push([from, from + word.length]);
  return found;
}
function close(text: Text, word: string): Range[] {
  if (word.length < 4) return []; // too short to guess at
  const typo = misspelled(text, word);
  return typo ? [typo] : abbreviated(text, word) || [];
}

export type Match = {
  // Every word is there as typed.
  exact: boolean;
  // The parts of one of the texts, or of another, that the words match.
  ranges: (text: string) => Range[];
};
// Finds each word of the query in any of the texts, or gives null.
export function fuzzyMatch(texts: (string | null | undefined)[], query: string): Match | null {
  const words = [...new Set(read(query).plain.split(/\s+/).filter(Boolean))];
  if (!words.length) return null;
  const all = texts.filter((text): text is string => !!text).map(read);
  const finders: [string, typeof exact][] = [];
  for (const word of words) {
    const find = [exact, close].find((way) => all.some((text) => way(text, word).length));
    if (!find) return null;
    finders.push([word, find]);
  }
  return {
    exact: finders.every(([, find]) => find === exact),
    ranges: (value) => {
      const text = read(value);
      const merged: Range[] = [];
      for (const [from, to] of finders
        .flatMap(([word, find]) => original(text, find(text, word)))
        .sort((a, b) => a[0] - b[0])) {
        const last = merged[merged.length - 1];
        if (last && from <= last[1]) last[1] = Math.max(last[1], to);
        else merged.push([from, to]);
      }
      return merged;
    },
  };
}

// The text with what was found marked. `show` draws each part.
export function Highlight({
  text,
  match,
  show = (part) => part,
}: {
  text: string;
  match?: Match | null;
  show?: (part: string) => ReactNode;
}) {
  const ranges = match?.ranges(text) || [];
  if (!ranges.length) return show(text);
  return (
    <>
      {ranges.map(([from, to], index) => (
        <Fragment key={from}>
          {show(text.slice(ranges[index - 1]?.[1] || 0, from))}
          <mark className="lib-found">{show(text.slice(from, to))}</mark>
        </Fragment>
      ))}
      {show(text.slice(ranges[ranges.length - 1][1]))}
    </>
  );
}
