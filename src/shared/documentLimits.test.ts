import { describe, expect, it } from 'vitest';
import { assertDocumentSize, assertDocumentTextSize, MAX_DOCUMENT_BYTES } from './documentLimits';

describe('document size policy', () => {
  it('accepts the limit and measures UTF-8 bytes rather than JavaScript characters', () => {
    expect(() => assertDocumentSize(MAX_DOCUMENT_BYTES)).not.toThrow();
    expect(() => assertDocumentSize(MAX_DOCUMENT_BYTES + 1)).toThrow('5 MB');
    expect(() => assertDocumentSize(Number.NaN)).toThrow('5 MB');
    expect(() => assertDocumentTextSize('文'.repeat(Math.ceil(MAX_DOCUMENT_BYTES / 3)))).toThrow('5 MB');
  });
});
