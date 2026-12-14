import { describe, expect, it } from 'vitest';
import {
  getMarkdownRenderer,
  loadMarkdownFeatureRuntime,
  needsKatex,
  renderMarkdown,
  renderMarkdownDocument,
  renderPlainText,
  renderPlainTextDocument,
} from './markdown';
import { defaultSettings } from '../shared/defaultSettings';

function fragment(html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content;
}

describe('renderMarkdown', () => {
  it('renders headings, task lists, and anchored outline targets', () => {
    const html = renderMarkdown('# Hello world\n\n- [x] Read it', defaultSettings);
    expect(html).toContain('id="hello-world"');
    expect(html).toContain('data-source-line-start="1"');
    expect(html).toContain('data-source-line-end="1"');
    expect(html).toContain('task-list-item');
    expect(html).toContain('checked');
  });

  it('collects headings and reading time with the rendered source positions', () => {
    const rendered = renderMarkdownDocument('# First *heading*\n\n## Second `heading`', defaultSettings);

    expect(rendered.headings).toEqual([
      { id: 'first-heading', text: 'First heading', level: 1, sourceLine: 1 },
      { id: 'second-heading', text: 'Second heading', level: 2, sourceLine: 3 },
    ]);
    expect(rendered.estimatedReadMinutes).toBe(1);
  });

  it('includes HTML headings in document order with source lines and readable inline text', () => {
    const source = '<section>\n<h1>HTML\nHeading</h1>\n<p>Read <em>this</em>.</p>\n</section>\n\n## Markdown';
    const rendered = renderMarkdownDocument(source, defaultSettings);
    expect(rendered.headings).toEqual([
      { id: 'html-heading', text: 'HTML Heading', level: 1, sourceLine: 2 },
      { id: 'markdown', text: 'Markdown', level: 2, sourceLine: 7 },
    ]);
    const document = fragment(rendered.html);
    expect(document.querySelector('h1')?.getAttribute('data-source-line-end')).toBe('3');
    expect(document.querySelector('p')?.getAttribute('data-source-line-start')).toBe('4');
    expect(document.querySelector('p')?.getAttribute('data-source-line-end')).toBe('4');
    expect(document.querySelector('h1')?.getAttribute('tabindex')).toBe('-1');
  });

  it('keeps HTML and Markdown heading IDs unique and stable while preserving other anchors', () => {
    const source =
      '<div id="shared">Other anchor</div>\n\n<h1 id="shared">HTML</h1>\n\n# Shared\n\n<h2 id="shared">Duplicate</h2>\n\n# Shared';
    const rendered = renderMarkdownDocument(source, defaultSettings);
    expect(rendered.headings.map((heading) => heading.id)).toEqual(['shared-1', 'shared-2', 'shared-3', 'shared-4']);
    expect(renderMarkdownDocument(source, defaultSettings).headings).toEqual(rendered.headings);
    const document = fragment(rendered.html);
    expect(document.querySelector('div')?.id).toBe('shared');
    expect([...document.querySelectorAll('a.header-anchor')].map((anchor) => anchor.getAttribute('href'))).toEqual([
      '#shared-2',
      '#shared-4',
    ]);
  });

  it('gives empty and inline HTML headings usable targets without indexing code examples', () => {
    const source = '# !!!\n\nParagraph\n<h2>Inline <em>heading</em></h2>\n\n```html\n<h1>Example</h1>\n```';
    const rendered = renderMarkdownDocument(source, defaultSettings);
    expect(rendered.headings).toEqual([
      { id: 'heading-1', text: '!!!', level: 1, sourceLine: 1 },
      { id: 'inline-heading', text: 'Inline heading', level: 2, sourceLine: 4 },
    ]);
  });

  it('keeps tag-shaped text inside raw HTML text areas literal', () => {
    const rendered = renderMarkdownDocument('<textarea><h1>Example</h1></textarea>', defaultSettings);
    expect(fragment(rendered.html).querySelector('textarea')?.textContent).toBe('<h1>Example</h1>');
    expect(rendered.headings).toEqual([]);
  });

  it('estimates mixed Chinese, Japanese, Korean, and English reading time', () => {
    expect(renderPlainTextDocument('汉あカ한'.repeat(250)).estimatedReadMinutes).toBe(2);
    expect(renderPlainTextDocument('中文。'.repeat(250) + ' word'.repeat(220)).estimatedReadMinutes).toBe(2);
    expect(renderPlainTextDocument('word '.repeat(441)).estimatedReadMinutes).toBe(3);
    expect(renderPlainTextDocument('').estimatedReadMinutes).toBe(1);
  });

  it('reuses renderer instances for the same feature combination', () => {
    expect(getMarkdownRenderer(defaultSettings)).toBe(getMarkdownRenderer({ ...defaultSettings }));
    expect(getMarkdownRenderer(defaultSettings)).not.toBe(
      getMarkdownRenderer({ ...defaultSettings, enableMermaid: false }),
    );
  });

  it('sanitizes scripts even when raw HTML is enabled', () => {
    const html = renderMarkdown('<script>alert(1)</script><p onclick="bad()">Safe</p>', {
      ...defaultSettings,
      enableHtml: true,
    });
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onclick');
    expect(html).toContain('Safe');
  });

  it('renders sanitized GitHub README HTML with the default settings', () => {
    const html = renderMarkdown(
      `
<h1 align="center">
  <img src="Meta.png" alt="Meta Kennel" width="200">
  <br>Meta Kernel<br>
</h1>

<h3 align="center">Another Mihomo Kernel.</h3>
`,
      defaultSettings,
    );

    expect(fragment(html).querySelector('h1')?.getAttribute('align')).toBe('center');
    expect(html).toContain('data-resource-src="Meta.png"');
    expect(html).not.toContain(' src="Meta.png"');
    expect(html).toContain('alt="Meta Kennel"');
    expect(html).toContain('width="200"');
    expect(fragment(html).querySelector('h1')?.querySelectorAll('br')).toHaveLength(2);
    expect(fragment(html).querySelector('h1')?.textContent).toContain('Meta Kernel');
    expect(fragment(html).querySelector('h3')?.textContent).toBe('Another Mihomo Kernel.');
  });

  it('respects an explicit preference to display raw HTML as source', () => {
    const html = renderMarkdown('<h1>Meta Kernel</h1>', { ...defaultSettings, enableHtml: false });
    expect(html).toContain('&lt;h1&gt;Meta Kernel&lt;/h1&gt;');
    expect(html).not.toContain('<h1>');
  });

  it('repairs smart-quoted raw HTML attributes and Markdown-wrapped URLs', () => {
    const html = renderMarkdown(
      `
<h1 align=“center”> <img src=“Meta.png” alt=“Meta Kennel” width=“200”> <br>Meta Kernel<br> </h1>

<h3 align=“center”>Another Mihomo Kernel.</h3>

<p align=“center”> <a href=“[Report](https://goreportcard.com/report/github.com/MetaCubeX/mihomo)”> <img src=“[Badge](https://goreportcard.com/badge/github.com/MetaCubeX/mihomo?style=flat-square)”> </a> </p>
`,
      {
        ...defaultSettings,
        enableHtml: true,
      },
    );

    expect(fragment(html).querySelector('h1')?.getAttribute('align')).toBe('center');
    expect(html).toContain('data-resource-src="Meta.png"');
    expect(html).toContain('alt="Meta Kennel"');
    expect(html).toContain('width="200"');
    expect(fragment(html).querySelector('h3')?.textContent).toBe('Another Mihomo Kernel.');
    expect(html).toContain('href="https://goreportcard.com/report/github.com/MetaCubeX/mihomo"');
    expect(html).toContain(
      'data-resource-src="https://goreportcard.com/badge/github.com/MetaCubeX/mihomo?style=flat-square"',
    );
    expect(html).not.toContain('[Report]');
    expect(html).not.toContain('[Badge]');
  });

  it('keeps malformed URL repairs inside the existing sanitizer boundary', () => {
    const html = renderMarkdown('<a href=“[Unsafe](javascript:alert(1))”>Unsafe</a>', {
      ...defaultSettings,
      enableHtml: true,
    });
    expect(fragment(html).querySelector('a')?.textContent).toBe('Unsafe');
    expect(fragment(html).querySelector('a')?.hasAttribute('href')).toBe(false);
    expect(html).not.toContain('javascript:');
  });

  it('does not repair HTML examples inside code fences', () => {
    const html = renderMarkdown('```html\n<img src=“[Badge](https://example.com/badge.svg)”>\n```', {
      ...defaultSettings,
      enableHtml: true,
    });
    expect(html).toContain('“[Badge]');
    expect(html).toContain('badge.svg)”');
  });

  it('marks Mermaid fences without exposing their source as HTML', () => {
    const html = renderMarkdown('```mermaid\ngraph TD\nA-->B\n```', defaultSettings);
    expect(html).toContain('class="mermaid"');
    expect(html).toContain('data-mermaid-source');
    expect(html).not.toContain('<script>');
  });

  it('renders KaTeX expressions after loading the optional mathematics runtime', async () => {
    const source = 'The answer is $x^2$.';
    const runtime = await loadMarkdownFeatureRuntime(source, defaultSettings);
    const html = renderMarkdown(source, defaultSettings, runtime);
    expect(html).toContain('katex');
  });

  it('keeps mathematical headings readable and renders fractions with the upgraded mathematics runtime', async () => {
    const source = '## Formula $x^2$\n\n$$\\frac{1}{2} + \\sqrt{x}$$';
    const runtime = await loadMarkdownFeatureRuntime(source, defaultSettings);
    const rendered = renderMarkdownDocument(source, defaultSettings, runtime);
    expect(rendered.headings).toEqual([{ id: 'formula-x2', text: 'Formula x^2', level: 2, sourceLine: 1 }]);
    expect(fragment(rendered.html).querySelector('.katex-display .mfrac')).not.toBeNull();
    expect(fragment(rendered.html).querySelector('.katex-display .sqrt')).not.toBeNull();
  });

  it('highlights fenced code after loading the optional syntax runtime', async () => {
    const source = '```ts\nconst answer = 42;\n```';
    const runtime = await loadMarkdownFeatureRuntime(source, defaultSettings);
    const html = renderMarkdown(source, defaultSettings, runtime);
    expect(html).toContain('hljs-keyword');
    expect(html).toContain('hljs-number');
  });

  it.each([
    ['HTTPS', 'https://example.com'],
    ['protocol-relative', '//example.com/readme.md'],
    ['email', 'mailto:hello@example.com'],
  ])('opens %s links without exposing the viewer tab', (_label, href) => {
    const html = renderMarkdown(`[Example](${href})`, defaultSettings);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it.each(['#chapter', 'guide.md#intro', '../README.md', '/images/example.png'])(
    'keeps internal link %s in the viewer tab',
    (href) => {
      const html = renderMarkdown(`[Internal](${href})`, defaultSettings);
      expect(html).not.toContain('target="_blank"');
      expect(html).not.toContain('rel="noopener noreferrer"');
    },
  );

  it('marks document images for lazy asynchronous decoding', () => {
    const html = renderMarkdown('![Diagram](./diagram.png)', defaultSettings);
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('decoding="async"');
    expect(html).toContain('data-resource-src="./diagram.png"');
    expect(html).not.toContain(' src="./diagram.png"');
  });

  it('blocks remote image URLs before sanitized HTML enters the live document', () => {
    const html = renderMarkdown('![Tracking pixel](https://example.com/pixel.png)', {
      ...defaultSettings,
      loadRemoteImages: false,
    });
    expect(html).toContain('data-resource-src="https://example.com/pixel.png"');
    expect(html).toContain('data-resource-state="blocked"');
    expect(html).not.toContain(' src="https://example.com/pixel.png"');
  });

  it('removes raw HTML media elements that could initiate uncontrolled requests', () => {
    const html = renderMarkdown(
      `
<video src="https://example.com/video.mp4" poster="https://example.com/poster.png"></video>
<svg><image href="https://example.com/pixel.png"></image></svg>
`,
      {
        ...defaultSettings,
        enableHtml: true,
        loadRemoteImages: false,
      },
    );
    expect(html).not.toContain('<video');
    expect(html).not.toContain('<image');
    expect(html).not.toContain('example.com');
  });

  it.each([
    'background-image: image-set("https://example.com/pixel.png" 1x)',
    'background-image: -webkit-image-set("https://example.com/pixel.png" 1x)',
    'background-image: u\\72l(https://example.com/pixel.png)',
    '--resource: url(https://example.com/pixel.png); background-image: var(--resource)',
    'background-image: url(https://example.com/pixel.png)',
  ])('strips CSS resource declarations while preserving safe inline formatting: %s', (style) => {
    for (const loadRemoteImages of [false, true]) {
      const document = fragment(
        renderMarkdown(`<div style='color: red; margin: 2px; ${style}'>Safe</div>`, {
          ...defaultSettings,
          loadRemoteImages,
        }),
      );
      const element = document.querySelector('div')!;
      expect(element.style.color).toBe('red');
      expect(element.style.margin).toBe('2px');
      expect(element.getAttribute('style')).not.toMatch(/pixel|image-set|var\(|\\/u);
    }
  });

  it('removes SVG and legacy HTML resource channels but keeps local SVG painting', () => {
    const html = renderMarkdown(
      `
<svg><filter id="filter"><feImage href="https://example.com/filter.png"/></filter>
<defs><linearGradient id="gradient"><stop offset="0" stop-color="red"/></linearGradient></defs>
<use href="https://example.com/diagram.svg#shape"/>
<rect fill="url(#gradient)" stroke="url(https://example.com/stroke.svg)"/></svg>
<input type="image" src="https://example.com/button.png">
<table background="https://example.com/background.png"><tr><td>Table</td></tr></table>
`,
      defaultSettings,
    );
    const document = fragment(html);
    expect(document.querySelector('feImage')).toBeNull();
    expect(document.querySelector('[src], [background]')).toBeNull();
    expect(document.querySelector('use')?.hasAttribute('href')).not.toBe(true);
    expect(document.querySelector('rect')?.getAttribute('fill')).toBe('url(#gradient)');
    expect(document.querySelector('rect')?.hasAttribute('stroke')).toBe(false);
    expect(html).not.toContain('https://example.com');
  });

  it.each(['http:example.com/pixel.png', 'https:\n//example.com/pixel.png', ' https://example.com/pixel.png '])(
    'normalizes browser URL syntax before applying image policy: %s',
    (source) => {
      const document = fragment(renderMarkdown(`<img src="${source}" data-resource-state="ready">`, defaultSettings));
      const image = document.querySelector('img')!;
      expect(image.dataset.resourceSrc).toMatch(/^https?:\/\/example\.com\/pixel\.png$/u);
      expect(image.dataset.resourceState).toBe('blocked');
      expect(image.hasAttribute('src')).toBe(false);
    },
  );

  it('applies the same policy to source-provided image resource attributes', () => {
    const document = fragment(
      renderMarkdown(
        '<img data-resource-src="http:example.com/pixel.png" data-resource-state="ready">',
        defaultSettings,
      ),
    );
    expect(document.querySelector('img')?.dataset.resourceState).toBe('blocked');
    expect(document.querySelector('img')?.dataset.resourceSrc).toBe('http://example.com/pixel.png');
  });

  it('converts external HTTP/HTTPS and protocol-relative iframes into unloaded placeholders', () => {
    const html = renderMarkdown(
      `
<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="Demo player" width="560" height="315" allowfullscreen></iframe>

<p><iframe src="//player.bilibili.com/player.html?bvid=BV1xx411c7mD" style="height: 480px; background-image: url(https://evil.example/px.png)"></iframe></p>
`,
      defaultSettings,
    );
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('evil.example');

    const doc = fragment(html);
    const embeds = [...doc.querySelectorAll<HTMLElement>('.embed-shell')];
    expect(embeds).toHaveLength(2);
    expect(embeds[0]?.dataset.embedSrc).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');
    expect(embeds[0]?.dataset.embedState).toBe('blocked');
    expect(embeds[0]?.dataset.embedTitle).toBe('Demo player');
    expect(embeds[0]?.dataset.embedAspect).toBe('560 / 315');
    expect(embeds[0]?.getAttribute('data-source-line-start')).toBe('2');

    expect(embeds[1]?.dataset.embedSrc).toBe('https://player.bilibili.com/player.html?bvid=BV1xx411c7mD');
    expect(embeds[1]?.dataset.embedHeight).toBe('480');
    expect(embeds[1]?.hasAttribute('style')).toBe(false);
    expect(doc.querySelector('p')).toBeNull();
  });

  it('strips unsafe iframe sources, srcdoc, SVG-nested iframes, and spoofed embed attributes', () => {
    const html = renderMarkdown(
      `
<iframe src="javascript:alert(1)"></iframe>
<iframe src="data:text/html,<script>alert(1)</script>"></iframe>
<iframe src="file:///etc/passwd"></iframe>
<iframe src="./local.html"></iframe>
<iframe srcdoc="<p>Inline</p>"></iframe>
<svg><foreignObject><iframe src="https://example.com/svg-embed"></iframe></foreignObject></svg>
<div class="embed-shell" data-embed-src="https://spoofed.example/embed" data-embed-state="loaded">Spoofed</div>
`,
      defaultSettings,
    );
    const doc = fragment(html);
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('srcdoc');
    expect(doc.querySelector('.embed-shell')).toBeNull();
    expect(doc.querySelector('[data-embed-src]')).toBeNull();
    expect(doc.querySelector('div')?.textContent).toBe('Spoofed');
  });

  it('renders iframe tags literally when raw HTML is disabled', () => {
    const html = renderMarkdown('<iframe src="https://example.com/embed"></iframe>', {
      ...defaultSettings,
      enableHtml: false,
    });
    expect(html).toContain('&lt;iframe');
    expect(fragment(html).querySelector('.embed-shell')).toBeNull();
  });

  it('renders imported page text literally instead of interpreting Markdown or HTML', () => {
    const html = renderPlainText('# Heading\n* not emphasis *\n<script>alert(1)</script>');
    expect(html).not.toContain('<h1');
    expect(html).not.toContain('<em>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('# Heading');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('data-source-line-start="1"');
  });
});

describe('needsKatex', () => {
  it('avoids loading KaTeX for isolated currency values and shell variables', () => {
    expect(needsKatex('Total cost is $100 today.')).toBe(false);
    expect(needsKatex('Between $10 and $20 per month.')).toBe(false);
    expect(needsKatex('Export $HOME and $PATH in your shell.')).toBe(false);
    expect(needsKatex('Escaped \\$x\\$ should not trigger math.')).toBe(false);
  });

  it('detects paired inline and display math delimiters', () => {
    expect(needsKatex('Energy is $E = mc^2$.')).toBe(true);
    expect(needsKatex('Single variable $x$ works.')).toBe(true);
    expect(needsKatex('$$\n\\int_0^1 x^2 dx\n$$')).toBe(true);
    expect(needsKatex('Inline display $$a^2 + b^2 = c^2$$.')).toBe(true);
  });
});
