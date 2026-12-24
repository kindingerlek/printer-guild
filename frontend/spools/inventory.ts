import { search } from '../components/search';
import { compareValues } from '../components/SortHeader';
import { filamentName, type InventorySpool } from './SpoolDialog';

export type InventoryOrder = 'name' | 'name-desc' | 'left' | 'left-desc';
export type InventoryView = { query: string; material: string; location: string };
export const everySpool: InventoryView = { query: '', material: '', location: '' };
export const inventoryOrders: Record<InventoryOrder, string> = {
  name: 'Name, A to Z',
  'name-desc': 'Name, Z to A',
  left: 'Least filament first',
  'left-desc': 'Most filament first',
};

// The spools that match, with those of the same filament together.
export function findSpools(list: InventorySpool[], view: InventoryView, order: InventoryOrder): InventorySpool[] {
  const found = search(
    list.filter(
      (s) =>
        (!view.material || s.filament.material === view.material) && (!view.location || s.location === view.location)
    ),
    view.query,
    (s) => [`#${s.id}`, filamentName(s.filament), s.location, s.lot_nr].join(' ')
  );
  const left = new Map<number, number>();
  for (const s of found) left.set(s.filament.id, (left.get(s.filament.id) ?? 0) + (s.remaining_weight ?? 0));
  const desc = order.endsWith('-desc');
  return [...found].sort(
    (a, b) =>
      (order.startsWith('left') ? compareValues(left.get(a.filament.id), left.get(b.filament.id), desc) : 0) ||
      compareValues(filamentName(a.filament), filamentName(b.filament), order === 'name-desc') ||
      a.filament.id - b.filament.id ||
      a.id - b.id
  );
}
