import type {
  DocumentRefreshResult,
  DocumentSource,
  DocumentSourceFactory,
  LinkResolution,
} from '../documents/documentSource';
import type { ResolvedAsset } from '../documents/documentResource';
import type { DocumentService } from '../documents/documentService';
import type { ImportedDocumentRegistry } from '../documents/importedDocumentRegistry';
import type { NavigationTarget } from '../../domain/navigation/navigationTarget';
import type {
  NavigationController,
  NavigationIntent,
  NavigationListener,
  NavigationSnapshot,
} from '../navigation/navigationController';
import type { PersistedFileHandle, PersistedWorkspaceHandle } from '../ports/handleRepository';
import type { HandleRepository } from '../ports/handleRepository';
import type { HandoffRepository } from '../ports/handoffRepository';
import type { RecentItem, RecentItemInput, RecentRepository } from '../ports/recentRepository';
import type { RecentResource, RecentResourceInput } from '../ports/recentResourceRepository';
import type { RecentResourceService } from '../recent/recentResourceService';
import type { SettingsRepository } from '../ports/settingsRepository';
import type { PermissionGateway } from '../ports/permissionGateway';
import type { WorkspaceGateway } from '../ports/workspaceGateway';
import type { Disposable, RefreshScheduler, RefreshTask } from '../refresh/refreshScheduler';
import type { ImportedDocument, ReaderSettings, WorkspaceFile, WorkspaceSnapshot } from '../../shared/types';
import {
  createFileSession,
  createImportedSession,
  createRemoteSession,
  createWorkspaceSession,
  type DocumentSession,
} from '../../domain/documentSession';
import { normalizeRecentRemoteUrl } from '../recent/recentResourceService';
import type { ReaderErrorCode } from '../../shared/errors/readerError';

export type ReaderOpenRequest =
  | { kind: 'imported'; document: ImportedDocument; sessionId?: string }
  | { kind: 'workspace-file'; workspace: WorkspaceSnapshot; file: WorkspaceFile }
  | { kind: 'local-file'; handle: FileSystemFileHandle; fileId?: string }
  | { kind: 'remote'; url: string };

export interface ReaderOpenOptions {
  signal?: AbortSignal;
  intent?: NavigationIntent;
  fragment?: string;
  rememberResource?: boolean;
  onOpened(session: DocumentSession): void;
  onRecent?(items: RecentItem[]): void;
  onRecentResources?(items: RecentResource[]): void;
}

export type ReaderNavigationResolution =
  | { kind: 'document'; request: ReaderOpenRequest }
  | { kind: 'workspace'; record: PersistedWorkspaceHandle; filePath: string }
  | {
      kind: 'permission-required';
      restoreKind: 'workspace' | 'local-file' | 'remote';
      workspace?: PersistedWorkspaceHandle;
    }
  | { kind: 'unavailable'; code: ReaderErrorCode };

export interface ReaderInitialization {
  settings: ReaderSettings;
  handoff?: ImportedDocument;
  recent: RecentItem[];
  recentResources: RecentResource[];
}

export interface ReaderControllerDependencies {
  documentSourceFactory: DocumentSourceFactory;
  documentService: DocumentService;
  importedDocumentRegistry: ImportedDocumentRegistry;
  settingsRepository: SettingsRepository;
  recentRepository: RecentRepository;
  recentResourceService: RecentResourceService;
  handleRepository: HandleRepository;
  handoffRepository: HandoffRepository;
  navigationController: NavigationController;
  refreshScheduler: RefreshScheduler;
  permissionGateway: PermissionGateway;
  initialHandoffId?: string;
  workspaceGateway: WorkspaceGateway;
}

export class ReaderController {
  private initialization?: Promise<ReaderInitialization>;
  private handoff?: Promise<ImportedDocument | undefined>;
  private recentRevision = 0;
  private recentResourcesRevision = 0;
  constructor(private readonly dependencies: ReaderControllerDependencies) {}

  initialize(): Promise<ReaderInitialization> {
    // Handoffs are consumed once by their repository. Share the result across
    // cancelled effect runs so a StrictMode restart cannot lose the document.
    this.initialization ??= this.loadInitialization().catch((error: unknown) => {
      this.initialization = undefined;
      throw error;
    });
    return this.initialization;
  }

  private async loadInitialization(): Promise<ReaderInitialization> {
    this.handoff ??= (
      this.dependencies.initialHandoffId
        ? this.dependencies.handoffRepository.take(this.dependencies.initialHandoffId)
        : Promise.resolve(undefined)
    ).catch((error: unknown) => {
      this.handoff = undefined;
      throw error;
    });
    const [settings, handoff, recent, recentResources] = await Promise.all([
      this.dependencies.settingsRepository.load(),
      this.handoff,
      this.dependencies.recentRepository.list(),
      this.dependencies.recentResourceService.list(),
    ]);
    return { settings, handoff, recent, recentResources };
  }

  async openDocument(request: ReaderOpenRequest, options: ReaderOpenOptions): Promise<void> {
    const { signal, fragment, intent = 'push' } = options;
    signal?.throwIfAborted();
    let source: DocumentSource;
    let file: WorkspaceFile | undefined;
    let fileId: string | undefined;
    switch (request.kind) {
      case 'imported':
        source = this.dependencies.documentSourceFactory.createImported(request.document);
        break;
      case 'workspace-file':
        source = this.dependencies.documentSourceFactory.createWorkspaceFile(request.workspace, request.file);
        break;
      case 'local-file':
        fileId = await this.dependencies.handleRepository.saveFile(request.handle, request.fileId);
        signal?.throwIfAborted();
        file = {
          id: `file:${fileId}`,
          name: request.handle.name,
          path: request.handle.name,
          depth: 0,
          handle: request.handle,
        };
        source = this.dependencies.documentSourceFactory.createLocalFile(file);
        break;
      case 'remote':
        source = this.dependencies.documentSourceFactory.createRemote(request.url);
        break;
    }
    const prepared = await this.dependencies.documentService.prepare(source, signal);
    try {
      signal?.throwIfAborted();
      const snapshot = prepared.snapshot;
      let session: DocumentSession;
      let target: NavigationTarget | undefined;
      let recent: RecentItemInput | undefined;
      let resource: RecentResourceInput | undefined;
      if (request.kind === 'imported') {
        session = createImportedSession(request.document);
      } else if (request.kind === 'remote') {
        if (!snapshot.remoteState) throw new Error('A remote document snapshot requires refresh state.');
        const url = normalizeRecentRemoteUrl(snapshot.remoteState.url);
        session = createRemoteSession(
          { title: snapshot.title, markdown: snapshot.markdown, sourceUrl: snapshot.metadata.sourceUrl },
          { ...snapshot.remoteState, url },
        );
        target = { document: { kind: 'remote', url }, fragment };
        recent = { id: `remote:${url}`, title: snapshot.title, kind: 'remote', url };
        resource = { ...recent };
      } else {
        const { lastModified, size } = snapshot.metadata;
        if (lastModified === undefined || size === undefined) {
          throw new Error('A local file snapshot requires modification metadata.');
        }
        if (request.kind === 'workspace-file') {
          session = createWorkspaceSession(request.workspace, request.file, snapshot.markdown, lastModified, size);
          if (request.workspace.id) {
            const workspaceId = request.workspace.id;
            target = { document: { kind: 'workspace-file', workspaceId, filePath: request.file.path }, fragment };
            recent = {
              id: `workspace-file:${workspaceId}:${request.file.path}`,
              title: request.file.name,
              kind: 'workspace-file',
              workspaceId,
              filePath: request.file.path,
            };
          }
        } else {
          if (!file || !fileId) throw new Error('A persisted file is required.');
          session = createFileSession(file, snapshot.markdown, lastModified, size);
          target = { document: { kind: 'local-file', fileId }, fragment };
          recent = { id: `local-file:${fileId}`, title: file.name, kind: 'local-file', fileId };
          resource = { ...recent };
        }
      }
      // No asynchronous work separates source activation from its UI/session
      // commit. Validation and cancellation leave the previous source intact.
      prepared.commit();
      if (request.kind === 'imported') {
        const sessionId = this.dependencies.importedDocumentRegistry.put(request.document, request.sessionId);
        target = { document: { kind: 'imported', sessionId }, fragment };
      }
      options.onOpened(session);
      if (target && intent !== 'traverse') this[intent](target);

      // Reading history and Recent Resources are conveniences. They neither
      // gate a successful open nor prolong its loading indicator.
      if (recent) {
        const revision = this.recentRevision;
        void Promise.resolve()
          .then(() => this.rememberRecent(recent!))
          .then((items) => {
            if (!signal?.aborted && revision === this.recentRevision) options.onRecent?.(items);
          })
          .catch(() => undefined);
      }
      if (options.rememberResource && resource) {
        const revision = this.recentResourcesRevision;
        void Promise.resolve()
          .then(() => this.rememberRecentResource(resource!))
          .then((items) => {
            if (!signal?.aborted && revision === this.recentResourcesRevision) options.onRecentResources?.(items);
          })
          .catch(() => undefined);
      }
      if (request.kind === 'workspace-file' && request.workspace.id) {
        const revision = this.recentResourcesRevision;
        void Promise.resolve()
          .then(() => this.updateRecentWorkspaceDocument(request.workspace.id!, request.file.path))
          .then((items) => {
            if (!signal?.aborted && revision === this.recentResourcesRevision) options.onRecentResources?.(items);
          })
          .catch(() => undefined);
      }
    } finally {
      prepared.dispose();
    }
  }

  async resolveNavigation(
    target: NavigationTarget,
    workspace?: WorkspaceSnapshot,
    signal?: AbortSignal,
  ): Promise<ReaderNavigationResolution> {
    signal?.throwIfAborted();
    const reference = target.document;
    if (reference.kind === 'workspace-file') {
      if (workspace?.id === reference.workspaceId) {
        const file = workspace.files.find((candidate) => candidate.path === reference.filePath);
        if (file) return { kind: 'document', request: { kind: 'workspace-file', workspace, file } };
      }
      const record = await this.getWorkspace(reference.workspaceId);
      signal?.throwIfAborted();
      if (!record) return { kind: 'unavailable', code: 'workspace-read-failed' };
      const permission = await this.queryRead(record.handle);
      signal?.throwIfAborted();
      return permission === 'granted'
        ? { kind: 'workspace', record, filePath: reference.filePath }
        : { kind: 'permission-required', restoreKind: 'workspace', workspace: record };
    }
    if (reference.kind === 'local-file') {
      const record = await this.getFile(reference.fileId);
      signal?.throwIfAborted();
      if (!record) return { kind: 'unavailable', code: 'file-read-failed' };
      const permission = await this.queryRead(record.handle);
      signal?.throwIfAborted();
      return permission === 'granted'
        ? { kind: 'document', request: { kind: 'local-file', handle: record.handle, fileId: record.id } }
        : { kind: 'permission-required', restoreKind: 'local-file' };
    }
    if (reference.kind === 'remote') {
      const granted = await this.hasRemoteOrigin(reference.url);
      signal?.throwIfAborted();
      return granted
        ? { kind: 'document', request: { kind: 'remote', url: reference.url } }
        : { kind: 'permission-required', restoreKind: 'remote' };
    }
    const document = this.getImported(reference.sessionId);
    return document
      ? { kind: 'document', request: { kind: 'imported', document, sessionId: reference.sessionId } }
      : { kind: 'unavailable', code: 'imported-unavailable' };
  }

  closeDocument(): void {
    this.dependencies.documentService.dispose();
  }

  saveSettings(settings: ReaderSettings): Promise<void> {
    return this.dependencies.settingsRepository.save(settings);
  }

  rememberRecent(item: RecentItemInput): Promise<RecentItem[]> {
    return this.dependencies.recentRepository.put(item);
  }

  subscribeRecent(listener: (items: RecentItem[]) => void): () => void {
    return (
      this.dependencies.recentRepository.subscribe?.((items) => {
        this.recentRevision += 1;
        listener(items);
      }) ?? (() => undefined)
    );
  }

  subscribeRecentResources(listener: (items: RecentResource[]) => void): () => void {
    return this.dependencies.recentResourceService.subscribe((items) => {
      this.recentResourcesRevision += 1;
      listener(items);
    });
  }

  updateRecentPosition(id: string, position: number, headingId?: string): Promise<RecentItem[]> {
    return this.dependencies.recentRepository.updatePosition(id, position, headingId);
  }

  rememberRecentResource(resource: RecentResourceInput): Promise<RecentResource[]> {
    return this.dependencies.recentResourceService.remember(resource);
  }

  removeRecentResource(id: string): Promise<RecentResource[]> {
    return this.dependencies.recentResourceService.remove(id);
  }

  updateRecentWorkspaceDocument(workspaceId: string, filePath: string): Promise<RecentResource[]> {
    return this.dependencies.recentResourceService.updateWorkspaceDocument(workspaceId, filePath);
  }

  saveWorkspace(handle: FileSystemDirectoryHandle, id?: string): Promise<string> {
    return this.dependencies.handleRepository.saveWorkspace(handle, id);
  }

  setActiveWorkspace(id: string): Promise<void> {
    return this.dependencies.handleRepository.setActiveWorkspace(id);
  }

  saveFile(handle: FileSystemFileHandle, id?: string): Promise<string> {
    return this.dependencies.handleRepository.saveFile(handle, id);
  }

  getWorkspace(id: string): Promise<PersistedWorkspaceHandle | undefined> {
    return this.dependencies.handleRepository.getWorkspace(id);
  }

  getActiveWorkspace(): Promise<PersistedWorkspaceHandle | undefined> {
    return this.dependencies.handleRepository.getActiveWorkspace();
  }

  getFile(id: string): Promise<PersistedFileHandle | undefined> {
    return this.dependencies.handleRepository.getFile(id);
  }

  requestRemoteOrigin(url: string): Promise<boolean> {
    return this.dependencies.permissionGateway.requestRemoteOrigin(url);
  }

  hasRemoteOrigin(url: string): Promise<boolean> {
    return this.dependencies.permissionGateway.hasRemoteOrigin(url);
  }

  queryRead(handle: FileSystemHandle): Promise<PermissionState> {
    return this.dependencies.permissionGateway.queryRead(handle);
  }

  requestRead(handle: FileSystemHandle): Promise<PermissionState> {
    return this.dependencies.permissionGateway.requestRead(handle);
  }

  scanWorkspace(handle: FileSystemDirectoryHandle, signal?: AbortSignal, workspaceId?: string) {
    return this.dependencies.workspaceGateway.scan(handle, { signal, workspaceId });
  }

  createTransientWorkspace(files: Iterable<File>): FileSystemDirectoryHandle | undefined {
    return this.dependencies.workspaceGateway.createTransient(files);
  }

  getImported(sessionId: string): ImportedDocument | undefined {
    return this.dependencies.importedDocumentRegistry.get(sessionId);
  }

  refresh(signal?: AbortSignal): Promise<DocumentRefreshResult | undefined> {
    return this.dependencies.documentService.refresh(signal);
  }

  resolveAsset(href: string, signal?: AbortSignal): Promise<ResolvedAsset> {
    return this.dependencies.documentService.resolveAsset(href, signal);
  }

  resolveLink(href: string): LinkResolution {
    return this.dependencies.documentService.resolveLink(href);
  }

  retainAssets(hrefs: readonly string[]): void {
    this.dependencies.documentService.retainAssets(hrefs);
  }

  start(): void;
  start(task: RefreshTask): Disposable;
  start(task?: RefreshTask): Disposable | void {
    if (task) return this.dependencies.refreshScheduler.start(task);
    this.dependencies.navigationController.start();
  }

  push(target: NavigationTarget): void {
    this.dependencies.navigationController.push(target);
    this.dependencies.importedDocumentRegistry.retain(this.dependencies.navigationController.importedSessionIds());
  }
  replace(target: NavigationTarget): void {
    this.dependencies.navigationController.replace(target);
    this.dependencies.importedDocumentRegistry.retain(this.dependencies.navigationController.importedSessionIds());
  }
  current(): NavigationSnapshot {
    return this.dependencies.navigationController.current();
  }
  pushFragment(fragment?: string): void {
    this.dependencies.navigationController.pushFragment(fragment);
    this.dependencies.importedDocumentRegistry.retain(this.dependencies.navigationController.importedSessionIds());
  }
  back(): void {
    this.dependencies.navigationController.back();
  }
  forward(): void {
    this.dependencies.navigationController.forward();
  }
  subscribe(listener: NavigationListener): () => void {
    return this.dependencies.navigationController.subscribe(listener);
  }

  dispose(): void {
    this.dependencies.navigationController.dispose();
    this.dependencies.documentService.dispose();
    this.dependencies.importedDocumentRegistry.clear();
  }
}
