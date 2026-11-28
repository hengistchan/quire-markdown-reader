import { describe, expect, it } from 'vitest';
import { embedDisplayOrigin, normalizeEmbedTitle, normalizeEmbedUrl, parseEmbedDimensions } from './embeds';

describe('embed helpers', () => {
  it('normalizes HTTP, HTTPS, and protocol-relative embed URLs', () => {
    expect(normalizeEmbedUrl(' https://www.youtube.com/embed/dQw4w9WgXcQ ')).toBe(
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
    );
    expect(normalizeEmbedUrl('//player.bilibili.com/player.html?bvid=BV1xx411c7mD')).toBe(
      'https://player.bilibili.com/player.html?bvid=BV1xx411c7mD',
    );
    expect(normalizeEmbedUrl('http://127.0.0.1:8080/widget')).toBe('http://127.0.0.1:8080/widget');
    expect(normalizeEmbedUrl('https:\n//example.com/embed')).toBe('https://example.com/embed');
  });

  it.each([
    '',
    '   ',
    './local.html',
    '/relative/page.html',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'chrome-extension://abcdef/viewer.html',
    'moz-extension://abcdef/viewer.html',
    'about:blank',
    'https://user:pass@example.com/embed',
  ])('rejects unsafe or non-remote embed URL: %s', (candidate) => {
    expect(normalizeEmbedUrl(candidate)).toBeUndefined();
  });

  it('formats display origins clearly while surfacing non-HTTPS schemes', () => {
    expect(embedDisplayOrigin('https://player.bilibili.com/player.html?bvid=1')).toBe('player.bilibili.com');
    expect(embedDisplayOrigin('http://127.0.0.1:3000/demo')).toBe('http://127.0.0.1:3000');
  });

  it('normalizes and truncates long embed titles', () => {
    expect(normalizeEmbedTitle('  Demo   video  ')).toBe('Demo video');
    expect(normalizeEmbedTitle('   ')).toBeUndefined();
    const longTitle = 'A'.repeat(240);
    expect(normalizeEmbedTitle(longTitle)).toHaveLength(200);
    expect(normalizeEmbedTitle(longTitle)?.endsWith('…')).toBe(true);
  });

  it('extracts safe responsive aspect ratios and clamped heights', () => {
    const createFrame = (attrs: Record<string, string>) => {
      const frame = document.createElement('iframe');
      for (const [key, value] of Object.entries(attrs)) frame.setAttribute(key, value);
      return frame;
    };

    expect(parseEmbedDimensions(createFrame({ width: '560', height: '315' }))).toEqual({ aspectRatio: '560 / 315' });
    expect(parseEmbedDimensions(createFrame({ width: '100%', height: '500' }))).toEqual({ height: 500 });
    expect(parseEmbedDimensions(createFrame({ height: '40' }))).toEqual({ height: 160 });
    expect(parseEmbedDimensions(createFrame({ height: '5000' }))).toEqual({ height: 1200 });
    expect(parseEmbedDimensions(createFrame({ style: 'aspect-ratio: 4 / 3; width: 100%;' }))).toEqual({
      aspectRatio: '4 / 3',
    });
    expect(parseEmbedDimensions(createFrame({ style: 'height: 420px !important' }))).toEqual({ height: 420 });
    expect(parseEmbedDimensions(createFrame({}))).toEqual({});
  });
});
