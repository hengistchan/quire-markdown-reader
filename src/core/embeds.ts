export const EMBED_SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-presentation allow-popups allow-popups-to-escape-sandbox';

export const EMBED_ALLOW = 'fullscreen; picture-in-picture';

const MIN_EMBED_HEIGHT = 160;
const MAX_EMBED_HEIGHT = 1200;
const MIN_ASPECT_RATIO = 0.3;
const MAX_ASPECT_RATIO = 4;
const MAX_TITLE_LENGTH = 200;

export interface EmbedDimensions {
  aspectRatio?: string;
  height?: number;
}

export function normalizeEmbedUrl(value: string): string | undefined {
  const cleaned = value.replace(/[\t\n\r]/gu, '').trim();
  if (!cleaned) return undefined;
  const candidate = cleaned.startsWith('//') ? `https:${cleaned}` : cleaned;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
  if (parsed.username || parsed.password || !parsed.hostname) return undefined;
  return parsed.href;
}

export function embedDisplayOrigin(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' ? parsed.origin : parsed.host;
  } catch {
    return url;
  }
}

export function normalizeEmbedTitle(value: string | null | undefined): string | undefined {
  const normalized = value?.replace(/\s+/gu, ' ').trim();
  if (!normalized) return undefined;
  return normalized.length > MAX_TITLE_LENGTH ? `${normalized.slice(0, MAX_TITLE_LENGTH - 1)}…` : normalized;
}

function parsePixelMeasure(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const match = /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/iu.exec(value);
  if (!match) return undefined;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function parseCssAspectRatio(value: string): string | undefined {
  const slashMatch = /^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/u.exec(value);
  if (slashMatch) {
    const w = Number(slashMatch[1]);
    const h = Number(slashMatch[2]);
    if (w > 0 && h > 0 && w / h >= MIN_ASPECT_RATIO && w / h <= MAX_ASPECT_RATIO) {
      return `${w} / ${h}`;
    }
    return undefined;
  }
  const singleMatch = /^\s*(\d+(?:\.\d+)?)\s*$/u.exec(value);
  if (singleMatch) {
    const ratio = Number(singleMatch[1]);
    if (ratio >= MIN_ASPECT_RATIO && ratio <= MAX_ASPECT_RATIO) return String(ratio);
  }
  return undefined;
}

function readInlineMeasure(styleText: string, property: 'width' | 'height' | 'aspect-ratio'): string | undefined {
  const pattern = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, 'iu');
  return pattern
    .exec(styleText)?.[1]
    ?.replace(/!important\s*$/iu, '')
    .trim();
}

export function parseEmbedDimensions(element: Element): EmbedDimensions {
  const styleText = element.getAttribute('style') ?? '';
  const styleAspect = readInlineMeasure(styleText, 'aspect-ratio');
  const explicitAspect = styleAspect ? parseCssAspectRatio(styleAspect) : undefined;
  const width =
    parsePixelMeasure(element.getAttribute('width')) ?? parsePixelMeasure(readInlineMeasure(styleText, 'width'));
  const rawHeight =
    parsePixelMeasure(element.getAttribute('height')) ?? parsePixelMeasure(readInlineMeasure(styleText, 'height'));

  if (explicitAspect) return { aspectRatio: explicitAspect };
  if (width && rawHeight) {
    const ratio = width / rawHeight;
    if (ratio >= MIN_ASPECT_RATIO && ratio <= MAX_ASPECT_RATIO) {
      return { aspectRatio: `${Math.round(width)} / ${Math.round(rawHeight)}` };
    }
  }
  if (rawHeight) {
    const clamped = Math.round(Math.min(MAX_EMBED_HEIGHT, Math.max(MIN_EMBED_HEIGHT, rawHeight)));
    return { height: clamped };
  }
  return {};
}
