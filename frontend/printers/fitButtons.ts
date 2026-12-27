export const GAP = 8;

// How to show buttons in `room` pixels: with their names if all fit, or else as
// squares. What still doesn't fit goes in a menu, which is a square too.
export function fitButtons(room: number, named: number[], square: number) {
  const gaps = GAP * (named.length - 1);
  if (named.reduce((sum, width) => sum + width, gaps) <= room) return { names: true, shown: named.length };
  if (named.length * square + gaps <= room) return { names: false, shown: named.length };
  return { names: false, shown: Math.max(0, Math.floor((room - square) / (square + GAP))) };
}
