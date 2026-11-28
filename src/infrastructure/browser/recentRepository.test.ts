import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserRecentRepository, loadRecentItems, rememberRecentItem, updateRecentPosition } from './recentRepository';

describe('recent documents', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('deduplicates, timestamps, caps, and persists recent documents', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-31T12:00:00Z'));
    const existing = Array.from({ length: 6 }, (_, index) => ({
      id: index ? `old-${index}` : 'same',
      title: `Old ${index}`,
      kind: 'remote' as const,
      url: `https://example.com/${index}.md`,
      openedAt: index,
    }));
    const set = vi.fn(async (_value?: unknown) => undefined);
    vi.stubGlobal('browser', {
      storage: { local: { get: vi.fn(async () => ({ 'recent-documents': existing })), set } },
    });

    const result = await rememberRecentItem({
      id: 'same',
      title: 'Updated',
      kind: 'remote',
      url: 'https://example.com/new.md',
    });

    expect(result).toHaveLength(6);
    expect(result[0]).toEqual({
      id: 'same',
      title: 'Updated',
      kind: 'remote',
      url: 'https://example.com/new.md',
      openedAt: Date.now(),
    });
    expect(result.filter((item) => item.id === 'same')).toHaveLength(1);
    expect(set).toHaveBeenLastCalledWith({ 'recent-documents': { version: 2, items: result } });
    vi.useRealTimers();
  });

  it('keeps separately restorable workspace and local-file identities', async () => {
    const set = vi.fn(async (_value?: unknown) => undefined);
    let stored: unknown = { version: 2, items: [] };
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async () => ({ 'recent-documents': stored })),
          set: vi.fn(async (value: Record<string, unknown>) => {
            stored = value['recent-documents'];
            await set(value);
          }),
        },
      },
    });

    await rememberRecentItem({
      id: 'workspace:a:README.md',
      title: 'README.md',
      kind: 'workspace-file',
      workspaceId: 'a',
      filePath: 'README.md',
    });
    const result = await rememberRecentItem({ id: 'file:b', title: 'README.md', kind: 'local-file', fileId: 'b' });

    expect(result).toMatchObject([
      { kind: 'local-file', fileId: 'b' },
      { kind: 'workspace-file', workspaceId: 'a', filePath: 'README.md' },
    ]);
  });

  it('preserves and updates reading position metadata', async () => {
    let stored: unknown = {
      version: 2,
      items: [
        {
          id: 'remote:guide',
          title: 'Guide',
          kind: 'remote',
          url: 'https://example.com/guide.md',
          openedAt: 1,
          scrollPosition: 480,
          headingId: 'architecture',
        },
      ],
    };
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async () => ({ 'recent-documents': stored })),
          set: vi.fn(async (value: Record<string, unknown>) => {
            stored = value['recent-documents'];
          }),
        },
      },
    });

    const remembered = await rememberRecentItem({
      id: 'remote:guide',
      title: 'Guide',
      kind: 'remote',
      url: 'https://example.com/guide.md',
    });
    expect(remembered[0]).toMatchObject({ scrollPosition: 480, headingId: 'architecture' });
    const updated = await updateRecentPosition('remote:guide', 720, 'testing');
    expect(updated[0]).toMatchObject({ scrollPosition: 720, headingId: 'testing' });
  });

  it('treats malformed or unavailable storage as empty', async () => {
    vi.stubGlobal('browser', { storage: { local: { get: vi.fn(async () => ({ 'recent-documents': 'bad' })) } } });
    await expect(loadRecentItems()).resolves.toEqual([]);
    vi.stubGlobal('browser', undefined);
    await expect(loadRecentItems()).resolves.toEqual([]);
  });

  it('keeps a new document and the old reading position when writes overlap', async () => {
    let stored: unknown = {
      version: 2,
      items: [
        { id: 'a', title: 'A', kind: 'remote', url: 'https://example.com/a.md', openedAt: 1, scrollPosition: 10 },
      ],
    };
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async () => ({ 'recent-documents': structuredClone(stored) })),
          set: vi.fn(async (value: Record<string, unknown>) => {
            stored = value['recent-documents'];
          }),
        },
      },
    });
    await Promise.all([
      updateRecentPosition('a', 480, 'saved-heading'),
      rememberRecentItem({ id: 'b', title: 'B', kind: 'remote', url: 'https://example.com/b.md' }),
    ]);
    await expect(loadRecentItems()).resolves.toMatchObject([
      { id: 'b' },
      { id: 'a', scrollPosition: 480, headingId: 'saved-heading' },
    ]);
  });

  it('publishes normalized local storage updates and stops after unsubscribe', () => {
    type Changed = (changes: Record<string, { newValue?: unknown }>, area: string) => void;
    let changed: Changed | undefined;
    const addListener = vi.fn((listener: Changed) => {
      changed = listener;
    });
    const removeListener = vi.fn();
    vi.stubGlobal('browser', { storage: { onChanged: { addListener, removeListener } } });
    const listener = vi.fn();
    const unsubscribe = new BrowserRecentRepository().subscribe(listener);
    const item = { id: 'remote:a', title: 'A', kind: 'remote', url: 'https://example.com/a.md', openedAt: 1 };
    const update = {
      'recent-documents': { newValue: { version: 2, items: [item, { ...item, openedAt: NaN }, 'invalid'] } },
    };
    changed?.(update, 'sync');
    changed?.({ unrelated: { newValue: 'value' } }, 'local');
    expect(listener).not.toHaveBeenCalled();
    changed?.(update, 'local');
    expect(listener).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'remote:a', openedAt: 1 })]);
    changed?.({ 'recent-documents': {} }, 'local');
    expect(listener).toHaveBeenLastCalledWith([]);
    unsubscribe();
    changed?.(update, 'local');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(removeListener).toHaveBeenCalledWith(addListener.mock.calls[0]?.[0]);
  });
});
