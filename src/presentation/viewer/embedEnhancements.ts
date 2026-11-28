import { EMBED_ALLOW, EMBED_SANDBOX, embedDisplayOrigin, normalizeEmbedUrl } from '../../core/embeds';

export interface EmbedEnhancementLabels {
  embedTitle: string;
  embedPrivacyNote: string;
  embedLoad: string;
  embedUnload: string;
  embedOpenExternal: string;
}

export interface EmbedEnhancementOptions {
  referrerPolicy?: 'no-referrer' | 'origin';
}

function iframeReferrerPolicy(policy: EmbedEnhancementOptions['referrerPolicy']): ReferrerPolicy {
  return policy === 'origin' ? 'strict-origin-when-cross-origin' : 'no-referrer';
}

export function enhanceEmbeds(
  article: HTMLElement,
  labels: EmbedEnhancementLabels,
  options: EmbedEnhancementOptions = {},
): () => void {
  const cleanups: Array<() => void> = [];
  const doc = article.ownerDocument;
  const referrerPolicy = iframeReferrerPolicy(options.referrerPolicy);

  for (const shell of [...article.querySelectorAll<HTMLElement>('.embed-shell[data-embed-src]')]) {
    const src = normalizeEmbedUrl(shell.dataset.embedSrc ?? '');
    if (!src) {
      shell.remove();
      continue;
    }
    const origin = embedDisplayOrigin(src);
    const customTitle = shell.dataset.embedTitle?.trim();
    const title = customTitle || labels.embedTitle;
    shell.setAttribute('role', 'region');
    shell.setAttribute('aria-label', `${title} (${origin})`);

    let actionCleanup: (() => void) | undefined;

    const createExternalLink = () => {
      const link = doc.createElement('a');
      link.className = 'embed-link';
      link.href = src;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.dataset.embedExternal = 'true';
      link.textContent = labels.embedOpenExternal;
      return link;
    };

    const renderPlaceholder = (focusLoad = false) => {
      actionCleanup?.();
      actionCleanup = undefined;
      shell.dataset.embedState = 'blocked';

      const card = doc.createElement('div');
      card.className = 'embed-placeholder';

      const meta = doc.createElement('div');
      meta.className = 'embed-meta';
      const originLabel = doc.createElement('span');
      originLabel.className = 'embed-origin';
      originLabel.textContent = origin;
      const heading = doc.createElement('strong');
      heading.className = 'embed-title';
      heading.textContent = title;
      const note = doc.createElement('p');
      note.className = 'embed-note';
      note.textContent = labels.embedPrivacyNote;
      meta.append(originLabel, heading, note);

      const actions = doc.createElement('div');
      actions.className = 'embed-actions';
      const loadButton = doc.createElement('button');
      loadButton.type = 'button';
      loadButton.className = 'embed-load';
      loadButton.dataset.embedAction = 'load';
      loadButton.textContent = labels.embedLoad;
      const onLoad = () => renderLoaded(true);
      loadButton.addEventListener('click', onLoad);
      actionCleanup = () => loadButton.removeEventListener('click', onLoad);

      actions.append(loadButton, createExternalLink());
      card.append(meta, actions);
      shell.replaceChildren(card);
      if (focusLoad) loadButton.focus();
    };

    const renderLoaded = (focusUnload = false) => {
      actionCleanup?.();
      actionCleanup = undefined;
      shell.dataset.embedState = 'loaded';

      const existingFrame = shell.querySelector<HTMLIFrameElement>(':scope > iframe.embed-frame');
      const frame = existingFrame?.getAttribute('src') === src ? existingFrame : doc.createElement('iframe');
      if (frame !== existingFrame) {
        frame.className = 'embed-frame';
        frame.setAttribute('sandbox', EMBED_SANDBOX);
        frame.allow = EMBED_ALLOW;
        frame.allowFullscreen = true;
        frame.loading = 'lazy';
        frame.referrerPolicy = referrerPolicy;
        frame.title = title;
        if (shell.dataset.embedAspect) {
          frame.style.aspectRatio = shell.dataset.embedAspect;
          frame.dataset.embedSized = 'aspect';
        } else if (shell.dataset.embedHeight) {
          frame.style.height = `${shell.dataset.embedHeight}px`;
          frame.dataset.embedSized = 'height';
        }
        frame.src = src;
      } else {
        frame.title = title;
        frame.referrerPolicy = referrerPolicy;
      }

      const bar = doc.createElement('div');
      bar.className = 'embed-bar';
      const barInfo = doc.createElement('div');
      barInfo.className = 'embed-bar-info';
      const originLabel = doc.createElement('span');
      originLabel.className = 'embed-origin';
      originLabel.textContent = origin;
      barInfo.append(originLabel);
      if (customTitle && customTitle !== origin) {
        const barTitle = doc.createElement('span');
        barTitle.className = 'embed-bar-title';
        barTitle.textContent = customTitle;
        barInfo.append(barTitle);
      }

      const barActions = doc.createElement('div');
      barActions.className = 'embed-bar-actions';
      const unloadButton = doc.createElement('button');
      unloadButton.type = 'button';
      unloadButton.className = 'embed-unload';
      unloadButton.dataset.embedAction = 'unload';
      unloadButton.textContent = labels.embedUnload;
      const onUnload = () => renderPlaceholder(true);
      unloadButton.addEventListener('click', onUnload);
      actionCleanup = () => unloadButton.removeEventListener('click', onUnload);

      barActions.append(createExternalLink(), unloadButton);
      bar.append(barInfo, barActions);
      shell.replaceChildren(bar, frame);
      if (focusUnload) unloadButton.focus();
    };

    if (shell.dataset.embedState === 'loaded' && shell.querySelector(':scope > iframe.embed-frame')) {
      renderLoaded(false);
    } else {
      renderPlaceholder(false);
    }

    cleanups.push(() => {
      actionCleanup?.();
      actionCleanup = undefined;
    });
  }

  return () => cleanups.forEach((fn) => fn());
}
