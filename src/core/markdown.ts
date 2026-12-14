import MarkdownIt from 'markdown-it';
import type { RenderRule } from 'markdown-it/lib/renderer.mjs';
import anchor from 'markdown-it-anchor';
import DOMPurify from 'dompurify';
import { abbr } from '@mdit/plugin-abbr';
import { container } from '@mdit/plugin-container';
import deflist from 'markdown-it-deflist';
import { footnote } from '@mdit/plugin-footnote';
import { tasklist } from '@mdit/plugin-tasklist';
import type { ReaderSettings } from '../shared/types';
import type { HeadingItem } from '../shared/types';
import { addHtmlSourceLines } from './htmlSourceLines';
import { prepareRenderedDocument } from './renderedDocument';

export type MarkdownRenderOptions = Pick<
  ReaderSettings,
  'enableKatex' | 'enableMermaid' | 'enableHtml' | 'loadRemoteImages' | 'remoteImageReferrerPolicy'
>;

export interface RenderedDocument {
  html: string;
  headings: HeadingItem[];
  estimatedReadMinutes: number;
}

export interface MarkdownFeatureRuntime {
  highlight?: typeof import('highlight.js/lib/common').default;
  katex?: typeof import('katex').default;
  texmath?: typeof import('markdown-it-texmath').default;
}

const rendererCache = new Map<string, MarkdownIt>();
let loadedHighlight: MarkdownFeatureRuntime['highlight'];
let loadedKatex: MarkdownFeatureRuntime['katex'];
let loadedTexmath: MarkdownFeatureRuntime['texmath'];
let highlightPromise: Promise<void> | undefined;
let katexPromise: Promise<void> | undefined;

function rendererKey(options: MarkdownRenderOptions, runtime: MarkdownFeatureRuntime): string {
  return [
    options.enableHtml ? 'html' : 'no-html',
    options.enableKatex && runtime.katex && runtime.texmath ? 'katex' : 'no-katex',
    options.enableMermaid ? 'mermaid' : 'no-mermaid',
    runtime.highlight ? 'highlight' : 'no-highlight',
  ].join(':');
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function opensInNewTab(href: string): boolean {
  return /^(?:https?:)?\/\//i.test(href) || /^mailto:/i.test(href);
}

function markdownWrappedDestination(value: string): string | undefined {
  const match = /^!?\[[^\]\r\n]*\]\((.+)\)$/u.exec(value.trim());
  if (!match) return undefined;
  const rawDestination = match[1]?.trim();
  if (!rawDestination) return undefined;
  if (rawDestination.startsWith('<') && rawDestination.endsWith('>')) {
    const destination = rawDestination.slice(1, -1);
    return destination && !/[\u0000-\u001f<>]/u.test(destination) ? destination : undefined;
  }
  return /[\u0000-\u0020]/u.test(rawDestination) ? undefined : rawDestination;
}

function normalizeRawHtmlAttributes(value: string): string {
  return value.replace(/<[A-Za-z][^<>]*>/gu, (tag) => {
    const normalizedQuotes = tag
      .replace(/(\s[\w:-]+\s*=\s*)“([^”]*)”/gu, '$1"$2"')
      .replace(/(\s[\w:-]+\s*=\s*)‘([^’]*)’/gu, "$1'$2'");
    return normalizedQuotes.replace(
      /(\s(?:href|src)\s*=\s*)(["'])(.*?)\2/giu,
      (attribute, prefix: string, quote: string, rawValue: string) => {
        const destination = markdownWrappedDestination(rawValue);
        return destination ? `${prefix}${quote}${destination}${quote}` : attribute;
      },
    );
  });
}

export function renderPlainText(source: string): string {
  const escapeHtml = (value: string): string =>
    value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const lines = source.replaceAll('\r\n', '\n').split('\n');
  const paragraphs: string[] = [];
  let start = 0;
  let current: string[] = [];
  const flush = (end: number) => {
    if (!current.length) return;
    paragraphs.push(
      `<p data-source-line-start="${start + 1}" data-source-line-end="${end}">${current.map(escapeHtml).join('<br>')}</p>`,
    );
    current = [];
  };
  lines.forEach((line, index) => {
    if (!line.trim()) {
      flush(index);
      return;
    }
    if (!current.length) start = index;
    current.push(line);
  });
  flush(lines.length);
  return paragraphs.join('\n');
}

export function renderPlainTextDocument(source: string): RenderedDocument {
  return { html: renderPlainText(source), headings: [], estimatedReadMinutes: estimateReadMinutes(source) };
}

export function createMarkdownRenderer(
  settings: MarkdownRenderOptions,
  runtime: MarkdownFeatureRuntime = {},
): MarkdownIt {
  const escapeHtml = (value: string): string =>
    value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const markdown: MarkdownIt = new MarkdownIt({
    html: settings.enableHtml,
    linkify: true,
    typographer: true,
    breaks: false,
    highlight(code: string, language: string): string {
      if (runtime.highlight && language && runtime.highlight.getLanguage(language)) {
        return `<pre class="hljs"><code>${runtime.highlight.highlight(code, { language }).value}</code></pre>`;
      }
      return `<pre class="hljs"><code>${escapeHtml(code)}</code></pre>`;
    },
  });

  markdown.use(anchor, { slugify, permalink: anchor.permalink.linkInsideHeader({ symbol: '#' }) });
  markdown.use(abbr).use(deflist).use(footnote).use(tasklist, { enabled: true, label: true });
  markdown.use(container, { name: 'note' });
  markdown.use(container, { name: 'warning' });
  markdown.core.ruler.after('inline', 'normalize-raw-html-attributes', (state) => {
    const normalizeTokens = (tokens: typeof state.tokens) => {
      for (const token of tokens) {
        if (token.type === 'html_block' || token.type === 'html_inline') {
          token.content = normalizeRawHtmlAttributes(token.content);
        }
        if (token.children) normalizeTokens(token.children);
      }
    };
    normalizeTokens(state.tokens);
  });
  markdown.core.ruler.push('source-line-attributes', (state) => {
    for (const token of state.tokens) {
      if (token.map && token.type === 'inline' && token.children) {
        let line = token.map[0];
        for (const child of token.children) {
          if (child.type === 'html_inline') child.content = addHtmlSourceLines(child.content, [line, token.map[1]]);
          if (child.type === 'softbreak' || child.type === 'hardbreak') line += 1;
          else line += child.content.split('\n').length - 1;
        }
      }
      if (!token.map || token.type === 'inline' || token.type.endsWith('_close')) continue;
      if (token.type === 'html_block') token.content = addHtmlSourceLines(token.content, token.map);
      token.attrSet('data-source-line-start', String(token.map[0] + 1));
      token.attrSet('data-source-line-end', String(token.map[1]));
    }
  });

  const defaultLinkOpen = markdown.renderer.rules.link_open;
  markdown.renderer.rules.link_open = (tokens, index, options, env, self) => {
    const token = tokens[index];
    if (token && opensInNewTab(token.attrGet('href') ?? '')) {
      token.attrSet('target', '_blank');
      token.attrSet('rel', 'noopener noreferrer');
    }
    return defaultLinkOpen?.(tokens, index, options, env, self) ?? self.renderToken(tokens, index, options);
  };

  const defaultImage = markdown.renderer.rules.image;
  markdown.renderer.rules.image = (tokens, index, options, env, self) => {
    const token = tokens[index];
    token?.attrSet('loading', 'lazy');
    token?.attrSet('decoding', 'async');
    return defaultImage?.(tokens, index, options, env, self) ?? self.renderToken(tokens, index, options);
  };

  if (settings.enableKatex && runtime.katex && runtime.texmath) {
    markdown.use(runtime.texmath, {
      engine: runtime.katex,
      delimiters: 'dollars',
      katexOptions: { throwOnError: false },
    });
  }

  if (settings.enableMermaid) {
    const originalFence = markdown.renderer.rules.fence?.bind(markdown.renderer.rules);
    const mermaidFence: RenderRule = (tokens, index, options, env, self) => {
      const token = tokens[index];
      if (token?.info.trim() === 'mermaid') {
        return `<div class="mermaid" data-mermaid-source="${encodeURIComponent(token.content)}"></div>`;
      }
      return originalFence?.(tokens, index, options, env, self) ?? self.renderToken(tokens, index, options);
    };
    markdown.renderer.rules.fence = mermaidFence;
  }

  return markdown;
}

export function getMarkdownRenderer(settings: MarkdownRenderOptions, runtime: MarkdownFeatureRuntime = {}): MarkdownIt {
  const key = rendererKey(settings, runtime);
  const cached = rendererCache.get(key);
  if (cached) return cached;
  const renderer = createMarkdownRenderer(settings, runtime);
  rendererCache.set(key, renderer);
  return renderer;
}

const FENCE_LINE = /^[ \t]*(`{3,}|~{3,})([^\r\n]*)$/gmu;
const CJK_CHARACTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const CJK_CHARACTER_SPLIT = /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])/gu;
const WORD_TOKEN = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;

function needsHighlight(source: string): boolean {
  FENCE_LINE.lastIndex = 0;
  let openFence: { character: '`' | '~'; length: number } | undefined;
  let match: RegExpExecArray | null;
  while ((match = FENCE_LINE.exec(source))) {
    const marker = match[1]!;
    const character = marker[0] as '`' | '~';
    if (openFence) {
      if (character === openFence.character && marker.length >= openFence.length) openFence = undefined;
      continue;
    }
    const language = match[2]?.trim().split(/\s+/u)[0]?.toLowerCase();
    if (language !== 'mermaid') return true;
    openFence = { character, length: marker.length };
  }
  return false;
}

const DISPLAY_MATH = /(?:^|[^\\])\$\$[\s\S]+?(?:^|[^\\])\$\$/u;
const INLINE_MATH = /(?:^|[^\\$])\$(?!\s)(?:\\.|[^$\\\n])*?(?<![\\\s])\$/u;

export function needsKatex(source: string): boolean {
  return DISPLAY_MATH.test(source) || INLINE_MATH.test(source);
}

export function currentMarkdownFeatureRuntime(): MarkdownFeatureRuntime {
  return { highlight: loadedHighlight, katex: loadedKatex, texmath: loadedTexmath };
}

export async function loadMarkdownFeatureRuntime(
  source: string,
  settings: MarkdownRenderOptions,
): Promise<MarkdownFeatureRuntime> {
  const tasks: Promise<void>[] = [];
  if (needsHighlight(source) && !loadedHighlight) {
    highlightPromise ??= Promise.all([
      import('highlight.js/lib/common'),
      import('highlight.js/styles/github-dark-dimmed.css'),
    ])
      .then(([module]) => {
        loadedHighlight = module.default;
      })
      .catch((error: unknown) => {
        highlightPromise = undefined;
        throw error;
      });
    tasks.push(highlightPromise);
  }
  if (settings.enableKatex && needsKatex(source) && (!loadedKatex || !loadedTexmath)) {
    katexPromise ??= Promise.all([import('katex'), import('markdown-it-texmath'), import('katex/dist/katex.min.css')])
      .then(([katexModule, texmathModule]) => {
        loadedKatex = katexModule.default;
        loadedTexmath = texmathModule.default;
      })
      .catch((error: unknown) => {
        katexPromise = undefined;
        throw error;
      });
    tasks.push(katexPromise);
  }
  await Promise.all(tasks);
  return currentMarkdownFeatureRuntime();
}

function estimateReadMinutes(source: string): number {
  let cjkCharacters = 0;
  let words = 0;
  WORD_TOKEN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = WORD_TOKEN.exec(source))) {
    const token = match[0];
    if (!CJK_CHARACTER.test(token)) {
      words += 1;
      continue;
    }
    for (const part of token.split(CJK_CHARACTER_SPLIT)) {
      if (!part) continue;
      if (CJK_CHARACTER.test(part)) cjkCharacters += 1;
      else if (part.replace(/^['’]+|['’]+$/gu, '')) words += 1;
    }
  }
  return Math.max(1, Math.ceil(words / 220 + cjkCharacters / 500));
}

export function renderMarkdownDocument(
  source: string,
  settings: MarkdownRenderOptions,
  runtime: MarkdownFeatureRuntime = currentMarkdownFeatureRuntime(),
): RenderedDocument {
  const renderer = getMarkdownRenderer(settings, runtime);
  const environment = {};
  const tokens = renderer.parse(source, environment);
  const rendered = renderer.renderer.render(tokens, renderer.options, environment);
  const sanitized = DOMPurify.sanitize(rendered, {
    RETURN_DOM_FRAGMENT: true,
    ADD_ATTR: [
      'target',
      'rel',
      'loading',
      'decoding',
      'allowfullscreen',
      'data-mermaid-source',
      'data-source-line-start',
      'data-source-line-end',
    ],
    ADD_TAGS: [
      ...(settings.enableHtml ? ['iframe'] : []),
      ...(settings.enableKatex ? ['math', 'semantics', 'annotation', 'mrow', 'mi', 'mo', 'mn'] : []),
    ],
    FORBID_ATTR: ['srcset', 'background', 'ping', 'srcdoc'],
    FORBID_TAGS: [
      'audio',
      'embed',
      'image',
      'feimage',
      'object',
      'source',
      'track',
      'video',
      'animate',
      'animatemotion',
      'animatetransform',
      'set',
    ],
  });
  return {
    ...prepareRenderedDocument(sanitized, settings),
    estimatedReadMinutes: estimateReadMinutes(source),
  };
}

export function renderMarkdown(
  source: string,
  settings: MarkdownRenderOptions,
  runtime?: MarkdownFeatureRuntime,
): string {
  return renderMarkdownDocument(source, settings, runtime).html;
}
