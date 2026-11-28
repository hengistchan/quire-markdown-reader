import type { RecentResource, RecentResourceInput, RecentResourceRepository } from '../ports/recentResourceRepository';

export function normalizeRecentRemoteUrl(value: string): string {
  const url = new URL(value);
  url.hash = '';
  return url.href;
}

/**
 * Keeps Recent Resources optional: persistence failures must never prevent a
 * document that already opened successfully from becoming the active document.
 */
export class RecentResourceService {
  private snapshot: RecentResource[] = [];
  private revision = 0;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(private readonly repository: RecentResourceRepository) {}

  subscribe(listener: (items: RecentResource[]) => void): () => void {
    let active = true;
    const unsubscribe = this.repository.subscribe?.((items) => {
      if (!active) return;
      this.revision += 1;
      this.snapshot = items;
      listener(items);
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }

  private run(operation: () => Promise<RecentResource[]>): Promise<RecentResource[]> {
    // A delayed read must not overwrite a later successful mutation, including
    // repositories that do not emit storage events. Events from another tab
    // remain authoritative while an operation is in flight.
    const next = this.pending.then(async () => {
      const started = this.revision;
      try {
        const items = await operation();
        if (started === this.revision) this.snapshot = items;
      } catch {
        // Optional persistence failures preserve the last good snapshot.
      }
      return this.snapshot;
    });
    this.pending = next;
    return next;
  }

  list(): Promise<RecentResource[]> {
    return this.run(() => this.repository.list());
  }

  remember(resource: RecentResourceInput): Promise<RecentResource[]> {
    return this.run(() => this.repository.put(resource));
  }

  remove(id: string): Promise<RecentResource[]> {
    return this.run(() => this.repository.remove(id));
  }

  updateWorkspaceDocument(workspaceId: string, filePath: string): Promise<RecentResource[]> {
    return this.run(() => this.repository.updateWorkspaceDocument(workspaceId, filePath));
  }
}
