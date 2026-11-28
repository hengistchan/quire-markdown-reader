import { useEffect, useRef } from 'react';
import type { HeadingItem } from '../../../shared/types';
import { useReadingProgress } from '../hooks/useReadingProgress';
import type { Translator } from './types';

function OutlineProgress({ t, resetKey }: { t: Translator; resetKey: string }) {
  const progress = useReadingProgress(resetKey);
  return (
    <div className="outline-progress">
      <span>
        {t('readingProgress')} {Math.round(progress)}%
      </span>
      <i>
        <b style={{ width: `${progress}%` }} />
      </i>
    </div>
  );
}

export function OutlinePanel({
  headings,
  activeId,
  progressKey,
  t,
  onJump,
}: {
  headings: HeadingItem[];
  activeId?: string;
  progressKey: string;
  t: Translator;
  onJump: (id: string) => void;
}) {
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLButtonElement>('.active');
    if (!nav || !active) return;
    const navRect = nav.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    if (activeRect.top < navRect.top) nav.scrollTop -= navRect.top - activeRect.top;
    else if (activeRect.bottom > navRect.bottom) nav.scrollTop += activeRect.bottom - navRect.bottom;
  }, [activeId]);
  return (
    <>
      <nav className="outline-navigation" ref={navRef}>
        {headings.map((heading) => (
          <button
            key={heading.id}
            className={activeId === heading.id ? 'active' : ''}
            aria-current={activeId === heading.id ? 'location' : undefined}
            style={{ paddingInlineStart: `${10 + Math.max(0, heading.level - 1) * 8}px` }}
            onClick={() => onJump(heading.id)}
          >
            {heading.text}
          </button>
        ))}
        {headings.length === 0 && <p className="outline-empty">{t('noOutline')}</p>}
      </nav>
      <OutlineProgress t={t} resetKey={progressKey} />
    </>
  );
}
