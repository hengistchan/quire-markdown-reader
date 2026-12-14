import { describe, expect, it, vi } from 'vitest';
import { fetchRemoteMarkdown, RemoteDocumentSource, RemoteMarkdownError } from './remoteDocumentSource';

describe('fetchRemoteMarkdown', () => {
  it('loads Markdown and records validators for refresh', async () => {
    const fetcher = vi.fn(
      async () =>
        new Response('# Guide', {
          status: 200,
          headers: { etag: '"v1"', 'last-modified': 'Thu, 31 Jul 2026 10:00:00 GMT' },
        }),
    );

    const result = await fetchRemoteMarkdown('https://example.com/docs/guide.md', undefined, fetcher);

    expect(result.unchanged).toBe(false);
    expect(result.document).toMatchObject({ title: 'guide.md', markdown: '# Guide' });
    expect(result.state).toEqual({
      url: 'https://example.com/docs/guide.md',
      etag: '"v1"',
      lastModified: 'Thu, 31 Jul 2026 10:00:00 GMT',
    });
  });

  it('sends conditional headers and preserves state on 304', async () => {
    const previous = { url: 'https://example.com/readme.md', etag: '"v1"', lastModified: 'yesterday' };
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get('If-None-Match')).toBe('"v1"');
      expect(headers.get('If-Modified-Since')).toBe('yesterday');
      return new Response(null, { status: 304 });
    });

    await expect(fetchRemoteMarkdown(previous.url, previous, fetcher)).resolves.toEqual({
      state: previous,
      unchanged: true,
    });
  });

  it('reports invalid URLs, server failures, and oversized files', async () => {
    await expect(fetchRemoteMarkdown('file:///tmp/readme.md')).rejects.toMatchObject({
      name: 'RemoteDocumentError',
      code: 'invalid-url',
    } satisfies Partial<RemoteMarkdownError>);
    await expect(
      fetchRemoteMarkdown('https://example.com/missing.md', undefined, async () => new Response('', { status: 404 })),
    ).rejects.toMatchObject({
      name: 'RemoteDocumentError',
      code: 'http-error',
      status: 404,
    } satisfies Partial<RemoteMarkdownError>);
    await expect(
      fetchRemoteMarkdown(
        'https://example.com/huge.md',
        undefined,
        async () =>
          new Response('', {
            headers: { 'content-length': String(5 * 1024 * 1024 + 1) },
          }),
      ),
    ).rejects.toMatchObject({ name: 'RemoteDocumentError', code: 'too-large' } satisfies Partial<RemoteMarkdownError>);
  });

  it('stops an unknown-length response as soon as streamed bytes exceed the limit', async () => {
    const cancelled = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode('12345'));
        controller.enqueue(new TextEncoder().encode('67890'));
      },
      cancel: cancelled,
    });

    await expect(
      fetchRemoteMarkdown('https://example.com/stream.md', undefined, async () => new Response(stream), {
        maxBytes: 8,
      }),
    ).rejects.toMatchObject({ code: 'too-large' } satisfies Partial<RemoteMarkdownError>);
    expect(cancelled).toHaveBeenCalled();
  });

  it('distinguishes timeouts, caller cancellation, and network failures', async () => {
    const waitForAbort = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
        }),
    );
    await expect(
      fetchRemoteMarkdown('https://example.com/slow.md', undefined, waitForAbort, { timeoutMs: 5 }),
    ).rejects.toMatchObject({ code: 'timeout' } satisfies Partial<RemoteMarkdownError>);

    const controller = new AbortController();
    const cancelledRequest = fetchRemoteMarkdown('https://example.com/cancelled.md', undefined, waitForAbort, {
      signal: controller.signal,
    });
    controller.abort();
    await expect(cancelledRequest).rejects.toMatchObject({ code: 'cancelled' } satisfies Partial<RemoteMarkdownError>);

    await expect(
      fetchRemoteMarkdown('https://example.com/offline.md', undefined, async () => {
        throw new TypeError('Failed to fetch');
      }),
    ).rejects.toMatchObject({ code: 'network-error' } satisfies Partial<RemoteMarkdownError>);
  });

  it('rejects HTML and binary content types while allowing Markdown, plain text, and raw streams', async () => {
    await expect(
      fetchRemoteMarkdown(
        'https://example.com/login',
        undefined,
        async () =>
          new Response('<html><body>Sign in</body></html>', {
            headers: { 'content-type': 'text/html; charset=utf-8' },
          }),
      ),
    ).rejects.toMatchObject({ code: 'unsupported-content-type' } satisfies Partial<RemoteMarkdownError>);

    await expect(
      fetchRemoteMarkdown(
        'https://example.com/doc.pdf',
        undefined,
        async () => new Response('%PDF-1.7', { headers: { 'content-type': 'application/pdf' } }),
      ),
    ).rejects.toMatchObject({ code: 'unsupported-content-type' } satisfies Partial<RemoteMarkdownError>);

    const markdown = await fetchRemoteMarkdown(
      'https://example.com/raw.md',
      undefined,
      async () => new Response('# Raw', { headers: { 'content-type': 'application/octet-stream' } }),
    );
    expect(markdown.document?.markdown).toBe('# Raw');
  });
});

describe('RemoteDocumentSource redirects', () => {
  function responseAt(url: string, markdown = '# Redirected'): Response {
    const response = new Response(markdown, { headers: { etag: '"redirected"' } });
    Object.defineProperty(response, 'url', { value: url });
    return response;
  }

  it('resolves relative images and document links against the final response URL', async () => {
    const source = new RemoteDocumentSource('https://example.com/old/README.md', async () =>
      responseAt('https://example.com/new/docs/README.md'),
    );
    const snapshot = await source.load();
    expect(snapshot.identity.stableId).toBe('https://example.com/new/docs/README.md');
    await expect(source.resolveAsset('./diagram.png')).resolves.toMatchObject({
      url: 'https://example.com/new/docs/diagram.png',
    });
    expect(source.resolveLink('../next.md#chapter')).toEqual({
      type: 'remote-document',
      url: 'https://example.com/new/next.md#chapter',
      fragment: 'chapter',
    });
    expect(source.resolveLink('./manual.html')).toEqual({
      type: 'external',
      url: 'https://example.com/new/docs/manual.html',
    });
  });

  it('updates the resource base on a later redirect and keeps it after a 304 refresh', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(responseAt('https://example.com/version1/README.md'))
      .mockResolvedValueOnce(responseAt('https://example.com/version2/README.md'))
      .mockResolvedValueOnce(new Response(null, { status: 304 }));
    const source = new RemoteDocumentSource('https://example.com/old/README.md', fetcher);
    const first = await source.load();
    const second = await source.refresh(first);
    expect(fetcher.mock.calls[1]?.[0]).toBe('https://example.com/version1/README.md');
    await expect(source.resolveAsset('./diagram.png')).resolves.toMatchObject({
      url: 'https://example.com/version2/diagram.png',
    });
    await source.refresh(second.snapshot);
    expect(fetcher.mock.calls[2]?.[0]).toBe('https://example.com/version2/README.md');
    expect(source.resolveLink('./next.md')).toMatchObject({ url: 'https://example.com/version2/next.md' });
  });
});
