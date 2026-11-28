import type { ImportedDocument } from '../../shared/types';

export interface ImportedDocumentRegistry {
  put(document: ImportedDocument, sessionId?: string): string;
  get(sessionId: string): ImportedDocument | undefined;
  remove(sessionId: string): void;
  retain(sessionIds: ReadonlySet<string>): void;
  clear(): void;
}

function createSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export class MemoryImportedDocumentRegistry implements ImportedDocumentRegistry {
  private readonly documents = new Map<string, ImportedDocument>();
  private readonly sizes = new Map<string, number>();
  private bytes = 0;

  constructor(
    private readonly maxEntries = 30,
    private readonly maxBytes = 32 * 1024 * 1024,
  ) {}

  put(document: ImportedDocument, sessionId = createSessionId()): string {
    this.remove(sessionId);
    this.documents.set(sessionId, document);
    const bytes = new Blob([document.markdown, document.title, document.sourceUrl ?? '']).size;
    this.sizes.set(sessionId, bytes);
    this.bytes += bytes;
    // Keep the active import even when a single document exceeds the budget.
    while (this.documents.size > 1 && (this.documents.size > this.maxEntries || this.bytes > this.maxBytes)) {
      const oldest = this.documents.keys().next().value;
      if (oldest === undefined) break;
      this.remove(oldest);
    }
    return sessionId;
  }

  get(sessionId: string): ImportedDocument | undefined {
    const document = this.documents.get(sessionId);
    if (document) {
      this.documents.delete(sessionId);
      this.documents.set(sessionId, document);
    }
    return document;
  }

  remove(sessionId: string): void {
    this.bytes -= this.sizes.get(sessionId) ?? 0;
    this.sizes.delete(sessionId);
    this.documents.delete(sessionId);
  }

  retain(sessionIds: ReadonlySet<string>): void {
    for (const id of this.documents.keys()) if (!sessionIds.has(id)) this.remove(id);
  }

  clear(): void {
    this.documents.clear();
    this.sizes.clear();
    this.bytes = 0;
  }
}
