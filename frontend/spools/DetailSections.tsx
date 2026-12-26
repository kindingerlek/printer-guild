import { useState, type ReactNode } from 'react';
import { Comments } from '../components/Comments';
import { SegmentedControl } from '../components/SegmentedControl';
import i18n from '../i18n';

export type DetailSection = { id: string; label: string; content: ReactNode };

// The details of a filament or a spool, one part at a time, with its comments
// last. The hidden parts stay in the page, so nothing being typed is lost.
export function DetailSections({
  kind,
  id,
  sections,
}: {
  kind: 'filament' | 'spool';
  id: number;
  sections: DetailSection[];
}) {
  const [chosen, setChosen] = useState(sections[0].id),
    [count, setCount] = useState(0);
  const all = [
    ...sections,
    { id: 'comments', label: 'Comments', content: <Comments kind={kind} id={id} counted={setCount} /> },
  ];
  const shown = all.some((section) => section.id === chosen) ? chosen : all[0].id;
  return (
    <>
      <SegmentedControl
        className="detail-sections"
        label={i18n.t('Details')}
        value={shown}
        onChange={setChosen}
        options={all.map((section) => ({
          id: section.id,
          label: i18n.t(section.label) + (section.id === 'comments' && count ? ` (${count})` : ''),
        }))}
      />
      {all.map((section) => (
        <div key={section.id} hidden={section.id !== shown}>
          {section.content}
        </div>
      ))}
    </>
  );
}
