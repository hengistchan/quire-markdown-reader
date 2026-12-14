import { afterEach, describe, expect, it, vi } from 'vitest';
import { FileDocumentSource } from './fileDocumentSource';
import { MAX_DOCUMENT_BYTES } from '../../shared/documentLimits';

afterEach(() => vi.unstubAllGlobals());

function fixture(size = 9) {
  const text = vi.fn(async () => '# Fixture');
  const file = {
    id: 'docs/guide.md',
    name: 'guide.md',
    path: 'docs/guide.md',
    depth: 1,
    handle: { getFile: vi.fn(async () => ({ size, lastModified: 1, text })) } as unknown as FileSystemFileHandle,
  };
  let metadata = { size: 10, lastModified: 1 };
  const assetHandle = { getFile: vi.fn(async () => ({ ...metadata }) as File) } as unknown as FileSystemFileHandle;
  const workspace = {
    id: 'root',
    name: 'root',
    files: [file],
    tree: [],
    handle: { getFileHandle: vi.fn(async () => assetHandle) } as unknown as FileSystemDirectoryHandle,
  };
  const create = vi.fn().mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:updated');
  const revoke = vi.fn();
  class TestURL extends URL {
    static override createObjectURL = create;
    static override revokeObjectURL = revoke;
  }
  vi.stubGlobal('URL', TestURL);
  return {
    source: new FileDocumentSource(file, workspace),
    text,
    create,
    revoke,
    assetHandle,
    updateAsset: () => {
      metadata = { size: 11, lastModified: 2 };
    },
  };
}

describe('local document budgets and assets', () => {
  it('rejects oversized local documents before reading their contents, including refresh', async () => {
    const { source, text } = fixture(MAX_DOCUMENT_BYTES + 1);
    await expect(source.load()).rejects.toMatchObject({ name: 'DocumentSizeError' });
    await expect(
      source.refresh({
        identity: source.identity,
        title: 'Old',
        markdown: '# Old',
        format: 'markdown',
        metadata: { size: 1, lastModified: 0 },
      }),
    ).rejects.toMatchObject({ name: 'DocumentSizeError' });
    expect(text).not.toHaveBeenCalled();
  });

  it('does not recache an image removed while its file read is in flight', async () => {
    const { source, assetHandle, create, revoke } = fixture();
    let complete: ((file: File) => void) | undefined;
    vi.mocked(assetHandle.getFile).mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    source.retainAssets(['../image.png']);
    const reading = source.resolveAsset('../image.png');
    await vi.waitFor(() => expect(assetHandle.getFile).toHaveBeenCalledOnce());
    source.retainAssets([]);
    complete?.({ size: 10, lastModified: 1 } as File);

    await expect(reading).resolves.toMatchObject({ type: 'unavailable' });
    expect(create).not.toHaveBeenCalled();
    source.dispose();
    expect(revoke).not.toHaveBeenCalled();
  });

  it('checks each shared-load caller cancellation without cancelling a live caller', async () => {
    const { source, assetHandle, create } = fixture();
    let complete: ((file: File) => void) | undefined;
    vi.mocked(assetHandle.getFile).mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const active = new AbortController();
    const cancelled = new AbortController();
    const first = source.resolveAsset('../image.png', active.signal);
    const second = source.resolveAsset('../image.png', cancelled.signal);
    const rejected = expect(second).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(assetHandle.getFile).toHaveBeenCalledOnce());
    cancelled.abort();
    complete?.({ size: 10, lastModified: 1 } as File);

    await expect(first).resolves.toMatchObject({ type: 'object-url', url: 'blob:first' });
    await rejected;
    expect(create).toHaveBeenCalledOnce();
  });

  it('does not allocate URLs after every consumer cancels or the source is disposed', async () => {
    const { source, assetHandle, create } = fixture();
    let complete: ((file: File) => void) | undefined;
    vi.mocked(assetHandle.getFile).mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const operation = new AbortController();
    const reading = source.resolveAsset('../image.png', operation.signal);
    const rejected = expect(reading).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(assetHandle.getFile).toHaveBeenCalledOnce());
    operation.abort();
    complete?.({ size: 10, lastModified: 1 } as File);
    await rejected;
    expect(create).not.toHaveBeenCalled();

    const disposed = source.resolveAsset('../other.png');
    await vi.waitFor(() => expect(assetHandle.getFile).toHaveBeenCalledTimes(2));
    source.dispose();
    complete?.({ size: 10, lastModified: 1 } as File);
    await expect(disposed).resolves.toMatchObject({ type: 'unavailable', reason: 'disposed' });
    expect(create).not.toHaveBeenCalled();
  });

  it('shares concurrent asset loads, replaces changed files, and releases images removed by refresh', async () => {
    const { source, create, revoke, updateAsset } = fixture();
    const first = await Promise.all([source.resolveAsset('../image.png'), source.resolveAsset('../image.png')]);
    expect(first.map((asset) => asset.type === 'object-url' && asset.url)).toEqual(['blob:first', 'blob:first']);
    expect(create).toHaveBeenCalledOnce();
    source.retainAssets(['../image.png']);
    expect(revoke).not.toHaveBeenCalled();
    updateAsset();
    await expect(source.resolveAsset('../image.png')).resolves.toMatchObject({ url: 'blob:updated' });
    expect(revoke).toHaveBeenCalledWith('blob:first');
    source.retainAssets([]);
    expect(revoke).toHaveBeenCalledWith('blob:updated');
    source.dispose();
    expect(revoke).toHaveBeenCalledTimes(2);
    await expect(source.resolveAsset('../image.png')).resolves.toMatchObject({ type: 'unavailable' });
  });

  it('reports workspace-required for relative assets in a standalone local file', async () => {
    const file = {
      id: 'local:1',
      name: 'note.md',
      path: 'note.md',
      depth: 0,
      handle: {
        getFile: vi.fn(async () => ({ size: 6, lastModified: 1, text: async () => '# Note' })),
      } as unknown as FileSystemFileHandle,
    };
    const standalone = new FileDocumentSource(file);
    await expect(standalone.resolveAsset('images/diagram.png')).resolves.toEqual({
      type: 'unavailable',
      reason: 'workspace-required',
    });
    await expect(standalone.resolveAsset('data:image/png;base64,AA==')).resolves.toEqual({
      type: 'unavailable',
      reason: 'unsupported',
    });
  });
});
