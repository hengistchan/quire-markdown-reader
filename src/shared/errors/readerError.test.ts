import { describe, expect, it } from 'vitest';
import { RemoteDocumentError } from './remoteDocumentError';
import { readerErrorMessage, toReaderError, type ReaderErrorCode } from './readerError';
import { DocumentSizeError } from '../documentLimits';
import { loadTranslator } from '../i18n';

describe('toReaderError', () => {
  it('maps infrastructure errors into stable reader error codes', () => {
    expect(toReaderError(new RemoteDocumentError('timeout'), 'storage-failed')).toMatchObject({
      code: 'remote-timeout',
      retryable: true,
    });
    expect(toReaderError(new RemoteDocumentError('http-error', 503), 'storage-failed')).toMatchObject({
      code: 'remote-http-error',
      details: { status: 503 },
      retryable: true,
    });
    expect(toReaderError(new Error('database'), 'storage-failed')).toMatchObject({
      code: 'storage-failed',
      retryable: true,
    });
  });

  it.each([
    ['invalid-url', 'invalid-url', false],
    ['too-large', 'remote-too-large', false],
    ['unsupported-content-type', 'remote-unsupported-type', false],
    ['timeout', 'remote-timeout', true],
    ['network-error', 'remote-network-error', true],
    ['cancelled', 'remote-network-error', true],
  ] as const)('preserves remote error meaning and recovery for %s', (source, code, retryable) => {
    const cause = new RemoteDocumentError(source);
    expect(toReaderError(cause, 'file-read-failed')).toEqual({ code, cause, retryable });
  });

  it('reports a local size limit without suggesting a retry and retains an unknown HTTP status', () => {
    const cause = new DocumentSizeError();
    expect(toReaderError(cause, 'file-read-failed')).toEqual({ code: 'document-too-large', cause, retryable: false });
    expect(toReaderError(new RemoteDocumentError('http-error'), 'storage-failed').details).toEqual({ status: 0 });
  });

  it.each(['en', 'zh-CN'] as const)('provides localized feedback for all reader failures in %s', async (locale) => {
    const codes: ReaderErrorCode[] = [
      'invalid-url',
      'permission-denied',
      'permission-required',
      'imported-unavailable',
      'file-type-invalid',
      'file-read-failed',
      'document-too-large',
      'folder-unsupported',
      'workspace-read-failed',
      'workspace-empty',
      'workspace-scan-limit',
      'linked-file-missing',
      'remote-timeout',
      'remote-too-large',
      'remote-unsupported-type',
      'remote-network-error',
      'resource-unavailable',
      'storage-failed',
    ];
    const t = await loadTranslator(locale);
    const messages = codes.map((code) => readerErrorMessage({ code, retryable: false }, t));
    for (const message of messages) {
      expect(message.length).toBeGreaterThan(4);
      expect(message).not.toContain('undefined');
      if (locale === 'zh-CN') expect(message).toMatch(/\p{Script=Han}/u);
    }
    expect(new Set(messages).size).toBe(codes.length - 1);
    expect(readerErrorMessage({ code: 'remote-http-error', details: { status: 503 }, retryable: true }, t)).toContain(
      '503',
    );
    expect(readerErrorMessage({ code: 'remote-http-error', retryable: true }, t)).not.toContain('undefined');
  });
});
