import { Command, ListTree, Settings2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { Translator } from './types';

export function MoreMenu({
  t,
  commandShortcut,
  onCommand,
  onOutline,
  onSettings,
  onClose,
}: {
  t: Translator;
  commandShortcut: string;
  onCommand: () => void;
  onOutline: () => void;
  onSettings: () => void;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const menu = menuRef.current;
    menu?.focus();
    return () => {
      if (document.activeElement === document.body || menu?.contains(document.activeElement)) previousFocus?.focus();
    };
  }, []);
  const navigate = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
    const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
    const active = rows.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Enter') {
      if (active < 0) {
        event.preventDefault();
        rows[0]?.click();
      }
      return;
    }
    event.preventDefault();
    const next = event.key === 'ArrowDown' ? (active + 1) % rows.length : active <= 0 ? rows.length - 1 : active - 1;
    rows[next]?.focus();
  };
  return (
    <div
      ref={menuRef}
      className="popover-menu more-menu"
      tabIndex={-1}
      role="group"
      aria-label={t('moreActions')}
      onKeyDown={navigate}
    >
      <button onClick={onCommand}>
        <Command />
        <span>{t('commandCenter')}</span>
        <kbd>{commandShortcut}</kbd>
      </button>
      <button onClick={onOutline}>
        <ListTree />
        <span>{t('toggleOutline')}</span>
      </button>
      <button onClick={onSettings}>
        <Settings2 />
        <span>{t('settings')}</span>
      </button>
    </div>
  );
}
