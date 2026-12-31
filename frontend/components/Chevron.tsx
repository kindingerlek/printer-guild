// The arrow of what opens and closes: > when closed and v when open, following
// the `aria-expanded` of the button it's in. With `down`, v and then ^, for what
// opens a menu or a list below.
export const Chevron = ({ down = false }: { down?: boolean }) => (
  <span className={down ? 'chevron down' : 'chevron'} aria-hidden="true" />
);
