import type { ReactNode } from 'react';

// Names and values, such as everything about a print. Empty ones are left out.
export function Facts({ list }: { list: [string, ReactNode][] }) {
  return (
    <dl className="job-facts">
      {list.map(
        ([name, value]) =>
          value != null &&
          value !== '' &&
          value !== false && (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          )
      )}
    </dl>
  );
}
