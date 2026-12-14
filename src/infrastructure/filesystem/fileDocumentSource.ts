import type {
  DocumentIdentity,
  DocumentRefreshResult,
  DocumentSnapshot,
  DocumentSource,
  LinkResolution,
} from '../../application/documents/documentSource';
import type { ResolvedAsset } from '../../application/documents/documentResource';
import { getWorkspaceFileHandle, readWorkspaceFileSnapshot } from '../../core/files';
import { isMarkdownLink, isRelativeUrl, isRemoteUrl, linkFragment, resolveWorkspacePath } from '../../core/paths';
import type { WorkspaceFile, WorkspaceSnapshot } from '../../shared/types';
import { assertDocumentSize } from '../../shared/documentLimits';

interface CachedAsset {
  url: string;
  lastModified: number;
  size: number;
}

interface AssetRequest {
  promise: Promise<ResolvedAsset>;
  consumers: Set<symbol>;
}

function assertNotCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('The document load was cancelled.', 'AbortError');
}

function externalLink(href: string): LinkResolution {
  if (href.startsWith('#')) return { type: 'fragment', fragment: linkFragment(href) ?? '' };
  if (isRemoteUrl(href)) {
    return isMarkdownLink(href)
      ? { type: 'remote-document', url: href, fragment: linkFragment(href) }
      : { type: 'external', url: href };
  }
  return { type: 'invalid' };
}

export class FileDocumentSource implements DocumentSource {
  readonly identity: DocumentIdentity;
  private readonly assets = new Map<string, CachedAsset>();
  private readonly assetRequests = new Map<string, AssetRequest>();
  private retainedPaths?: ReadonlySet<string>;
  private disposed = false;

  constructor(
    private readonly file: WorkspaceFile,
    private readonly workspace?: WorkspaceSnapshot,
  ) {
    this.identity = {
      sourceKind: workspace ? 'workspace-file' : 'local-file',
      stableId: workspace ? `${workspace.id ?? workspace.name}:${file.path}` : file.id,
      displayName: file.name,
    };
  }

  async load(signal?: AbortSignal): Promise<DocumentSnapshot> {
    assertNotCancelled(signal);
    const snapshot = await readWorkspaceFileSnapshot(this.file);
    assertNotCancelled(signal);
    return this.snapshot(snapshot.markdown, snapshot.lastModified, snapshot.size);
  }

  async refresh(previous: DocumentSnapshot, signal?: AbortSignal): Promise<DocumentRefreshResult> {
    assertNotCancelled(signal);
    const nextFile = await this.file.handle.getFile();
    assertNotCancelled(signal);
    assertDocumentSize(nextFile.size);
    if (nextFile.lastModified === previous.metadata.lastModified && nextFile.size === previous.metadata.size) {
      return { changed: false, snapshot: previous };
    }
    const markdown = await nextFile.text();
    assertNotCancelled(signal);
    return { changed: true, snapshot: this.snapshot(markdown, nextFile.lastModified, nextFile.size) };
  }

  async resolveAsset(href: string, signal?: AbortSignal): Promise<ResolvedAsset> {
    assertNotCancelled(signal);
    if (this.disposed) return { type: 'unavailable', reason: 'disposed' };
    if (!isRelativeUrl(href)) return { type: 'unavailable', reason: 'unsupported' };
    if (!this.workspace) return { type: 'unavailable', reason: 'workspace-required' };
    const path = resolveWorkspacePath(this.file.path, href);
    if (!path) return { type: 'unavailable', reason: 'invalid-path' };
    let request = this.assetRequests.get(path);
    if (!request) {
      const consumers = new Set<symbol>();
      request = {
        consumers,
        promise: this.loadAsset(path, () => consumers.size > 0),
      };
      this.assetRequests.set(path, request);
      const completed = request;
      const release = () => {
        if (this.assetRequests.get(path) === completed) this.assetRequests.delete(path);
      };
      void request.promise.then(release, release);
    }
    const activeRequest = request;
    const consumer = Symbol();
    activeRequest.consumers.add(consumer);
    const cancel = () => activeRequest.consumers.delete(consumer);
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      const result = await activeRequest.promise;
      assertNotCancelled(signal);
      return result;
    } finally {
      signal?.removeEventListener('abort', cancel);
      activeRequest.consumers.delete(consumer);
    }
  }

  private async loadAsset(path: string, hasConsumers: () => boolean): Promise<ResolvedAsset> {
    if (!this.workspace || this.disposed) return { type: 'unavailable', reason: 'disposed' };
    try {
      const handle = await getWorkspaceFileHandle(this.workspace.handle, path);
      const file = await handle.getFile();
      if (this.disposed) return { type: 'unavailable', reason: 'disposed' };
      if (!hasConsumers() || (this.retainedPaths && !this.retainedPaths.has(path))) {
        return { type: 'unavailable', reason: 'cancelled' };
      }
      const cached = this.assets.get(path);
      if (cached && cached.lastModified === file.lastModified && cached.size === file.size) {
        return { type: 'object-url', url: cached.url, disposable: true };
      }
      const url = URL.createObjectURL(file);
      if (cached) URL.revokeObjectURL(cached.url);
      this.assets.delete(path);
      this.assets.set(path, { url, lastModified: file.lastModified, size: file.size });
      return { type: 'object-url', url, disposable: true };
    } catch {
      return { type: 'unavailable', reason: 'not-found' };
    }
  }

  resolveLink(href: string): LinkResolution {
    if (!this.workspace || !isRelativeUrl(href)) return externalLink(href);
    if (!isMarkdownLink(href)) return { type: 'invalid' };
    const path = resolveWorkspacePath(this.file.path, href);
    return path ? { type: 'workspace-document', path, fragment: linkFragment(href) } : { type: 'invalid' };
  }

  retainAssets(hrefs: readonly string[]): void {
    const retained = new Set(hrefs.map((href) => resolveWorkspacePath(this.file.path, href)));
    this.retainedPaths = new Set([...retained].filter((path): path is string => Boolean(path)));
    for (const [path, asset] of this.assets) {
      if (retained.has(path)) continue;
      URL.revokeObjectURL(asset.url);
      this.assets.delete(path);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const { url } of this.assets.values()) URL.revokeObjectURL(url);
    this.assets.clear();
    this.assetRequests.clear();
  }

  private snapshot(markdown: string, lastModified: number, size: number): DocumentSnapshot {
    return {
      identity: this.identity,
      title: this.file.name,
      markdown,
      format: 'markdown',
      metadata: { lastModified, size },
    };
  }
}
