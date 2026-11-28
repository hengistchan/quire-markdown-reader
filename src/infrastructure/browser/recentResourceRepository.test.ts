import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BrowserRecentResourceRepository,
  loadRecentResources,
  MAX_RECENT_RESOURCES,
  rememberRecentResource,
  removeRecentResource,
  updateRecentWorkspaceDocument,
} from './recentResourceRepository';

function installStorage(initial: unknown = { version: 1, items: [] }) {
  let stored = initial;
  const set = vi.fn(async (value: Record<string, unknown>) => {
    stored = value['recent-resources'];
  });
  vi.stubGlobal('browser', {
    storage: {
      local: {
        get: vi.fn(async () => ({ 'recent-resources': stored })),
        set,
      },
    },
  });
  return { set, value: () => stored };
}

describe('recent resources repository', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('deduplicates, moves to front, timestamps, and caps resources', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-09T10:00:00Z'));
    installStorage({
      version: 1,
      items: Array.from({ length: MAX_RECENT_RESOURCES }, (_, index) => ({
        id: index === 4 ? 'local-file:same' : `remote:https://example.com/${index}.md`,
        title: `Resource ${index}`,
        kind: index === 4 ? ('local-file' as const) : ('remote' as const),
        ...(index === 4 ? { fileId: 'same' } : { url: `https://example.com/${index}.md` }),
        openedAt: MAX_RECENT_RESOURCES - index,
      })),
    });

    const result = await rememberRecentResource({
      id: 'local-file:same',
      title: 'Updated.md',
      kind: 'local-file',
      fileId: 'same',
    });

    expect(result).toHaveLength(MAX_RECENT_RESOURCES);
    expect(result[0]).toEqual({
      id: 'local-file:same',
      title: 'Updated.md',
      kind: 'local-file',
      fileId: 'same',
      openedAt: Date.now(),
    });
    expect(result.filter((resource) => resource.id === 'local-file:same')).toHaveLength(1);
  });

  it('sorts mixed resources by explicit-open time when loading', async () => {
    installStorage({
      version: 1,
      items: [
        { id: 'workspace:a', title: 'A', kind: 'workspace', workspaceId: 'a', openedAt: 1 },
        { id: 'remote:b', title: 'B', kind: 'remote', url: 'https://example.com/b.md', openedAt: 3 },
        { id: 'remote:b', title: 'Stale B', kind: 'remote', url: 'https://example.com/old-b.md', openedAt: 0 },
        { id: 'local-file:c', title: 'C', kind: 'local-file', fileId: 'c', openedAt: 2 },
      ],
    });

    await expect(loadRecentResources()).resolves.toMatchObject([{ title: 'B' }, { title: 'C' }, { title: 'A' }]);
  });

  it('updates a workspace last document without changing openedAt or order', async () => {
    const { set } = installStorage({
      version: 1,
      items: [
        { id: 'workspace:a', title: 'A', kind: 'workspace', workspaceId: 'a', lastFilePath: 'README.md', openedAt: 9 },
        { id: 'workspace:b', title: 'B', kind: 'workspace', workspaceId: 'b', openedAt: 5 },
      ],
    });

    const result = await updateRecentWorkspaceDocument('a', 'docs/design.md');

    expect(result).toEqual([
      {
        id: 'workspace:a',
        title: 'A',
        kind: 'workspace',
        workspaceId: 'a',
        lastFilePath: 'docs/design.md',
        openedAt: 9,
      },
      { id: 'workspace:b', title: 'B', kind: 'workspace', workspaceId: 'b', openedAt: 5 },
    ]);
    expect(set).toHaveBeenCalledOnce();
  });

  it('does not create a workspace resource from internal navigation', async () => {
    const { set } = installStorage();

    await expect(updateRecentWorkspaceDocument('missing', 'README.md')).resolves.toEqual([]);
    expect(set).not.toHaveBeenCalled();
  });

  it('removes only the selected resource', async () => {
    installStorage({
      version: 1,
      items: [
        { id: 'local-file:a', title: 'A', kind: 'local-file', fileId: 'a', openedAt: 2 },
        { id: 'local-file:b', title: 'B', kind: 'local-file', fileId: 'b', openedAt: 1 },
      ],
    });

    await expect(removeRecentResource('local-file:a')).resolves.toMatchObject([{ id: 'local-file:b' }]);
  });

  it('treats malformed or unavailable storage as empty and ignores write failures', async () => {
    installStorage('malformed');
    await expect(loadRecentResources()).resolves.toEqual([]);

    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async () => ({ 'recent-resources': { version: 1, items: [] } })),
          set: vi.fn(async () => {
            throw new Error('quota exceeded');
          }),
        },
      },
    });
    await expect(
      rememberRecentResource({
        id: 'remote:https://example.com/a.md',
        title: 'A',
        kind: 'remote',
        url: 'https://example.com/a.md',
      }),
    ).resolves.toHaveLength(1);

    vi.stubGlobal('browser', undefined);
    await expect(loadRecentResources()).resolves.toEqual([]);
  });

  it('does not lose an internal workspace update when another resource is opened', async () => {
    installStorage({
      version: 1,
      items: [
        { id: 'workspace:a', title: 'A', kind: 'workspace', workspaceId: 'a', lastFilePath: 'old.md', openedAt: 1 },
      ],
    });
    await Promise.all([
      updateRecentWorkspaceDocument('a', 'new.md'),
      rememberRecentResource({ id: 'remote:b', title: 'B', kind: 'remote', url: 'https://example.com/b.md' }),
    ]);
    await expect(loadRecentResources()).resolves.toMatchObject([
      { id: 'remote:b' },
      { id: 'workspace:a', lastFilePath: 'new.md' },
    ]);
  });

  it('reads after an earlier resource write finishes', async () => {
    let stored: unknown = { version: 1, items: [] };
    let complete: (() => void) | undefined;
    const get = vi.fn(async () => ({ 'recent-resources': stored }));
    const set = vi.fn(async (value: Record<string, unknown>) => {
      await new Promise<void>((resolve) => {
        complete = resolve;
      });
      stored = value['recent-resources'];
    });
    vi.stubGlobal('browser', { storage: { local: { get, set } } });
    const repository = new BrowserRecentResourceRepository();
    const writing = repository.put({ id: 'remote:b', title: 'B', kind: 'remote', url: 'https://example.com/b.md' });
    await vi.waitFor(() => expect(set).toHaveBeenCalledOnce());
    const reading = repository.list();
    await Promise.resolve();
    expect(get).toHaveBeenCalledOnce();
    complete?.();

    await writing;
    await expect(reading).resolves.toMatchObject([{ id: 'remote:b' }]);
  });

  it('publishes normalized resource updates and ignores callbacks after unsubscribe', () => {
    type Changed = (changes: Record<string, { newValue?: unknown }>, area: string) => void;
    let changed: Changed | undefined;
    const addListener = vi.fn((listener: Changed) => {
      changed = listener;
    });
    const removeListener = vi.fn();
    vi.stubGlobal('browser', { storage: { onChanged: { addListener, removeListener } } });
    const listener = vi.fn();
    const unsubscribe = new BrowserRecentResourceRepository().subscribe(listener);
    const item = { id: 'remote:a', title: 'A', kind: 'remote', url: 'https://example.com/a.md', openedAt: 1 };
    const update = {
      'recent-resources': {
        newValue: { version: 1, items: [item, { ...item, title: 'Stale A', openedAt: 0 }, 'invalid'] },
      },
    };
    changed?.(update, 'sync');
    changed?.({ unrelated: { newValue: 'value' } }, 'local');
    expect(listener).not.toHaveBeenCalled();
    changed?.(update, 'local');
    expect(listener).toHaveBeenLastCalledWith([item]);
    changed?.({ 'recent-resources': {} }, 'local');
    expect(listener).toHaveBeenLastCalledWith([]);
    unsubscribe();
    changed?.(update, 'local');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(removeListener).toHaveBeenCalledWith(addListener.mock.calls[0]?.[0]);
  });
});
