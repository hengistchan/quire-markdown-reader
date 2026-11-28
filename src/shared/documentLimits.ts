export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
export const LARGE_DOCUMENT_BYTES = 1024 * 1024;

export class DocumentSizeError extends Error {
  constructor() {
    super('Documents must be 5 MB or smaller.');
    this.name = 'DocumentSizeError';
  }
}

export function assertDocumentSize(bytes: number): void {
  if (!Number.isFinite(bytes) || bytes < 0 || bytes > MAX_DOCUMENT_BYTES) throw new DocumentSizeError();
}

export function assertDocumentTextSize(text: string): void {
  assertDocumentSize(new Blob([text]).size);
}
