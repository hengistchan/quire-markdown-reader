import { useEffect, type RefObject } from 'react';
import type { DocumentResourceResolver, ResolvedAsset } from '../../../application/documents/documentResource';
import { isRelativeUrl } from '../../../core/paths';

export function useDocumentResources(
  articleRef: RefObject<HTMLElement | null>,
  documentHtml: string,
  resolver: DocumentResourceResolver,
  unavailableMessage: string,
  options: { loadRemoteImages: boolean; referrerPolicy: 'no-referrer' | 'origin' },
): void {
  useEffect(() => {
    if (!articleRef.current) return;
    let cancelled = false;
    let observer: IntersectionObserver | undefined;
    const controller = new AbortController();
    const resolveImage = async (image: HTMLImageElement) => {
      if (image.dataset.resourceState === 'ready' || image.dataset.resourceState === 'resolving') return;
      const raw = image.dataset.resourceSrc;
      if (!raw) return;
      const remote = /^(?:https?:)?\/\//i.test(raw);
      if (remote && !options.loadRemoteImages) {
        image.removeAttribute('src');
        image.dataset.resourceState = 'blocked';
        return;
      }
      image.dataset.resourceState = 'resolving';
      let result: ResolvedAsset;
      try {
        result = await resolver.resolveAsset(raw, controller.signal);
      } catch {
        if (cancelled || controller.signal.aborted) return;
        image.dataset.resourceError = 'true';
        image.dataset.resourceState = 'error';
        image.alt = `${image.alt || raw} — ${unavailableMessage}`;
        return;
      }
      if (cancelled) return;
      if (result.type === 'unavailable') {
        if (result.reason === 'unsupported' && !isRelativeUrl(raw)) {
          image.referrerPolicy = options.referrerPolicy;
          image.src = raw;
          image.dataset.resourceState = 'ready';
          image.loading = 'lazy';
          image.decoding = 'async';
          return;
        }
        image.dataset.resourceError = 'true';
        image.dataset.resourceState = 'error';
        image.alt = `${image.alt || raw} — ${unavailableMessage}`;
        return;
      }
      if (result.type === 'url' && !options.loadRemoteImages && /^https?:/i.test(result.url)) {
        image.removeAttribute('src');
        image.dataset.resourceState = 'blocked';
        return;
      }
      image.loading = 'lazy';
      image.decoding = 'async';
      image.referrerPolicy = options.referrerPolicy;
      image.src = result.url;
      image.dataset.resourceState = 'ready';
    };
    const images = [...articleRef.current.querySelectorAll<HTMLImageElement>('img[data-resource-src]')];
    resolver.retainAssets?.(images.map((image) => image.dataset.resourceSrc ?? ''));
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            observer?.unobserve(entry.target);
            void resolveImage(entry.target as HTMLImageElement);
          }
        },
        { rootMargin: '500px 0px' },
      );
      for (const image of images) observer.observe(image);
    } else {
      for (const image of images) void resolveImage(image);
    }
    return () => {
      cancelled = true;
      controller.abort();
      observer?.disconnect();
      for (const image of images) {
        if (image.dataset.resourceState === 'resolving') delete image.dataset.resourceState;
      }
    };
  }, [articleRef, documentHtml, options.loadRemoteImages, options.referrerPolicy, resolver, unavailableMessage]);
}
