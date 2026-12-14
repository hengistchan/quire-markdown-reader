import { useMemo, useRef } from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentResourceResolver, ResolvedAsset } from '../../../application/documents/documentResource';
import { useDocumentResources } from './useDocumentResources';

function Reader({
  resolver,
  message = 'Unavailable',
  source = 'image.png',
  remote = true,
  referrer = 'no-referrer',
}: {
  resolver: DocumentResourceResolver;
  message?: string;
  source?: string;
  remote?: boolean;
  referrer?: 'no-referrer' | 'origin';
}) {
  const article = useRef<HTMLElement>(null);
  const markup = useMemo(() => ({ __html: `<img data-resource-src="${source}" alt="Fixture">` }), [source]);
  useDocumentResources(article, markup.__html, resolver, message, {
    loadRemoteImages: remote,
    referrerPolicy: referrer,
  });
  return <article ref={article} dangerouslySetInnerHTML={markup} />;
}

beforeEach(() => {
  class ImmediateObserver {
    constructor(private readonly listener: IntersectionObserverCallback) {}
    observe(target: Element) {
      this.listener(
        [{ isIntersecting: true, target } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      );
    }
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('IntersectionObserver', ImmediateObserver);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('document resource lifecycle', () => {
  it('retries a resolving image after effect cancellation without an unhandled rejection', async () => {
    const signals: AbortSignal[] = [];
    const resolver = {
      dispose: vi.fn(),
      retainAssets: vi.fn(),
      resolveAsset: vi.fn((_href: string, signal?: AbortSignal): Promise<ResolvedAsset> => {
        if (!signal) throw new Error('Expected cancellation signal');
        signals.push(signal);
        if (signals.length > 1) return Promise.resolve({ type: 'object-url', url: 'blob:current', disposable: true });
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        });
      }),
    };
    const view = render(<Reader resolver={resolver} />);
    const image = view.container.querySelector('img');
    expect(image?.dataset.resourceState).toBe('resolving');
    view.rerender(<Reader resolver={resolver} message="Localized unavailable" />);
    expect(view.container.querySelector('img')).toBe(image);

    await waitFor(() => expect(image?.dataset.resourceState).toBe('ready'));
    expect(signals[0]?.aborted).toBe(true);
    expect(resolver.resolveAsset).toHaveBeenCalledTimes(2);
    expect(image?.getAttribute('src')).toBe('blob:current');
  });

  it('shows an unavailable image when resolution fails', async () => {
    const resolver = {
      dispose: vi.fn(),
      resolveAsset: vi.fn(async () => {
        throw new Error('File removed');
      }),
    };
    const view = render(<Reader resolver={resolver} />);
    const image = view.container.querySelector('img');

    await waitFor(() => expect(image?.dataset.resourceState).toBe('error'));
    expect(image?.alt).toBe('Fixture — Unavailable');
  });

  it('blocks a direct remote image before calling the source resolver', () => {
    const resolver = { dispose: vi.fn(), retainAssets: vi.fn(), resolveAsset: vi.fn() };
    const view = render(<Reader resolver={resolver} source="https://fixture.invalid/image.svg" remote={false} />);
    expect(view.container.querySelector('img')?.dataset.resourceState).toBe('blocked');
    expect(view.container.querySelector('img')?.hasAttribute('src')).toBe(false);
    expect(resolver.resolveAsset).not.toHaveBeenCalled();
    expect(resolver.retainAssets).toHaveBeenCalledWith(['https://fixture.invalid/image.svg']);
  });

  it('blocks a relative resource that resolves to a remote URL when remote images are disabled', async () => {
    const resolver = {
      dispose: vi.fn(),
      resolveAsset: vi.fn(async (): Promise<ResolvedAsset> => ({
        type: 'url',
        url: 'https://fixture.invalid/image.svg',
        disposable: false,
      })),
    };
    const view = render(<Reader resolver={resolver} remote={false} />);
    await waitFor(() => expect(view.container.querySelector('img')?.dataset.resourceState).toBe('blocked'));
    expect(view.container.querySelector('img')?.hasAttribute('src')).toBe(false);
  });

  it('uses the explicit referrer policy for enabled resources without observer support', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    Reflect.deleteProperty(window, 'IntersectionObserver');
    const resolver = {
      dispose: vi.fn(),
      resolveAsset: vi.fn(async (): Promise<ResolvedAsset> => ({
        type: 'url',
        url: 'https://fixture.invalid/image.svg',
        disposable: false,
      })),
    };
    const view = render(<Reader resolver={resolver} referrer="origin" />);
    const image = view.container.querySelector('img');
    await waitFor(() => expect(image?.dataset.resourceState).toBe('ready'));
    expect(image?.src).toBe('https://fixture.invalid/image.svg');
    expect(image?.referrerPolicy).toBe('origin');
    expect(image?.loading).toBe('lazy');
  });

  it('keeps valid data images readable when the source delegates resource handling', async () => {
    const source = 'data:image/svg+xml;base64,PHN2Zy8+';
    const resolver = {
      dispose: vi.fn(),
      resolveAsset: vi.fn(async (): Promise<ResolvedAsset> => ({ type: 'unavailable', reason: 'unsupported' })),
    };
    const view = render(<Reader resolver={resolver} source={source} remote={false} />);
    const image = view.container.querySelector('img');
    await waitFor(() => expect(image?.dataset.resourceState).toBe('ready'));
    expect(image?.src).toBe(source);
    expect(image?.referrerPolicy).toBe('no-referrer');
  });

  it('preserves the original alt text in feedback for a missing local resource', async () => {
    const resolver = {
      dispose: vi.fn(),
      resolveAsset: vi.fn(async (): Promise<ResolvedAsset> => ({ type: 'unavailable', reason: 'not-found' })),
    };
    const view = render(<Reader resolver={resolver} />);
    const image = view.container.querySelector('img');
    await waitFor(() => expect(image?.dataset.resourceState).toBe('error'));
    expect(image?.alt).toBe('Fixture — Unavailable');
    expect(image?.hasAttribute('src')).toBe(false);
  });

  it('marks unresolved relative images as unavailable instead of loading them against the extension origin', async () => {
    const resolver = {
      dispose: vi.fn(),
      resolveAsset: vi.fn(async (): Promise<ResolvedAsset> => ({ type: 'unavailable', reason: 'unsupported' })),
    };
    const view = render(<Reader resolver={resolver} source="icon/96.png" remote={false} />);
    const image = view.container.querySelector('img');
    await waitFor(() => expect(image?.dataset.resourceState).toBe('error'));
    expect(image?.hasAttribute('src')).toBe(false);
    expect(image?.alt).toBe('Fixture — Unavailable');
  });
});
