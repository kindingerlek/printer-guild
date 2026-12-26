import { SortHeader as Header } from '../components/SortHeader';
import type { SortHeaderProps } from '../components/SortHeader';
import { sortedBy } from './types';
import type { LibrarySort } from './types';

// The shared column title, starting each of the library's columns its own way.
export function SortHeader(props: Omit<SortHeaderProps<LibrarySort['by']>, 'startsDesc'>) {
  return <Header {...props} startsDesc={sortedBy(props.by).desc} />;
}
