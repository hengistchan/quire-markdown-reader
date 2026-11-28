import { File, FilePlus2, Folder, FolderOpen, Globe2, ListTree, Moon, Search, Settings2, Sun } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { isRemoteUrl } from '../../../core/paths';
import type { ShortcutLabels } from '../../../core/shortcuts';
import type { RecentResource } from '../../../application/ports/recentResourceRepository';
import type { DocumentSearchResult, WorkspaceFile } from '../../../shared/types';
import type { CommandPaletteMode, Translator } from './types';
import { RecentResourceIcon, recentResourceDetail } from './RecentResourceRow';
import { useModalFocus } from '../hooks/useModalFocus';

interface CommandPaletteProps {
  query: string;
  mode: CommandPaletteMode;
  matches: DocumentSearchResult[];
  workspaceMatches: WorkspaceFile[];
  recent: RecentResource[];
  shortcuts: ShortcutLabels;
  t: Translator;
  onQuery: (value: string) => void;
  onClose: () => void;
  onFile: () => void;
  onFolder: () => void;
  onUrl: () => void;
  onTypedUrl: (value: string) => void;
  onWorkspace: () => void;
  onOutline: () => void;
  onQuietMode: () => void;
  onLightTheme: () => void;
  onDarkTheme: () => void;
  onSettings: () => void;
  onRecent: (item: RecentResource) => void;
  onMatch: (match: DocumentSearchResult) => void;
  onWorkspaceFile: (file: WorkspaceFile) => void;
}

export function CommandPalette({
  query,
  mode,
  matches,
  workspaceMatches,
  recent,
  shortcuts,
  t,
  onQuery,
  onClose,
  onFile,
  onFolder,
  onUrl,
  onTypedUrl,
  onWorkspace,
  onOutline,
  onQuietMode,
  onLightTheme,
  onDarkTheme,
  onSettings,
  onRecent,
  onMatch,
  onWorkspaceFile,
}: CommandPaletteProps) {
  const modalRef = useModalFocus<HTMLDivElement>(onClose);
  const resultsId = useId();
  const resultsRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState({ query, index: 0 });
  const needle = query.trim().toLowerCase();
  const actions = (
    mode === 'recent'
      ? []
      : [
          {
            key: 'file',
            label: t('openFile'),
            detail: '.md · .markdown · .mdx',
            icon: <FilePlus2 />,
            shortcut: shortcuts.openFile,
            run: onFile,
          },
          {
            key: 'folder',
            label: t('openFolder'),
            detail: t('workspace'),
            icon: <FolderOpen />,
            shortcut: shortcuts.openFolder,
            run: onFolder,
          },
          {
            key: 'url',
            label: t('openUrl'),
            detail: 'HTTP / HTTPS',
            icon: <Globe2 />,
            shortcut: shortcuts.openUrl,
            run: onUrl,
          },
          {
            key: 'workspace',
            label: t('toggleWorkspace'),
            detail: t('files'),
            icon: <Folder />,
            shortcut: '',
            run: onWorkspace,
          },
          {
            key: 'outline',
            label: t('toggleOutline'),
            detail: t('onThisPage'),
            icon: <ListTree />,
            shortcut: '',
            run: onOutline,
          },
          {
            key: 'quiet',
            label: t('quietMode'),
            detail: t('readingRoom'),
            icon: <Moon />,
            shortcut: '',
            run: onQuietMode,
          },
          {
            key: 'light-theme',
            label: t('useLightTheme'),
            detail: t('appearance'),
            icon: <Sun />,
            shortcut: '',
            run: onLightTheme,
          },
          {
            key: 'dark-theme',
            label: t('useDarkTheme'),
            detail: t('appearance'),
            icon: <Moon />,
            shortcut: '',
            run: onDarkTheme,
          },
          {
            key: 'settings',
            label: t('settings'),
            detail: t('settingsLive'),
            icon: <Settings2 />,
            shortcut: '',
            run: onSettings,
          },
        ]
  ).filter((action) => !needle || `${action.label} ${action.detail}`.toLowerCase().includes(needle));
  const visibleRecent = recent
    .filter((item) => !needle || `${item.title} ${recentResourceDetail(item, t)}`.toLowerCase().includes(needle))
    .slice(0, mode === 'recent' ? recent.length : 10);
  const visibleMatches = mode === 'recent' ? [] : matches;
  const visibleWorkspaceMatches = mode === 'recent' ? [] : workspaceMatches;
  const typedRemoteUrl = mode !== 'recent' && isRemoteUrl(query.trim());
  const rowKeys = [
    ...(typedRemoteUrl ? ['typed-url'] : []),
    ...visibleRecent.map((item) => `recent:${item.id}`),
    ...visibleWorkspaceMatches.map((file) => `workspace:${file.id}`),
    ...actions.map((action) => `action:${action.key}`),
    ...visibleMatches.map((match) => `match:${match.id}`),
  ];
  const hasResults = rowKeys.length > 0;
  const selectedIndex = Math.min(selection.query === query ? selection.index : 0, rowKeys.length - 1);
  const rowSignature = rowKeys.join('|');
  useEffect(() => {
    resultsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedIndex, rowSignature]);
  const optionProps = (key: string, className = '') => {
    const index = rowKeys.indexOf(key);
    return {
      id: `${resultsId}-option-${index}`,
      role: 'option' as const,
      tabIndex: -1,
      'aria-selected': index === selectedIndex,
      className: `command-row ${className} ${index === selectedIndex ? 'active' : ''}`,
      onMouseEnter: () => setSelection({ query, index }),
      onMouseDown: (event: React.MouseEvent<HTMLButtonElement>) => event.preventDefault(),
    };
  };
  const navigateRows = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
    if (!hasResults) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      resultsRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.click();
      return;
    }
    event.preventDefault();
    const index =
      event.key === 'ArrowDown'
        ? (selectedIndex + 1) % rowKeys.length
        : selectedIndex <= 0
          ? rowKeys.length - 1
          : selectedIndex - 1;
    setSelection({ query, index });
  };
  return (
    <div
      ref={modalRef}
      className="command-backdrop"
      tabIndex={-1}
      onMouseDown={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <section
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label={t('commandCenter')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="command-input">
          <Search />
          <input
            role="combobox"
            aria-label={mode === 'recent' ? t('searchRecentlyOpened') : t('commandCenter')}
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls={resultsId}
            aria-activedescendant={hasResults ? `${resultsId}-option-${selectedIndex}` : undefined}
            onKeyDown={navigateRows}
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder={mode === 'recent' ? t('searchRecentlyOpened') : t('commandPlaceholder')}
          />
          <kbd>esc</kbd>
        </div>
        <div ref={resultsRef} id={resultsId} className="command-results" role="listbox" aria-label={t('commandCenter')}>
          {typedRemoteUrl && (
            <div className="command-group" role="group" aria-label="URL">
              <label aria-hidden="true">URL</label>
              <button {...optionProps('typed-url')} onClick={() => onTypedUrl(query.trim())}>
                <Globe2 />
                <span>
                  <strong>{t('openUrl')}</strong>
                  <small>{query.trim()}</small>
                </span>
                <kbd>↵</kbd>
              </button>
            </div>
          )}
          {visibleRecent.length > 0 && (
            <div className="command-group" role="group" aria-label={t('recentlyOpened')}>
              <label aria-hidden="true">{t('recentlyOpened')}</label>
              {visibleRecent.map((item) => (
                <button key={item.id} {...optionProps(`recent:${item.id}`)} onClick={() => onRecent(item)}>
                  <RecentResourceIcon resource={item} />
                  <span>
                    <strong>{item.title}</strong>
                    <small>{recentResourceDetail(item, t)}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
          {visibleWorkspaceMatches.length > 0 && (
            <div className="command-group" role="group" aria-label={t('workspaceFiles')}>
              <label aria-hidden="true">{t('workspaceFiles')}</label>
              {visibleWorkspaceMatches.map((file) => (
                <button
                  key={file.id}
                  {...optionProps(`workspace:${file.id}`, 'workspace-match')}
                  onClick={() => onWorkspaceFile(file)}
                >
                  <File />
                  <span>
                    <strong>{file.name}</strong>
                    <small>{file.path}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
          {actions.length > 0 && (
            <div className="command-group" role="group" aria-label={t('commands')}>
              <label aria-hidden="true">{t('commands')}</label>
              {actions.map((action) => (
                <button
                  key={action.key}
                  {...optionProps(`action:${action.key}`)}
                  onClick={() => {
                    action.run();
                    if (action.key !== 'url' && action.key !== 'settings') onClose();
                  }}
                >
                  {action.icon}
                  <span>
                    <strong>{action.label}</strong>
                    <small>{action.detail}</small>
                  </span>
                  {action.shortcut && <kbd>{action.shortcut}</kbd>}
                </button>
              ))}
            </div>
          )}
          {visibleMatches.length > 0 && (
            <div className="command-group" role="group" aria-label={t('currentDocument')}>
              <label aria-hidden="true">{t('currentDocument')}</label>
              {visibleMatches.map((match) => (
                <button
                  key={match.id}
                  {...optionProps(`match:${match.id}`, 'document-match')}
                  onClick={() => onMatch(match)}
                >
                  <Search />
                  <span>
                    <strong>{match.text}</strong>
                    <small>
                      {t('line')} {match.lineNumber}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          )}
          {!hasResults && (
            <p className="command-empty" role="status">
              {t('noCommandResults')}
            </p>
          )}
        </div>
        <footer>
          <span>↑↓ {t('search')}</span>
          <span>↵ {t('open')}</span>
          <span>Esc {t('close')}</span>
        </footer>
      </section>
    </div>
  );
}
