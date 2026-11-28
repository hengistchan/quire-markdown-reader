export interface CodeEnhancementLabels {
  copied: string;
  copyCode: string;
  copyFailed: string;
}

export interface CodeEnhancementOptions {
  writeText?: (value: string) => Promise<void>;
}

async function writeClipboardText(article: HTMLElement, value: string): Promise<void> {
  const clipboard = article.ownerDocument.defaultView?.navigator.clipboard;
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(value);
      return;
    } catch {
      // Permissions Policy can expose the API while rejecting writes in embeds.
    }
  }
  const textarea = article.ownerDocument.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  article.ownerDocument.body.append(textarea);
  textarea.select();
  const copied = article.ownerDocument.execCommand?.('copy') ?? false;
  textarea.remove();
  if (!copied) throw new Error('Clipboard access is unavailable.');
}

function createControl(document: Document, className: string, label: string, text: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.setAttribute('aria-label', label);
  button.title = label;
  button.textContent = text;
  return button;
}

export function enhanceCodeBlocks(
  article: HTMLElement,
  labels: CodeEnhancementLabels,
  options: CodeEnhancementOptions = {},
): () => void {
  const cleanups: Array<() => void> = [];
  const writeText = options.writeText ?? ((value: string) => writeClipboardText(article, value));

  for (const pre of article.querySelectorAll<HTMLPreElement>('pre')) {
    if (pre.closest('.mermaid')) continue;
    let shell = pre.parentElement?.classList.contains('code-shell') ? pre.parentElement : undefined;
    if (!shell) {
      shell = article.ownerDocument.createElement('div');
      shell.className = 'code-shell';
      pre.before(shell);
      shell.append(pre);
    }
    let button = shell.querySelector<HTMLButtonElement>(':scope > .code-copy');
    if (!button) {
      button = createControl(article.ownerDocument, 'code-copy', labels.copyCode, labels.copyCode);
      shell.prepend(button);
    }
    button.textContent = labels.copyCode;
    button.setAttribute('aria-label', labels.copyCode);
    button.title = labels.copyCode;
    button.removeAttribute('data-copy-state');
    let feedbackTimer: ReturnType<typeof setTimeout> | undefined;
    const copy = async () => {
      if (feedbackTimer) clearTimeout(feedbackTimer);
      try {
        await writeText(pre.querySelector('code')?.textContent ?? pre.textContent ?? '');
        button!.dataset.copyState = 'copied';
        button!.textContent = labels.copied;
        button!.setAttribute('aria-label', labels.copied);
      } catch {
        button!.dataset.copyState = 'error';
        button!.textContent = labels.copyFailed;
        button!.setAttribute('aria-label', labels.copyFailed);
      }
      feedbackTimer = setTimeout(() => {
        button!.removeAttribute('data-copy-state');
        button!.textContent = labels.copyCode;
        button!.setAttribute('aria-label', labels.copyCode);
      }, 1800);
    };
    button.addEventListener('click', copy);
    cleanups.push(() => {
      button!.removeEventListener('click', copy);
      if (feedbackTimer) clearTimeout(feedbackTimer);
    });
  }
  return () => cleanups.forEach((fn) => fn());
}
