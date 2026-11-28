import type { HeadingItem } from '../shared/types';
import { normalizeEmbedTitle, normalizeEmbedUrl, parseEmbedDimensions } from './embeds';
import type { MarkdownRenderOptions } from './markdown';

const HEADING_TAG = /^h[1-6]$/u;
const RESOURCE_FUNCTION = /\b(?:image-set|-webkit-image-set|image|src|var|attr)\s*\(/iu;
const URL_FUNCTION = /\burl\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/giu;
const EMBED_ATTRIBUTES = [
  'data-embed-src',
  'data-embed-title',
  'data-embed-aspect',
  'data-embed-height',
  'data-embed-state',
  'data-embed-external',
] as const;

export function isSafeDocumentStyleValue(value: string): boolean {
  const code = value.replace(/\/\*[\s\S]*?\*\//gu, '');
  // CSS escapes and variables can conceal or indirectly supply a resource URL.
  if (code.includes('\\') || RESOURCE_FUNCTION.test(code) || /@(?:import|font-face)\b/iu.test(code)) return false;
  let safe = true;
  const remainder = code.replace(URL_FUNCTION, (_match, double: string, single: string, unquoted: string) => {
    if (!(double ?? single ?? unquoted).trim().startsWith('#')) safe = false;
    return '';
  });
  return safe && !/\burl\s*\(/iu.test(remainder);
}

function prepareStyles(elements: Element[]): void {
  if (!elements.length) return;
  const parsed = document.createElement('span').style;
  const safe = document.createElement('span').style;
  for (const element of elements) {
    parsed.cssText = element.getAttribute('style') ?? '';
    safe.cssText = '';
    for (let index = 0; index < parsed.length; index += 1) {
      const property = parsed.item(index);
      const value = parsed.getPropertyValue(property);
      if (!property.startsWith('--') && isSafeDocumentStyleValue(value)) {
        safe.setProperty(property, value, parsed.getPropertyPriority(property));
      }
    }
    if (safe.length) element.setAttribute('style', safe.cssText);
    else element.removeAttribute('style');
  }
}

function imageSource(value: string): string {
  const normalized = value.replace(/[\t\n\r]/gu, '').trim();
  if (/^https?:/iu.test(normalized)) {
    try {
      return new URL(normalized).href;
    } catch {
      return normalized;
    }
  }
  return normalized;
}

function isSoleChildInParagraph(element: Element): element is Element & { parentElement: HTMLParagraphElement } {
  const parent = element.parentElement;
  if (!parent || parent.localName !== 'p') return false;
  return [...parent.childNodes].every(
    (node) => node === element || (node.nodeType === Node.TEXT_NODE && !(node.textContent ?? '').trim()),
  );
}

function hasSpoofedEmbedAttributes(element: Element): boolean {
  if (element.classList.contains('embed-shell')) return true;
  for (const attribute of EMBED_ATTRIBUTES) {
    if (element.hasAttribute(attribute)) return true;
  }
  return false;
}

interface ScannedFragment {
  spoofedEmbeds: Element[];
  iframes: Element[];
  resourceElements: Element[];
  svgElements: Element[];
  images: HTMLImageElement[];
  styled: Element[];
  headings: HTMLElement[];
  nonHeadingIds: Set<string>;
}

function scanFragment(fragment: DocumentFragment): ScannedFragment {
  const result: ScannedFragment = {
    spoofedEmbeds: [],
    iframes: [],
    resourceElements: [],
    svgElements: [],
    images: [],
    styled: [],
    headings: [],
    nonHeadingIds: new Set<string>(),
  };
  let seenSvg = false;
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_ELEMENT);
  let node = walker.nextNode();
  while (node) {
    const element = node as Element;
    const tag = element.localName;
    if (hasSpoofedEmbedAttributes(element)) result.spoofedEmbeds.push(element);
    if (tag === 'iframe') {
      result.iframes.push(element);
      node = walker.nextNode();
      continue;
    }
    if (tag === 'svg') {
      seenSvg = true;
      result.svgElements.push(element);
    } else if (seenSvg && element.closest('svg')) {
      result.svgElements.push(element);
    }
    if (element.hasAttribute('src') || element.hasAttribute('background') || element.hasAttribute('ping')) {
      result.resourceElements.push(element);
    }
    if (tag === 'img') result.images.push(element as HTMLImageElement);
    if (element.hasAttribute('style')) result.styled.push(element);
    if (HEADING_TAG.test(tag)) result.headings.push(element as HTMLElement);
    else if (element.id) result.nonHeadingIds.add(element.id);
    node = walker.nextNode();
  }
  return result;
}

function prepareEmbeds(spoofedEmbeds: Element[], iframes: Element[]): void {
  for (const element of spoofedEmbeds) {
    element.classList.remove('embed-shell');
    for (const attribute of EMBED_ATTRIBUTES) element.removeAttribute(attribute);
  }
  for (const iframe of iframes) {
    const src = iframe.closest('svg') ? undefined : normalizeEmbedUrl(iframe.getAttribute('src') ?? '');
    if (!src) {
      iframe.remove();
      continue;
    }
    const placeholder = document.createElement('div');
    placeholder.className = 'embed-shell';
    placeholder.dataset.embedSrc = src;
    placeholder.dataset.embedState = 'blocked';
    const title = normalizeEmbedTitle(iframe.getAttribute('title'));
    if (title) placeholder.dataset.embedTitle = title;
    const dimensions = parseEmbedDimensions(iframe);
    if (dimensions.aspectRatio) placeholder.dataset.embedAspect = dimensions.aspectRatio;
    if (dimensions.height) placeholder.dataset.embedHeight = String(dimensions.height);
    const startLine = iframe.getAttribute('data-source-line-start');
    const endLine = iframe.getAttribute('data-source-line-end');
    if (startLine) placeholder.setAttribute('data-source-line-start', startLine);
    if (endLine) placeholder.setAttribute('data-source-line-end', endLine);
    if (isSoleChildInParagraph(iframe)) iframe.parentElement.replaceWith(placeholder);
    else iframe.replaceWith(placeholder);
  }
}

function prepareResources(scanned: ScannedFragment, settings: MarkdownRenderOptions): void {
  prepareEmbeds(scanned.spoofedEmbeds, scanned.iframes);
  for (const element of scanned.resourceElements) {
    if (element.localName !== 'img') element.removeAttribute('src');
    element.removeAttribute('background');
    element.removeAttribute('ping');
  }
  for (const element of scanned.svgElements) {
    for (const attribute of [...element.attributes]) {
      if (
        ((attribute.localName === 'href' && element.localName !== 'a') || attribute.localName === 'src') &&
        !attribute.value.trim().startsWith('#')
      ) {
        element.removeAttributeNode(attribute);
      } else if (!isSafeDocumentStyleValue(attribute.value)) element.removeAttributeNode(attribute);
    }
  }
  for (const image of scanned.images) {
    image.removeAttribute('srcset');
    const source = imageSource(image.getAttribute('src') ?? image.dataset.resourceSrc ?? '');
    image.removeAttribute('src');
    image.removeAttribute('data-resource-state');
    image.removeAttribute('data-resource-error');
    if (!source) {
      image.removeAttribute('data-resource-src');
      continue;
    }
    image.dataset.resourceSrc = source;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.referrerPolicy = settings.remoteImageReferrerPolicy;
    if (!settings.loadRemoteImages && /^(?:https?:|\/\/)/iu.test(source)) {
      image.dataset.resourceState = 'blocked';
    }
  }
  prepareStyles(scanned.styled);
}

function headingText(heading: Element): string {
  const text = heading.cloneNode(true) as Element;
  for (const formula of text.querySelectorAll('.katex')) {
    const source = formula.querySelector('annotation')?.textContent;
    if (source) formula.replaceWith(source);
  }
  for (const anchor of text.querySelectorAll('.header-anchor, .katex-html[aria-hidden="true"]')) anchor.remove();
  for (const lineBreak of text.querySelectorAll('br')) lineBreak.replaceWith(' ');
  for (const image of text.querySelectorAll('img')) image.replaceWith(image.alt);
  return text.textContent?.replace(/\s+/gu, ' ').trim() ?? '';
}

function headingSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/gu, '-')
    .replace(/-+/gu, '-');
}

function collectHeadings(headingElements: HTMLElement[], nonHeadingIds: Set<string>): HeadingItem[] {
  const headings: HeadingItem[] = [];
  const ids = nonHeadingIds;
  const suffixes = new Map<string, number>();
  for (const element of headingElements) {
    const text = headingText(element);
    const permalink = element.querySelector<HTMLAnchorElement>('a.header-anchor');
    const baseId = (!permalink && element.id) || headingSlug(text) || `heading-${headings.length + 1}`;
    let id = baseId;
    let suffix = suffixes.get(baseId) ?? 1;
    while (ids.has(id)) id = `${baseId}-${suffix++}`;
    suffixes.set(baseId, suffix);
    ids.add(id);
    element.id = id;
    element.tabIndex = -1;
    for (const anchor of element.querySelectorAll<HTMLAnchorElement>('a.header-anchor'))
      anchor.setAttribute('href', `#${id}`);
    const sourceLine = Number(element.dataset.sourceLineStart);
    headings.push({
      id,
      text,
      level: Number(element.localName.slice(1)),
      sourceLine: Number.isFinite(sourceLine) && sourceLine > 0 ? sourceLine : undefined,
    });
  }
  return headings;
}

export function prepareRenderedDocument(fragment: DocumentFragment, settings: MarkdownRenderOptions) {
  const scanned = scanFragment(fragment);
  prepareResources(scanned, settings);
  const headings = collectHeadings(scanned.headings, scanned.nonHeadingIds);
  const template = document.createElement('template');
  template.content.append(fragment);
  return { html: template.innerHTML, headings };
}
