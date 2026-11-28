import { describe, expect, it, vi } from 'vitest';
import type { RecentResource, RecentResourceRepository } from '../ports/recentResourceRepository';
import { normalizeRecentRemoteUrl, RecentResourceService } from './recentResourceService';

function repository(): RecentResourceRepository {
  return {
    list: vi.fn(async () => []),
    put: vi.fn(async () => []),
    remove: vi.fn(async () => []),
    updateWorkspaceDocument: vi.fn(async () => []),
  };
}

describe('RecentResourceService', () => {
  it('normalizes empty fragments and default ports without removing query parameters', () => {
    expect(normalizeRecentRemoteUrl('https://example.com:443/readme.md?branch=main#')).toBe(
      'https://example.com/readme.md?branch=main',
    );
  });

  it('keeps the last good snapshot when optional persistence fails', async () => {
    const resources = [
      {
        id: 'local-file:file-a',
        title: 'A.md',
        kind: 'local-file' as const,
        fileId: 'file-a',
        openedAt: 1,
      },
    ];
    const port = repository();
    vi.mocked(port.list).mockResolvedValue(resources);
    vi.mocked(port.put).mockRejectedValue(new Error('storage unavailable'));
    vi.mocked(port.remove).mockRejectedValue(new Error('storage unavailable'));
    vi.mocked(port.updateWorkspaceDocument).mockRejectedValue(new Error('storage unavailable'));
    const service = new RecentResourceService(port);

    await expect(service.list()).resolves.toEqual(resources);
    await expect(
      service.remember({
        id: 'remote:https://example.com/a.md',
        title: 'A',
        kind: 'remote',
        url: 'https://example.com/a.md',
      }),
    ).resolves.toEqual(resources);
    await expect(service.remove(resources[0]!.id)).resolves.toEqual(resources);
    await expect(service.updateWorkspaceDocument('workspace-a', 'docs/a.md')).resolves.toEqual(resources);
  });

  it('does not let a delayed list overwrite a later mutation when storage events are unavailable', async () => {
    const port = repository();
    let complete: ((items: RecentResource[]) => void) | undefined;
    vi.mocked(port.list).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const latest: RecentResource[] = [
      { id: 'local-file:new', title: 'New', kind: 'local-file', fileId: 'new', openedAt: 2 },
    ];
    vi.mocked(port.put).mockResolvedValue(latest);
    vi.mocked(port.remove).mockRejectedValue(new Error('Optional failure'));
    const service = new RecentResourceService(port);
    const reading = service.list();
    const writing = service.remember({ id: 'local-file:new', title: 'New', kind: 'local-file', fileId: 'new' });
    await Promise.resolve();
    expect(port.put).not.toHaveBeenCalled();
    complete?.([]);

    await reading;
    await expect(writing).resolves.toEqual(latest);
    await expect(service.remove('unrelated')).resolves.toEqual(latest);
  });

  it('keeps subscription updates authoritative over old reads and removes the subscription', async () => {
    const port = repository();
    let publish: ((items: RecentResource[]) => void) | undefined;
    const unsubscribe = vi.fn();
    port.subscribe = (listener) => {
      publish = listener;
      return unsubscribe;
    };
    let complete: ((items: RecentResource[]) => void) | undefined;
    vi.mocked(port.list).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const service = new RecentResourceService(port);
    const listener = vi.fn();
    const stop = service.subscribe(listener);
    const reading = service.list();
    await Promise.resolve();
    const latest: RecentResource[] = [
      { id: 'local-file:new', title: 'New', kind: 'local-file', fileId: 'new', openedAt: 2 },
    ];
    publish?.(latest);
    complete?.([]);

    await expect(reading).resolves.toEqual(latest);
    expect(listener).toHaveBeenCalledWith(latest);
    stop();
    publish?.([]);
    vi.mocked(port.list).mockRejectedValueOnce(new Error('Optional failure'));
    await expect(service.list()).resolves.toEqual(latest);
    expect(listener).toHaveBeenCalledOnce();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
