import type { DocumentRefreshResult, DocumentSnapshot, DocumentSource, LinkResolution } from './documentSource';
import type { ResolvedAsset } from './documentResource';

export interface PreparedDocument {
  snapshot: DocumentSnapshot;
  commit(): void;
  dispose(): void;
}

interface PendingDocument {
  source: DocumentSource;
  request: AbortController;
  dispose(): void;
}

export class DocumentService {
  private currentSource?: DocumentSource;
  private currentSnapshot?: DocumentSnapshot;
  private pending?: PendingDocument;

  /** Loading a candidate never releases the document that is still displayed. */
  async prepare(source: DocumentSource, signal?: AbortSignal): Promise<PreparedDocument> {
    this.pending?.dispose();
    const request = new AbortController();
    let finished = false;
    const abort = () => {
      request.abort(signal?.reason);
      pending.dispose();
    };
    const pending: PendingDocument = {
      source,
      request,
      dispose: () => {
        if (finished) return;
        finished = true;
        request.abort();
        signal?.removeEventListener('abort', abort);
        source.dispose();
        if (this.pending === pending) this.pending = undefined;
      },
    };
    this.pending = pending;
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    try {
      request.signal.throwIfAborted();
      const snapshot = await source.load(request.signal);
      request.signal.throwIfAborted();
      return {
        snapshot,
        commit: () => {
          request.signal.throwIfAborted();
          if (finished || this.pending !== pending) {
            throw new DOMException('The document load was superseded.', 'AbortError');
          }
          finished = true;
          signal?.removeEventListener('abort', abort);
          this.pending = undefined;
          const previous = this.currentSource;
          this.currentSource = source;
          this.currentSnapshot = snapshot;
          previous?.dispose();
        },
        dispose: pending.dispose,
      };
    } catch (error) {
      pending.dispose();
      throw error;
    }
  }

  async open(source: DocumentSource, signal?: AbortSignal): Promise<DocumentSnapshot> {
    const prepared = await this.prepare(source, signal);
    try {
      prepared.commit();
      return prepared.snapshot;
    } finally {
      prepared.dispose();
    }
  }

  async refresh(signal?: AbortSignal): Promise<DocumentRefreshResult | undefined> {
    if (!this.currentSource || !this.currentSnapshot) return undefined;
    const source = this.currentSource;
    const result = await source.refresh(this.currentSnapshot, signal);
    if (signal?.aborted || this.currentSource !== source) return undefined;
    this.currentSnapshot = result.snapshot;
    return result;
  }

  resolveAsset(href: string, signal?: AbortSignal): Promise<ResolvedAsset> {
    return (
      this.currentSource?.resolveAsset(href, signal) ??
      Promise.resolve({ type: 'unavailable', reason: 'missing-source' })
    );
  }

  resolveLink(href: string): LinkResolution {
    return this.currentSource?.resolveLink(href) ?? { type: 'invalid' };
  }

  retainAssets(hrefs: readonly string[]): void {
    this.currentSource?.retainAssets?.(hrefs);
  }

  dispose(): void {
    this.pending?.dispose();
    this.currentSource?.dispose();
    this.currentSource = undefined;
    this.currentSnapshot = undefined;
  }
}
