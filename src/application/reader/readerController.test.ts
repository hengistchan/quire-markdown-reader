import { describe, expect, it, vi } from 'vitest';
import type { ReaderControllerDependencies } from './readerController';
import { ReaderController } from './readerController';
import { defaultSettings } from '../../shared/defaultSettings';
import type { DocumentSnapshot, DocumentSource } from '../documents/documentSource';
import { RecentResourceService } from '../recent/recentResourceService';
import { DocumentService } from '../documents/documentService';
import { MemoryImportedDocumentRegistry } from '../documents/importedDocumentRegistry';
import { NavigationController } from '../navigation/navigationController';
import type { BrowserHistoryEntry } from '../navigation/browserHistory';
import type { RecentItem } from '../ports/recentRepository';

function documentSource(title: string, remote = false): DocumentSource {
  const identity = {
    sourceKind: remote ? ('remote' as const) : ('imported' as const),
    stableId: title,
    displayName: title,
  };
  return {
    identity,
    load: vi.fn(async () => ({
      identity,
      title,
      markdown: `# ${title}`,
      format: 'markdown' as const,
      metadata: {},
      remoteState: remote ? { url: `https://example.com/${title}.md` } : undefined,
    })),
    refresh: vi.fn(async (snapshot) => ({ changed: false, snapshot })),
    resolveAsset: vi.fn(async () => ({ type: 'unavailable' as const, reason: 'unsupported' })),
    resolveLink: vi.fn(() => ({ type: 'fragment' as const, fragment: title })),
    dispose: vi.fn(),
  };
}

function dependencies(): ReaderControllerDependencies {
  return {
    settingsRepository: { load: vi.fn(async () => defaultSettings), save: vi.fn(async () => undefined) },
    recentRepository: {
      list: vi.fn(async () => []),
      put: vi.fn(async () => []),
      updatePosition: vi.fn(async () => []),
    },
    recentResourceService: new RecentResourceService({
      list: vi.fn(async () => []),
      put: vi.fn(async () => []),
      remove: vi.fn(async () => []),
      updateWorkspaceDocument: vi.fn(async () => []),
    }),
    handleRepository: {
      saveWorkspace: vi.fn(async () => 'workspace'),
      setActiveWorkspace: vi.fn(async () => undefined),
      saveFile: vi.fn(async () => 'file'),
      getActiveWorkspace: vi.fn(async () => undefined),
      getWorkspace: vi.fn(async () => undefined),
      getFile: vi.fn(async () => undefined),
      clearWorkspace: vi.fn(async () => undefined),
    },
    handoffRepository: { take: vi.fn(async () => ({ title: 'Handoff.md', markdown: '# Handoff' })) },
    documentSourceFactory: {
      createImported: vi.fn(),
      createLocalFile: vi.fn(),
      createWorkspaceFile: vi.fn(),
      createRemote: vi.fn(),
    },
    documentService: {
      prepare: vi.fn(),
      open: vi.fn(),
      refresh: vi.fn(),
      resolveAsset: vi.fn(),
      resolveLink: vi.fn(),
      dispose: vi.fn(),
    } as unknown as ReaderControllerDependencies['documentService'],
    importedDocumentRegistry: {
      put: vi.fn((_document, id) => id ?? 'imported'),
      get: vi.fn(),
      remove: vi.fn(),
      retain: vi.fn(),
      clear: vi.fn(),
    },
    navigationController: {
      push: vi.fn(),
      replace: vi.fn(),
      pushFragment: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      subscribe: vi.fn(),
      start: vi.fn(),
      dispose: vi.fn(),
      importedSessionIds: vi.fn(() => new Set<string>()),
    } as unknown as ReaderControllerDependencies['navigationController'],
    refreshScheduler: { start: vi.fn() },
    permissionGateway: {
      hasRemoteOrigin: vi.fn(async () => true),
      requestRemoteOrigin: vi.fn(async () => true),
      queryRead: vi.fn(async () => 'granted' as const),
      requestRead: vi.fn(async () => 'granted' as const),
    },
    initialHandoffId: 'handoff-1',
    workspaceGateway: { scan: vi.fn(), createTransient: vi.fn() },
  };
}

describe('ReaderController', () => {
  it('initializes repositories and consumes an optional handoff without React', async () => {
    const fakes = dependencies();
    const controller = new ReaderController(fakes);

    await expect(controller.initialize()).resolves.toEqual({
      settings: defaultSettings,
      handoff: { title: 'Handoff.md', markdown: '# Handoff' },
      recent: [],
      recentResources: [],
    });
    expect(fakes.handoffRepository.take).toHaveBeenCalledWith('handoff-1');
  });

  it('shares a consumed handoff across initialization restarts', async () => {
    const fakes = dependencies();
    const controller = new ReaderController(fakes);
    const first = controller.initialize();
    controller.dispose();
    controller.start();
    const second = controller.initialize();

    expect(second).toBe(first);
    await expect(second).resolves.toMatchObject({ handoff: { title: 'Handoff.md' } });
    expect(fakes.handoffRepository.take).toHaveBeenCalledOnce();
    expect(fakes.navigationController.dispose).toHaveBeenCalledOnce();
    expect(fakes.navigationController.start).toHaveBeenCalledOnce();
  });

  it('does not consume the handoff again when another initialization dependency fails', async () => {
    const fakes = dependencies();
    vi.mocked(fakes.settingsRepository.load).mockRejectedValueOnce(new Error('Temporary storage failure'));
    const controller = new ReaderController(fakes);

    await expect(controller.initialize()).rejects.toThrow('Temporary storage failure');
    await expect(controller.initialize()).resolves.toMatchObject({ handoff: { title: 'Handoff.md' } });
    expect(fakes.handoffRepository.take).toHaveBeenCalledOnce();
  });

  it('commits the active source and session before optional history can fail or hang', async () => {
    const fakes = dependencies();
    fakes.documentService = new DocumentService();
    const first = documentSource('First');
    const second = documentSource('Second', true);
    await fakes.documentService.open(first);
    vi.mocked(fakes.documentSourceFactory.createRemote).mockReturnValue(second);
    vi.mocked(fakes.recentRepository.put).mockImplementation(() => new Promise(() => undefined));
    const controller = new ReaderController(fakes);
    const onOpened = vi.fn(() => {
      expect(controller.resolveLink('#section')).toEqual({ type: 'fragment', fragment: 'Second' });
      expect(fakes.recentRepository.put).not.toHaveBeenCalled();
    });

    await expect(
      controller.openDocument({ kind: 'remote', url: 'https://example.com/Second.md' }, { onOpened }),
    ).resolves.toBeUndefined();
    expect(onOpened).toHaveBeenCalledWith(expect.objectContaining({ kind: 'remote', title: 'Second' }));
    expect(first.dispose).toHaveBeenCalledOnce();
    expect(fakes.recentRepository.put).toHaveBeenCalledOnce();

    vi.mocked(fakes.recentRepository.put).mockRejectedValue(new Error('Storage unavailable'));
    vi.mocked(fakes.documentSourceFactory.createRemote).mockReturnValue(documentSource('Third', true));
    await expect(
      controller.openDocument({ kind: 'remote', url: 'https://example.com/Third.md' }, { onOpened: vi.fn() }),
    ).resolves.toBeUndefined();
  });

  it('keeps the old source when a candidate snapshot cannot produce a session', async () => {
    const fakes = dependencies();
    fakes.documentService = new DocumentService();
    const first = documentSource('First');
    const invalid = documentSource('Invalid');
    await fakes.documentService.open(first);
    vi.mocked(fakes.documentSourceFactory.createRemote).mockReturnValue(invalid);
    const controller = new ReaderController(fakes);
    const onOpened = vi.fn();

    await expect(
      controller.openDocument({ kind: 'remote', url: 'https://example.com/Invalid.md' }, { onOpened }),
    ).rejects.toThrow('refresh state');
    expect(onOpened).not.toHaveBeenCalled();
    expect(first.dispose).not.toHaveBeenCalled();
    expect(invalid.dispose).toHaveBeenCalledOnce();
    expect(controller.resolveLink('old')).toEqual({ type: 'fragment', fragment: 'First' });
  });

  it('does not replace a newer storage subscription snapshot with an old optional write result', async () => {
    const fakes = dependencies();
    fakes.documentService = new DocumentService();
    vi.mocked(fakes.documentSourceFactory.createRemote).mockReturnValue(documentSource('Opened', true));
    let publish: ((items: RecentItem[]) => void) | undefined;
    fakes.recentRepository.subscribe = (listener) => {
      publish = listener;
      return () => {
        publish = undefined;
      };
    };
    let complete: ((items: RecentItem[]) => void) | undefined;
    vi.mocked(fakes.recentRepository.put).mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const controller = new ReaderController(fakes);
    const onRecent = vi.fn();
    const onStorage = vi.fn();
    const unsubscribe = controller.subscribeRecent(onStorage);
    await controller.openDocument(
      { kind: 'remote', url: 'https://example.com/Opened.md' },
      { onOpened: vi.fn(), onRecent },
    );

    const latest: RecentItem[] = [
      { id: 'latest', title: 'Newer tab', kind: 'remote', url: 'https://example.com/Newer.md', openedAt: 2 },
    ];
    publish?.(latest);
    complete?.([]);
    await Promise.resolve();
    await Promise.resolve();

    expect(onStorage).toHaveBeenCalledWith(latest);
    expect(onRecent).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('plans permission recovery without prompting outside a user action', async () => {
    const fakes = dependencies();
    const controller = new ReaderController(fakes);
    vi.mocked(fakes.permissionGateway.hasRemoteOrigin).mockResolvedValue(false);

    await expect(
      controller.resolveNavigation({ document: { kind: 'remote', url: 'https://example.com/private.md' } }),
    ).resolves.toEqual({ kind: 'permission-required', restoreKind: 'remote' });
    expect(fakes.permissionGateway.requestRemoteOrigin).not.toHaveBeenCalled();
    expect(fakes.permissionGateway.requestRead).not.toHaveBeenCalled();
  });

  it('removes imported documents when navigation discards their forward branch', async () => {
    const fakes = dependencies();
    let entry: BrowserHistoryEntry = { index: 0, maxIndex: 0 };
    let traverse: ((entry: BrowserHistoryEntry) => void) | undefined;
    fakes.navigationController = new NavigationController({
      current: () => entry,
      replace: (next) => {
        entry = next;
      },
      push: (next) => {
        entry = next;
      },
      back() {},
      forward() {},
      subscribe: (listener) => {
        traverse = listener;
        return () => {
          traverse = undefined;
        };
      },
    });
    fakes.documentService = new DocumentService();
    fakes.importedDocumentRegistry = new MemoryImportedDocumentRegistry();
    vi.mocked(fakes.documentSourceFactory.createImported).mockImplementation((document) =>
      documentSource(document.title),
    );
    const controller = new ReaderController(fakes);
    await controller.openDocument(
      { kind: 'imported', document: { title: 'A', markdown: 'A' }, sessionId: 'a' },
      { intent: 'replace', onOpened: vi.fn() },
    );
    await controller.openDocument(
      { kind: 'imported', document: { title: 'B', markdown: 'B' }, sessionId: 'b' },
      { onOpened: vi.fn() },
    );
    entry = { target: { document: { kind: 'imported', sessionId: 'a' } }, index: 0, maxIndex: 1 };
    traverse?.(entry);
    await controller.openDocument(
      { kind: 'imported', document: { title: 'C', markdown: 'C' }, sessionId: 'c' },
      { onOpened: vi.fn() },
    );

    expect(controller.getImported('a')).toBeDefined();
    expect(controller.getImported('b')).toBeUndefined();
    expect(controller.getImported('c')).toBeDefined();
  });

  it('routes persistence and navigation through replaceable ports', async () => {
    const fakes = dependencies();
    const controller = new ReaderController(fakes);
    const target = { document: { kind: 'remote' as const, url: 'https://example.com/README.md' } };

    await controller.saveSettings({ ...defaultSettings, theme: 'dark' });
    controller.push(target);

    expect(fakes.settingsRepository.save).toHaveBeenCalledWith({ ...defaultSettings, theme: 'dark' });
    expect(fakes.navigationController.push).toHaveBeenCalledWith(target);
  });

  it('forwards the navigation signal through every document source', async () => {
    const fakes = dependencies();
    const controller = new ReaderController(fakes);
    const signal = new AbortController().signal;
    const importedSource = {} as DocumentSource;
    const localSource = {} as DocumentSource;
    const workspaceSource = {} as DocumentSource;
    const remoteSource = {} as DocumentSource;
    const fileHandle = { name: 'README.md' } as FileSystemFileHandle;
    const file = {
      id: 'file',
      name: 'README.md',
      path: 'README.md',
      depth: 0,
      handle: fileHandle,
    };
    const workspace = {
      id: 'workspace',
      name: 'Workspace',
      files: [file],
      tree: [],
      handle: {} as FileSystemDirectoryHandle,
    };
    const preparedSnapshot = (source: DocumentSource): DocumentSnapshot => {
      if (source === remoteSource) {
        return {
          identity: { sourceKind: 'remote', stableId: 'https://example.com/README.md', displayName: 'README.md' },
          title: 'README.md',
          markdown: '# Remote',
          format: 'markdown',
          metadata: { sourceUrl: 'https://example.com/README.md' },
          remoteState: { url: 'https://example.com/README.md' },
        };
      }
      return {
        identity: { sourceKind: 'imported', stableId: 'document', displayName: 'Document' },
        title: 'Document',
        markdown: '# Document',
        format: 'markdown',
        metadata: { lastModified: 1, size: 10 },
      };
    };
    vi.mocked(fakes.documentSourceFactory.createImported).mockReturnValue(importedSource);
    vi.mocked(fakes.documentSourceFactory.createLocalFile).mockReturnValue(localSource);
    vi.mocked(fakes.documentSourceFactory.createWorkspaceFile).mockReturnValue(workspaceSource);
    vi.mocked(fakes.documentSourceFactory.createRemote).mockReturnValue(remoteSource);
    vi.mocked(fakes.documentService.prepare).mockImplementation(async (source) => ({
      snapshot: preparedSnapshot(source),
      commit: vi.fn(),
      dispose: vi.fn(),
    }));

    await controller.openDocument(
      { kind: 'imported', document: { title: 'Imported', markdown: '# Imported' } },
      { signal, onOpened: vi.fn() },
    );
    await controller.openDocument({ kind: 'local-file', handle: fileHandle }, { signal, onOpened: vi.fn() });
    await controller.openDocument({ kind: 'workspace-file', workspace, file }, { signal, onOpened: vi.fn() });
    await controller.openDocument(
      { kind: 'remote', url: 'https://example.com/README.md' },
      { signal, onOpened: vi.fn() },
    );

    expect(fakes.documentService.prepare).toHaveBeenNthCalledWith(1, importedSource, signal);
    expect(fakes.documentService.prepare).toHaveBeenNthCalledWith(2, localSource, signal);
    expect(fakes.documentService.prepare).toHaveBeenNthCalledWith(3, workspaceSource, signal);
    expect(fakes.documentService.prepare).toHaveBeenNthCalledWith(4, remoteSource, signal);
  });

  it('does not register an imported document after its navigation was cancelled', async () => {
    const fakes = dependencies();
    const controller = new ReaderController(fakes);
    const operation = new AbortController();
    const reason = new DOMException('Superseded', 'AbortError');
    const commit = vi.fn();
    const dispose = vi.fn();
    vi.mocked(fakes.documentSourceFactory.createImported).mockReturnValue({} as DocumentSource);
    vi.mocked(fakes.documentService.prepare).mockImplementation(async () => {
      operation.abort(reason);
      return {
        snapshot: {
          identity: { sourceKind: 'imported', stableId: 'document', displayName: 'Document' },
          title: 'Document',
          markdown: '# Document',
          format: 'markdown',
          metadata: {},
        },
        commit,
        dispose,
      };
    });

    await expect(
      controller.openDocument(
        { kind: 'imported', document: { title: 'Imported', markdown: '# Imported' } },
        { signal: operation.signal, onOpened: vi.fn() },
      ),
    ).rejects.toBe(reason);
    expect(commit).not.toHaveBeenCalled();
    expect(dispose).toHaveBeenCalledOnce();
    expect(fakes.importedDocumentRegistry.put).not.toHaveBeenCalled();
  });
});
