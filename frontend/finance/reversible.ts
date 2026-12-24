import type { User } from '../types';
import type { Entry } from './types';

export type Part = { userId: string; username: string; cents: number };

// What the server can still reverse in an entry: a payment, or each person's
// share of an expense. Filament, purchases and reversals can't be, nor can the
// entries of accounts that were deleted.
export function reversibleParts({ detail, ...row }: Entry, members: Pick<User, 'id'>[]): Part[] {
  if (!detail) return [];
  let parts: Part[] = [];
  if (!('type' in detail))
    parts = (detail.applied ?? [])
      .filter((share) => !share.reversed)
      .map(({ id, username, cents }) => ({ userId: id, username, cents }));
  else if (detail.type === 'payment' && detail.reversedAt == null && row.userId)
    parts = [{ userId: row.userId, username: row.username || '', cents: row.cents }];
  return parts.filter((part) => members.some((member) => member.id === part.userId));
}
