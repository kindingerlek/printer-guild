import type { ReactNode, Ref } from 'react';

// How every page starts: title, one sentence if it helps, the main action on the right, then tabs.
// `titleRef` is for pages that move focus to their title.
export function PageHeader({
  title,
  description,
  actions,
  tabs,
  titleRef,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  tabs?: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <header className="page-header">
      <div className="page-header-top">
        <div className="page-header-text">
          <h2 className="page-h" ref={titleRef} tabIndex={titleRef ? -1 : undefined}>
            {title}
          </h2>
          {description && <p>{description}</p>}
        </div>
        {actions && <div className="page-header-actions">{actions}</div>}
      </div>
      {tabs}
    </header>
  );
}
