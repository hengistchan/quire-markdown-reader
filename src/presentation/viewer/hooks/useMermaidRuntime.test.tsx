import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useMermaidRuntime } from './useMermaidRuntime';

const mermaid = vi.hoisted(() => ({
  initialize: vi.fn(),
  run: vi.fn(),
  parse: vi.fn(),
  mermaidAPI: { getDiagramFromText: vi.fn() },
}));
vi.mock('mermaid', () => ({ default: mermaid }));

beforeEach(() => {
  mermaid.initialize.mockReset();
  mermaid.run.mockReset();
  mermaid.parse.mockReset().mockResolvedValue({ diagramType: 'flowchart-v2', config: {} });
  mermaid.mermaidAPI.getDiagramFromText.mockReset().mockResolvedValue({ db: {} });
  mermaid.run.mockImplementation(async ({ nodes }: { nodes: HTMLElement[] }) => {
    for (const node of nodes) node.innerHTML = '<svg role="img"></svg>';
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('useMermaidRuntime error recovery', () => {
  it('reports malformed encoded source and can render corrected source in the same node', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const article = document.createElement('article');
    const diagram = document.createElement('div');
    diagram.className = 'mermaid';
    diagram.dataset.mermaidSource = '%';
    article.append(diagram);
    document.body.append(article);
    const articleRef = { current: article };
    const { rerender, unmount } = renderHook(
      ({ documentHtml }) =>
        useMermaidRuntime(articleRef, {
          enabled: true,
          documentHtml,
          theme: 'light',
          errorMessage: 'Diagram unavailable',
        }),
      { initialProps: { documentHtml: article.innerHTML } },
    );
    await waitFor(() => expect(diagram.dataset.resourceState).toBe('error'));
    expect(diagram.dataset.resourceError).toBe('Diagram unavailable');
    expect(diagram.hasAttribute('aria-busy')).toBe(false);
    expect(mermaid.run).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith('[quire:mermaid] load failed', { error: expect.any(URIError) });

    diagram.dataset.mermaidSource = encodeURIComponent('flowchart LR\nMalformedRecoveryA --> B');
    rerender({ documentHtml: article.innerHTML });
    await waitFor(() => expect(diagram.dataset.resourceState).toBe('ready'));
    expect(diagram.querySelector('svg')).not.toBeNull();
    expect(diagram.hasAttribute('data-resource-error')).toBe(false);
    expect(diagram.hasAttribute('aria-busy')).toBe(false);
    unmount();
  });

  it('rejects image-bearing diagram data before the renderer can load it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mermaid.mermaidAPI.getDiagramFromText.mockResolvedValue({
      db: { getData: () => ({ nodes: [{ img: 'https://example.com/pixel.png' }] }) },
    });
    const article = document.createElement('article');
    const diagram = document.createElement('div');
    diagram.className = 'mermaid';
    diagram.dataset.mermaidSource = encodeURIComponent('flowchart LR\nA@{img: "https://example.com/pixel.png"}');
    article.append(diagram);
    document.body.append(article);
    const { unmount } = renderHook(() =>
      useMermaidRuntime(
        { current: article },
        {
          enabled: true,
          documentHtml: article.innerHTML,
          theme: 'light',
          errorMessage: 'Diagram unavailable',
        },
      ),
    );
    await waitFor(() => expect(diagram.dataset.resourceState).toBe('error'));
    expect(mermaid.run).not.toHaveBeenCalled();
    expect(diagram.hasAttribute('aria-busy')).toBe(false);
    unmount();
  });
});
