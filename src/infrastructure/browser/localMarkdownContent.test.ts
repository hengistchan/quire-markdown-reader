import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import {
  NAVIGATE_LOCAL_MARKDOWN_WORKSPACE,
  OPEN_LOCAL_MARKDOWN,
  SELECT_LOCAL_MARKDOWN_WORKSPACE_FILE,
} from '../../core/localMarkdown';

const viewerUrl = 'chrome-extension://fixture/viewer.html?handoff=fixture';
let locationState: { href: string; hash: string; replace: ReturnType<typeof vi.fn> };
let sendMessage: ReturnType<typeof vi.fn>;
let listeners: Map<string, EventListener>;

beforeEach(() => {
  vi.resetModules();
  document.head.replaceChildren();
  document.body.innerHTML = '<pre># Local document\n\nOriginal text.</pre>';
  document.documentElement.style.visibility = '';
  locationState = { href: 'file:///fixtures/library/README.md', hash: '', replace: vi.fn() };
  sendMessage = vi.fn(async () => ({ viewerUrl }));
  listeners = new Map();
  vi.stubGlobal('location', locationState);
  vi.stubGlobal('browser', { runtime: { sendMessage } });
  vi.stubGlobal('defineContentScript', (definition: unknown) => definition);
  vi.spyOn(window, 'addEventListener').mockImplementation((type, listener) => {
    if (typeof listener === 'function') listeners.set(type, listener as EventListener);
  });
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function open() {
  const { default: content } = await import('../../entrypoints/local-markdown.content');
  content.main({} as never);
  await Promise.resolve();
}

describe('local-file reader content entrypoint', () => {
  it('imports the original file text and mounts an isolated reader frame', async () => {
    await open();
    await waitFor(() => expect(document.querySelector('iframe[data-quire-reader]')).not.toBeNull());
    expect(sendMessage).toHaveBeenCalledWith({
      type: OPEN_LOCAL_MARKDOWN,
      document: { title: 'README.md', markdown: '# Local document\n\nOriginal text.', sourceUrl: locationState.href },
    });
    const frame = document.querySelector('iframe')!;
    expect(frame.src).toBe(viewerUrl);
    expect(frame.allow).toBe('clipboard-write');
    expect(frame.title).toBe('Quire Markdown Reader');
    expect(document.documentElement.style.visibility).toBe('visible');
    expect(document.body.style.overflow).toBe('hidden');
  });

  it.each([undefined, { viewerUrl: 'https://untrusted.invalid/viewer.html' }])(
    'restores the original page on an invalid handoff response',
    async (response) => {
      sendMessage.mockResolvedValue(response);
      await open();
      await waitFor(() => expect(document.documentElement.style.visibility).toBe('visible'));
      expect(document.querySelector('iframe')).toBeNull();
      expect(document.querySelector('pre')?.textContent).toContain('Original text.');
    },
  );

  it('restores the original page when the background import fails', async () => {
    sendMessage.mockRejectedValue(new Error('Extension unavailable'));
    await open();
    await waitFor(() => expect(document.documentElement.style.visibility).toBe('visible'));
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('waits for file-page DOM readiness and leaves unrelated file types alone', async () => {
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    await open();
    expect(sendMessage).not.toHaveBeenCalled();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await waitFor(() => expect(sendMessage).toHaveBeenCalledOnce());
    locationState.href = 'file:///fixtures/image.svg';
    sendMessage.mockClear();
    await open();
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('redirects a saved workspace hash to its actual local file before importing', async () => {
    locationState.href += '#quire-workspace=library&quire-file=docs%2Fguide.md';
    await open();
    expect(locationState.replace).toHaveBeenCalledWith('file:///fixtures/library/docs/guide.md');
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('accepts navigation only from the mounted reader and restores workspace paths on history traversal', async () => {
    await open();
    const frame = document.querySelector('iframe')!;
    const target = frame.contentWindow!;
    const postMessage = vi.spyOn(target, 'postMessage').mockImplementation(() => {});
    const navigation = { type: NAVIGATE_LOCAL_MARKDOWN_WORKSPACE, workspaceName: 'library', filePath: 'docs/guide.md' };
    listeners.get('message')!(new MessageEvent('message', { source: window, data: navigation }));
    expect(locationState.hash).toBe('');
    listeners.get('message')!(
      new MessageEvent('message', { source: target, data: { ...navigation, filePath: '../secret.md' } }),
    );
    expect(locationState.hash).toBe('');
    listeners.get('message')!(new MessageEvent('message', { source: target, data: navigation }));
    expect(locationState.hash).toBe('quire-workspace=library&quire-file=docs%2Fguide.md');
    locationState.href = 'file:///fixtures/library/README.md';
    locationState.hash = '';
    listeners.get('hashchange')!(new Event('hashchange'));
    expect(postMessage).toHaveBeenCalledWith(
      { type: SELECT_LOCAL_MARKDOWN_WORKSPACE_FILE, filePath: 'README.md' },
      'chrome-extension://fixture',
    );
    postMessage.mockClear();
    listeners.get('hashchange')!(new Event('hashchange'));
    expect(postMessage).not.toHaveBeenCalled();
  });
});
