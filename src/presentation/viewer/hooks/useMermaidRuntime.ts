import { useEffect, type RefObject } from 'react';

type MermaidSupport = {
  mermaid: typeof import('mermaid').default;
  assertMermaidResourcePolicy: typeof import('../mermaidResourcePolicy').assertMermaidResourcePolicy;
  mermaidResourceConfig: typeof import('../mermaidResourcePolicy').mermaidResourceConfig;
  resolveMermaidTheme: typeof import('../theme/mermaidTheme').resolveMermaidTheme;
};

const MERMAID_CACHE_LIMIT = 50;
const mermaidSvgCache = new Map<string, string>();
const mermaidRenderTokens = new WeakMap<HTMLElement, symbol>();
let mermaidRenderQueue: Promise<void> = Promise.resolve();
let mermaidSupportPromise: Promise<MermaidSupport> | undefined;
let loadedMermaidSupport: MermaidSupport | undefined;

function loadMermaidSupport(): Promise<MermaidSupport> {
  if (loadedMermaidSupport) return Promise.resolve(loadedMermaidSupport);
  mermaidSupportPromise ??= Promise.all([
    import('mermaid'),
    import('../mermaidResourcePolicy'),
    import('../theme/mermaidTheme'),
  ])
    .then(([mermaidModule, policyModule, themeModule]) => {
      loadedMermaidSupport = {
        mermaid: mermaidModule.default,
        assertMermaidResourcePolicy: policyModule.assertMermaidResourcePolicy,
        mermaidResourceConfig: policyModule.mermaidResourceConfig,
        resolveMermaidTheme: themeModule.resolveMermaidTheme,
      };
      return loadedMermaidSupport;
    })
    .catch((error: unknown) => {
      mermaidSupportPromise = undefined;
      throw error;
    });
  return mermaidSupportPromise;
}

function enqueueMermaidRender(task: () => Promise<void>): Promise<void> {
  const next = mermaidRenderQueue.then(task, task);
  mermaidRenderQueue = next.catch(() => undefined);
  return next;
}

export function useMermaidRuntime(
  articleRef: RefObject<HTMLElement | null>,
  options: { enabled: boolean; documentHtml: string; theme: 'light' | 'dark'; errorMessage: string },
): void {
  const { enabled, documentHtml, theme: readerTheme, errorMessage } = options;
  useEffect(() => {
    if (!enabled || !articleRef.current) return;
    let cancelled = false;
    let observer: IntersectionObserver | undefined;
    const effectRenders = new Map<HTMLElement, symbol>();
    const renderNode = async (node: HTMLElement) => {
      const encoded = node.dataset.mermaidSource;
      if (!encoded) return;
      if (node.dataset.resourceState === 'ready' && node.querySelector('svg')) {
        if (node.dataset.mermaidTheme === readerTheme) return;
        node.replaceChildren();
        node.dataset.resourceState = 'idle';
        node.removeAttribute('data-processed');
        node.removeAttribute('data-mermaid-theme');
      }
      if (node.dataset.resourceState === 'rendering' && mermaidRenderTokens.has(node)) return;
      if (loadedMermaidSupport) {
        const resolved = loadedMermaidSupport.resolveMermaidTheme(document.documentElement, readerTheme);
        const fastKey = `${resolved.cacheVersion}:resource-policy-v1:${encoded}`;
        const fastCached = mermaidSvgCache.get(fastKey);
        if (fastCached?.includes('<svg')) {
          node.innerHTML = fastCached;
          node.dataset.resourceState = 'ready';
          node.dataset.mermaidTheme = readerTheme;
          node.removeAttribute('aria-busy');
          return;
        }
        if (fastCached) mermaidSvgCache.delete(fastKey);
      }
      const token = Symbol(encoded);
      mermaidRenderTokens.set(node, token);
      effectRenders.set(node, token);
      node.dataset.resourceState = 'rendering';
      node.setAttribute('aria-busy', 'true');
      node.removeAttribute('data-resource-error');
      await enqueueMermaidRender(async () => {
        let lastError: unknown;
        let source = encoded;
        try {
          source = decodeURIComponent(encoded);
          const { mermaid, assertMermaidResourcePolicy, mermaidResourceConfig, resolveMermaidTheme } =
            await loadMermaidSupport();
          if (cancelled || !node.isConnected || mermaidRenderTokens.get(node) !== token) return;
          const resolvedTheme = resolveMermaidTheme(document.documentElement, readerTheme);
          const cacheKey = `${resolvedTheme.cacheVersion}:resource-policy-v1:${encoded}`;
          const cached = mermaidSvgCache.get(cacheKey);
          if (cached?.includes('<svg')) {
            node.innerHTML = cached;
            node.dataset.resourceState = 'ready';
            node.dataset.mermaidTheme = readerTheme;
            node.removeAttribute('data-resource-error');
            return;
          }
          if (cached) mermaidSvgCache.delete(cacheKey);
          const config = {
            startOnLoad: false,
            securityLevel: 'strict' as const,
            theme: resolvedTheme.theme,
            themeVariables: resolvedTheme.themeVariables,
            fontFamily: resolvedTheme.themeVariables.fontFamily as string,
            ...mermaidResourceConfig,
          };
          mermaid.initialize(config);
          await assertMermaidResourcePolicy(mermaid, source);
          for (let attempt = 1; attempt <= 2; attempt += 1) {
            if (cancelled || !node.isConnected || mermaidRenderTokens.get(node) !== token) return;
            node.textContent = source;
            node.removeAttribute('data-processed');
            try {
              mermaid.initialize(config);
              await mermaid.run({ nodes: [node], suppressErrors: true });
              if (cancelled || !node.isConnected || mermaidRenderTokens.get(node) !== token) return;
              if (!node.querySelector('svg')) throw new Error('Mermaid completed without producing an SVG.');
              node.dataset.resourceState = 'ready';
              node.dataset.mermaidTheme = readerTheme;
              node.removeAttribute('data-resource-error');
              mermaidSvgCache.set(cacheKey, node.innerHTML);
              if (mermaidSvgCache.size > MERMAID_CACHE_LIMIT)
                mermaidSvgCache.delete(mermaidSvgCache.keys().next().value!);
              return;
            } catch (caught) {
              lastError = caught;
            }
          }
          if (cancelled || !node.isConnected || mermaidRenderTokens.get(node) !== token) return;
          node.textContent = source;
          node.dataset.resourceState = 'error';
          node.dataset.resourceError = errorMessage;
          console.error('[quire:mermaid] render failed', { error: lastError });
        } catch (caught) {
          if (cancelled || !node.isConnected || mermaidRenderTokens.get(node) !== token) return;
          node.textContent = source;
          node.dataset.resourceState = 'error';
          node.dataset.resourceError = errorMessage;
          console.error('[quire:mermaid] load failed', { error: caught });
        } finally {
          if (mermaidRenderTokens.get(node) === token) {
            if (node.dataset.resourceState === 'rendering') node.dataset.resourceState = 'idle';
            node.removeAttribute('aria-busy');
            mermaidRenderTokens.delete(node);
          }
          effectRenders.delete(node);
        }
      });
    };
    const nodes = [...articleRef.current.querySelectorAll<HTMLElement>('.mermaid')];
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            observer?.unobserve(entry.target);
            void renderNode(entry.target as HTMLElement);
          }
        },
        { rootMargin: '500px 0px' },
      );
      for (const node of nodes) {
        if (
          node.dataset.resourceState === 'ready' &&
          node.querySelector('svg') &&
          node.dataset.mermaidTheme !== readerTheme
        ) {
          void renderNode(node);
        } else {
          observer.observe(node);
        }
      }
    } else {
      for (const node of nodes) void renderNode(node);
    }
    return () => {
      cancelled = true;
      observer?.disconnect();
      for (const [node, token] of effectRenders) {
        if (mermaidRenderTokens.get(node) !== token) continue;
        if (node.dataset.resourceState === 'rendering') node.dataset.resourceState = 'idle';
        node.removeAttribute('aria-busy');
        mermaidRenderTokens.delete(node);
      }
      effectRenders.clear();
    };
  }, [articleRef, documentHtml, enabled, errorMessage, readerTheme]);
}
