import { StrictMode, useEffect } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NavigationOperationController } from '../../../application/navigation/navigationOperationController';
import type { ReaderController, ReaderInitialization } from '../../../application/reader/readerController';
import { defaultSettings } from '../../../shared/defaultSettings';
import type { ImportedDocument } from '../../../shared/types';
import type { PersistedWorkspaceHandle } from '../../../application/ports/handleRepository';
import type { NavigationTarget } from '../../../domain/navigation/navigationTarget';
import { useReaderInitialization } from './useReaderInitialization';

const initialization: ReaderInitialization = {
  settings: defaultSettings,
  recent: [],
  recentResources: [],
  handoff: { title: 'Handoff.md', markdown: '# Handoff' },
};

function options(result: Promise<ReaderInitialization>) {
  return {
    controller: {
      start: vi.fn(),
      dispose: vi.fn(),
      initialize: vi.fn(() => result),
      getActiveWorkspace: vi.fn(async () => undefined as PersistedWorkspaceHandle | undefined),
      queryRead: vi.fn(async () => 'granted' as PermissionState),
      requestRead: vi.fn(async () => 'granted' as PermissionState),
    } as unknown as ReaderController,
    navigationOperation: new NavigationOperationController(),
    currentTarget: undefined as NavigationTarget | undefined,
    replaceSettings: vi.fn(),
    replaceRecent: vi.fn(),
    replaceRecentResources: vi.fn(),
    openImported: vi.fn(async (_document: ImportedDocument, _signal?: AbortSignal) => undefined),
    navigateToTarget: vi.fn(async () => undefined),
    activateWorkspace: vi.fn(async () => true),
    setRestorableWorkspace: vi.fn(),
    setSidebarMode: vi.fn(),
    showError: vi.fn(),
  };
}

type InitializationOptions = ReturnType<typeof options>;

function Reader({ value }: { value: InitializationOptions }) {
  useEffect(() => {
    value.controller.start();
    return () => {
      value.navigationOperation.cancel();
      value.controller.dispose();
    };
  }, [value.controller, value.navigationOperation]);
  useReaderInitialization(value);
  return null;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const workspace: PersistedWorkspaceHandle = {
  id: 'workspace-a',
  kind: 'workspace',
  name: 'Fixture workspace',
  savedAt: 1,
  handle: { name: 'Fixture workspace' } as FileSystemDirectoryHandle,
};
const withoutHandoff: ReaderInitialization = { ...initialization, handoff: undefined };

describe('reader initialization lifecycle', () => {
  it('opens the handoff once after StrictMode cancels and replays the first effect', async () => {
    const value = options(Promise.resolve(initialization));
    render(
      <StrictMode>
        <Reader value={value} />
      </StrictMode>,
    );

    await waitFor(() => expect(value.openImported).toHaveBeenCalledOnce());
    expect(value.replaceSettings).toHaveBeenCalledOnce();
    expect(value.controller.initialize).toHaveBeenCalledTimes(2);
    expect(value.controller.dispose).toHaveBeenCalledOnce();
    expect(value.openImported.mock.calls[0]?.[1]).toMatchObject({ aborted: false });
  });

  it('does not replace settings or open a consumed handoff after unmount', async () => {
    let complete: ((value: ReaderInitialization) => void) | undefined;
    const value = options(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    const view = render(<Reader value={value} />);
    view.unmount();
    await act(async () => {
      complete?.(initialization);
    });

    expect(value.replaceSettings).not.toHaveBeenCalled();
    expect(value.openImported).not.toHaveBeenCalled();
  });

  it('does not let a delayed initialization overwrite a newer user navigation', async () => {
    let complete: ((value: ReaderInitialization) => void) | undefined;
    const value = options(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    const view = render(<Reader value={value} />);
    value.navigationOperation.begin();
    await act(async () => {
      complete?.(initialization);
    });
    view.rerender(<Reader value={{ ...value }} />);

    expect(value.replaceSettings).not.toHaveBeenCalled();
    expect(value.openImported).not.toHaveBeenCalled();
    expect(value.controller.initialize).toHaveBeenCalledOnce();
  });

  it('restores an explicit history target before the persisted workspace when there is no handoff', async () => {
    vi.stubGlobal('showDirectoryPicker', vi.fn());
    const value = options(Promise.resolve(withoutHandoff));
    value.currentTarget = { document: { kind: 'remote', url: 'https://example.com/guide.md' }, fragment: 'usage' };
    render(<Reader value={value} />);

    await waitFor(() =>
      expect(value.navigateToTarget).toHaveBeenCalledWith(value.currentTarget, expect.any(AbortSignal)),
    );
    expect(value.openImported).not.toHaveBeenCalled();
    expect(value.controller.getActiveWorkspace).not.toHaveBeenCalled();
    expect(value.activateWorkspace).not.toHaveBeenCalled();
  });

  it('opens a supplied handoff before an older history target', async () => {
    const value = options(Promise.resolve(initialization));
    value.currentTarget = { document: { kind: 'remote', url: 'https://example.com/old.md' } };
    render(<Reader value={value} />);

    await waitFor(() => expect(value.openImported).toHaveBeenCalledOnce());
    expect(value.navigateToTarget).not.toHaveBeenCalled();
  });

  it('restores a permitted workspace at its last document without requesting permission', async () => {
    vi.stubGlobal('showDirectoryPicker', vi.fn());
    const value = options(
      Promise.resolve({
        ...withoutHandoff,
        recentResources: [
          { id: 'local-file:other', kind: 'local-file', title: 'Other', fileId: 'other', openedAt: 3 },
          {
            id: 'workspace:other',
            kind: 'workspace',
            title: 'Other workspace',
            workspaceId: 'other',
            lastFilePath: 'wrong.md',
            openedAt: 2,
          },
          {
            id: 'workspace:workspace-a',
            kind: 'workspace',
            title: workspace.name,
            workspaceId: workspace.id,
            lastFilePath: 'docs/guide.md',
            openedAt: 1,
          },
        ],
      }),
    );
    vi.mocked(value.controller.getActiveWorkspace).mockResolvedValue(workspace);
    render(<Reader value={value} />);

    await waitFor(() =>
      expect(value.activateWorkspace).toHaveBeenCalledWith(
        workspace.handle,
        'docs/guide.md',
        workspace.id,
        expect.any(AbortSignal),
      ),
    );
    expect(value.controller.queryRead).toHaveBeenCalledWith(workspace.handle);
    expect(value.controller.requestRead).not.toHaveBeenCalled();
    expect(value.setRestorableWorkspace).not.toHaveBeenCalled();
  });

  it('restores a permitted workspace with its default document when no saved document matches', async () => {
    vi.stubGlobal('showDirectoryPicker', vi.fn());
    const value = options(Promise.resolve(withoutHandoff));
    vi.mocked(value.controller.getActiveWorkspace).mockResolvedValue(workspace);
    render(<Reader value={value} />);

    await waitFor(() =>
      expect(value.activateWorkspace).toHaveBeenCalledWith(
        workspace.handle,
        undefined,
        workspace.id,
        expect.any(AbortSignal),
      ),
    );
  });

  it.each(['prompt', 'denied'] as const)(
    'offers an explicit workspace restore when permission is %s',
    async (permission) => {
      vi.stubGlobal('showDirectoryPicker', vi.fn());
      const value = options(Promise.resolve(withoutHandoff));
      vi.mocked(value.controller.getActiveWorkspace).mockResolvedValue(workspace);
      vi.mocked(value.controller.queryRead).mockResolvedValue(permission);
      render(<Reader value={value} />);

      await waitFor(() => expect(value.setRestorableWorkspace).toHaveBeenCalledWith(workspace));
      expect(value.setSidebarMode).toHaveBeenCalledWith('files');
      expect(value.activateWorkspace).not.toHaveBeenCalled();
      expect(value.controller.requestRead).not.toHaveBeenCalled();
    },
  );

  it('keeps the welcome reader when no workspace is stored', async () => {
    vi.stubGlobal('showDirectoryPicker', vi.fn());
    const value = options(Promise.resolve(withoutHandoff));
    render(<Reader value={value} />);

    await waitFor(() => expect(value.controller.getActiveWorkspace).toHaveBeenCalledOnce());
    expect(value.controller.queryRead).not.toHaveBeenCalled();
    expect(value.activateWorkspace).not.toHaveBeenCalled();
    expect(value.showError).not.toHaveBeenCalled();
  });

  it('keeps unsupported folder browsers usable without accessing persisted handles', async () => {
    const value = options(Promise.resolve(withoutHandoff));
    render(<Reader value={value} />);

    await waitFor(() => expect(value.replaceSettings).toHaveBeenCalledWith(defaultSettings));
    expect(value.controller.getActiveWorkspace).not.toHaveBeenCalled();
    expect(value.activateWorkspace).not.toHaveBeenCalled();
  });

  it.each(['getActiveWorkspace', 'queryRead'] as const)(
    'tolerates an incompatible stored handle during %s',
    async (stage) => {
      vi.stubGlobal('showDirectoryPicker', vi.fn());
      const value = options(Promise.resolve(withoutHandoff));
      vi.mocked(value.controller.getActiveWorkspace).mockResolvedValue(workspace);
      vi.mocked(value.controller[stage]).mockRejectedValue(
        new DOMException('Incompatible saved handle', 'DataCloneError'),
      );
      render(<Reader value={value} />);

      await waitFor(() => expect(value.controller[stage]).toHaveBeenCalledOnce());
      await act(async () => {});
      expect(value.replaceSettings).toHaveBeenCalledWith(defaultSettings);
      expect(value.activateWorkspace).not.toHaveBeenCalled();
      expect(value.setRestorableWorkspace).not.toHaveBeenCalled();
      expect(value.showError).not.toHaveBeenCalled();
    },
  );

  it('reports initialization errors without trying to open a document', async () => {
    const value = options(Promise.reject(new Error('Initialization storage unavailable')));
    render(<Reader value={value} />);

    await waitFor(() =>
      expect(value.showError).toHaveBeenCalledWith(expect.objectContaining({ code: 'file-read-failed' })),
    );
    expect(value.replaceSettings).not.toHaveBeenCalled();
    expect(value.openImported).not.toHaveBeenCalled();
    expect(value.activateWorkspace).not.toHaveBeenCalled();
  });

  it('does not query a late stored handle after user navigation supersedes initialization', async () => {
    vi.stubGlobal('showDirectoryPicker', vi.fn());
    let complete: ((value: PersistedWorkspaceHandle | undefined) => void) | undefined;
    const value = options(Promise.resolve(withoutHandoff));
    vi.mocked(value.controller.getActiveWorkspace).mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    render(<Reader value={value} />);
    await waitFor(() => expect(value.controller.getActiveWorkspace).toHaveBeenCalledOnce());
    value.navigationOperation.begin();
    await act(async () => {
      complete?.(workspace);
    });

    expect(value.controller.queryRead).not.toHaveBeenCalled();
    expect(value.activateWorkspace).not.toHaveBeenCalled();
    expect(value.setRestorableWorkspace).not.toHaveBeenCalled();
  });

  it('does not activate a late permission result after user navigation supersedes initialization', async () => {
    vi.stubGlobal('showDirectoryPicker', vi.fn());
    let complete: ((permission: PermissionState) => void) | undefined;
    const value = options(Promise.resolve(withoutHandoff));
    vi.mocked(value.controller.getActiveWorkspace).mockResolvedValue(workspace);
    vi.mocked(value.controller.queryRead).mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    render(<Reader value={value} />);
    await waitFor(() => expect(value.controller.queryRead).toHaveBeenCalledOnce());
    value.navigationOperation.begin();
    await act(async () => {
      complete?.('granted');
    });

    expect(value.activateWorkspace).not.toHaveBeenCalled();
    expect(value.setRestorableWorkspace).not.toHaveBeenCalled();
  });
});
