import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defaultSettings } from '../src/shared/defaultSettings';

async function withReader(run: (page: Page, context: BrowserContext, url: string) => Promise<void>): Promise<void> {
  const profile = await mkdtemp(join(tmpdir(), 'quire-boundaries-'));
  let context: BrowserContext | undefined;
  try {
    const extension = resolve('.output/chrome-mv3');
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      locale: 'en-US',
      viewport: { width: 1280, height: 800 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--lang=en-US'],
    });
    let [worker] = context.serviceWorkers();
    worker ??= await context.waitForEvent('serviceworker');
    await worker.evaluate(
      async (settings) => {
        await chrome.storage.local.set({ 'reader-settings': { version: 4, settings } });
      },
      { ...defaultSettings, locale: 'en', theme: 'light', autoRefresh: false },
    );
    await context.addInitScript(() => {
      chrome.permissions.request = async () => true;
      chrome.permissions.contains = async () => true;
    });
    const url = `chrome-extension://${new URL(worker.url()).host}/viewer.html`;
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Welcome to Quire', level: 1 })).toBeVisible();
    await run(page, context, url);
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
}

async function paste(page: Page, markdown: string, name = 'fixture.md'): Promise<void> {
  await page.locator('.app-shell').evaluate(
    (element, value) => {
      const data = new DataTransfer();
      data.items.add(new File([value.markdown], value.name, { type: 'text/markdown' }));
      element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    },
    { markdown, name },
  );
}

async function openRemote(page: Page, url: string): Promise<void> {
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await page.locator('.open-menu').getByRole('button', { name: 'Open URL' }).click();
  const dialog = page.getByRole('dialog', { name: 'Open Markdown from the web' });
  await dialog.getByRole('textbox', { name: 'Open URL' }).fill(url);
  await dialog.getByRole('button', { name: 'Open', exact: true }).click();
}

async function fixtureServer(run: (origin: string) => Promise<void>): Promise<void> {
  const server: Server = createServer((request, response) => {
    response.setHeader('access-control-allow-origin', '*');
    if (request.url === '/old.md') {
      response.writeHead(302, { location: '/nested/final.md' });
      response.end();
      return;
    }
    if (request.url === '/failure.md') {
      response.writeHead(500);
      response.end('fixture error');
      return;
    }
    if (request.url === '/pending.md') {
      request.on('close', () => response.destroy());
      return;
    }
    if (request.url === '/nested/mark.svg') {
      response.writeHead(200, { 'content-type': 'image/svg+xml' });
      response.end('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>');
      return;
    }
    response.writeHead(200, { 'content-type': 'text/markdown' });
    if (request.url === '/nested/final.md') {
      response.end('# Redirected\n\n![Redirect image](mark.svg)\n\n[Next relative document](next.md)');
    } else if (request.url === '/nested/next.md') {
      response.end('# Next document\n\nFinal directory link works.');
    } else {
      response.end(
        `# ${request.url?.includes('second') ? 'Second remote' : 'First remote'}\n\nRecent concurrency fixture.`,
      );
    }
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing fixture address');
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((ready) => server.close(() => ready()));
  }
}

test('blocks hidden HTML, CSS, SVG and diagram image requests when remote images are disabled', async () => {
  await withReader(async (page, context) => {
    const requests: string[] = [];
    await context.route('https://quire-privacy.invalid/**', async (route) => {
      requests.push(route.request().url());
      await route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>',
      });
    });
    await paste(
      page,
      String.raw`# Resource privacy

<div style="background-image:image-set('https://quire-privacy.invalid/css-set.svg' 1x)">Image set</div>
<div style="background-image:u\72l('https://quire-privacy.invalid/css-escape.svg')">Escaped CSS</div>
<table background="https://quire-privacy.invalid/background.svg"><tr><td>Legacy background</td></tr></table>
<input type="image" src="https://quire-privacy.invalid/input.svg">
<svg><filter id="test"><feImage href="https://quire-privacy.invalid/filter.svg"/></filter><use href="https://quire-privacy.invalid/external.svg#shape"/></svg>

![Ordinary image](https://quire-privacy.invalid/ordinary.svg)

~~~mermaid
flowchart LR
  A@{ img: "https://quire-privacy.invalid/diagram.svg", label: "Remote image" }
~~~

~~~mermaid
flowchart LR
  A["<svg><style>@import 'https://quire-privacy.invalid/diagram-style.css';</style><text>Text</text></svg>"] --> B
~~~

~~~mermaid
block-beta
  A["Text"]
  style A background-image:image-set("https://quire-privacy.invalid/block-image.svg" 1x)
~~~

~~~mermaid
%%{init: {"themeCSS": "rect { fill: url(https://quire-privacy.invalid/theme.svg); }"}}%%
flowchart LR
  A --> B
~~~

~~~mermaid
C4Context
  Person(user, "User")
  System(reader, "Reader")
  Rel(user, reader, "Read")
  UpdateRelStyle(user, reader, $lineColor="url(https://quire-privacy.invalid/c4-paint.svg)")
~~~

~~~mermaid
flowchart LR
  Safe --> Diagram
~~~`,
    );
    await expect(page.getByRole('heading', { name: 'Resource privacy' })).toBeVisible();
    await page.locator('.mermaid').last().scrollIntoViewIfNeeded();
    await expect(page.locator('.mermaid').last()).toHaveAttribute('data-resource-state', 'ready');
    await expect(page.locator('img[data-resource-src]')).toHaveAttribute('data-resource-state', 'blocked');
    for (const diagram of (await page.locator('.mermaid').all()).slice(0, -1)) {
      await diagram.scrollIntoViewIfNeeded();
      await expect(diagram).toHaveAttribute('data-resource-state', 'error');
    }
    expect(requests).toEqual([]);
    await page.getByRole('button', { name: 'Reader settings', exact: true }).click();
    await page.getByText('Advanced', { exact: true }).click();
    await page.getByRole('checkbox', { name: 'Remote images' }).click();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.getByRole('img', { name: 'Ordinary image' }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('img', { name: 'Ordinary image' })).toHaveAttribute('data-resource-state', 'ready');
    await expect.poll(() => requests.filter((url) => url.endsWith('/ordinary.svg')).length).toBe(1);
    expect(requests.filter((url) => !url.endsWith('/ordinary.svg'))).toEqual([]);
  });
});

test('keeps external Markdown iframes unloaded until clicked and mounts them inside a sandbox', async () => {
  await withReader(async (page, context) => {
    const embedRequests: string[] = [];
    await context.route('https://quire-embed.invalid/**', async (route) => {
      embedRequests.push(route.request().url());
      await route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html><body><main>Embedded fixture loaded</main></body></html>',
      });
    });

    await paste(
      page,
      '# Embed test\n\n<iframe src="https://quire-embed.invalid/player" title="Fixture embed" width="640" height="360"></iframe>',
    );
    await expect(page.getByRole('heading', { name: 'Embed test' })).toBeVisible();
    const shell = page.locator('.embed-shell');
    await expect(shell).toHaveAttribute('data-embed-state', 'blocked');
    await expect(shell).toContainText('quire-embed.invalid');
    await expect(shell).toContainText('Fixture embed');
    await expect(shell.locator('iframe')).toHaveCount(0);
    expect(embedRequests).toEqual([]);

    await shell.getByRole('button', { name: 'Load embed' }).click();
    await expect(shell).toHaveAttribute('data-embed-state', 'loaded');
    const iframe = shell.locator('iframe.embed-frame');
    await expect(iframe).toHaveAttribute('sandbox', /allow-scripts/);
    await expect(iframe).not.toHaveAttribute('sandbox', /allow-top-navigation/);
    await expect.poll(() => embedRequests.length).toBe(1);
    await expect(page.frameLocator('iframe.embed-frame').getByText('Embedded fixture loaded')).toBeVisible();

    await shell.getByRole('button', { name: 'Unload' }).click();
    await expect(shell).toHaveAttribute('data-embed-state', 'blocked');
    await expect(shell.locator('iframe')).toHaveCount(0);
  });
});

test('preserves a usable workspace after failed, cancelled and oversized document opens', async () => {
  await fixtureServer(async (origin) =>
    withReader(async (page) => {
      await page.evaluate(() => {
        Object.defineProperty(window, 'showDirectoryPicker', {
          configurable: true,
          value: async () => {
            const root = await navigator.storage.getDirectory();
            const folder = await root.getDirectoryHandle('Atomic workspace', { create: true });
            for (const [name, text] of [
              ['README.md', '# Original workspace\n\n![Local image](mark.svg)\n\n[Local next](next.md)'],
              ['next.md', '# Local next\n\nStill usable.'],
              ['mark.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>'],
            ] as const) {
              const file = await folder.getFileHandle(name, { create: true });
              const writer = await file.createWritable();
              await writer.write(text);
              await writer.close();
            }
            return folder;
          },
        });
      });
      await page.getByRole('button', { name: 'Connect a folder' }).click();
      await expect(page.getByRole('heading', { name: 'Original workspace' })).toBeVisible();
      const originalUrl = page.url();
      await expect(page.getByRole('img', { name: 'Local image' })).toHaveAttribute('src', /^blob:/);
      const imageUrl = await page.getByRole('img', { name: 'Local image' }).getAttribute('src');
      await openRemote(page, `${origin}/failure.md`);
      await expect(page.getByRole('dialog').getByRole('button', { name: 'Open', exact: true })).toBeEnabled();
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Original workspace' })).toBeVisible();
      expect(page.url()).toBe(originalUrl);
      expect(await page.evaluate(async (url) => (await fetch(url!)).ok, imageUrl)).toBe(true);
      await openRemote(page, `${origin}/pending.md`);
      await expect(page.getByRole('dialog')).toHaveAttribute('aria-busy', 'true');
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Original workspace' })).toBeVisible();
      await paste(page, 'x'.repeat(5 * 1024 * 1024 + 1), 'too-large.md');
      await expect(page.getByRole('alert')).toContainText('5 MB');
      expect(page.url()).toBe(originalUrl);
      await page.getByRole('link', { name: 'Local next' }).click();
      await expect(page.getByRole('heading', { name: 'Local next' })).toBeVisible();
      await page.getByRole('button', { name: 'Reader settings', exact: true }).click();
      await page.getByRole('checkbox', { name: /Auto refresh/ }).check();
      await page.getByRole('button', { name: 'Close settings' }).click();
      await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        const folder = await root.getDirectoryHandle('Atomic workspace');
        const file = await folder.getFileHandle('next.md');
        const writer = await file.createWritable();
        await writer.write('# Local next\n\nRefreshed after failed opens.');
        await writer.close();
      });
      await expect(page.getByText('Refreshed after failed opens.')).toBeVisible();
    }),
  );
});

test('resolves redirect resources from the final URL and synchronizes recent records across tabs', async () => {
  await fixtureServer(async (origin) =>
    withReader(async (page, context, viewerUrl) => {
      await openRemote(page, `${origin}/old.md`);
      await expect(page.getByRole('heading', { name: 'Redirected' })).toBeVisible();
      await expect(page.getByRole('img', { name: 'Redirect image' })).toHaveAttribute('data-resource-state', 'blocked');
      await page.getByRole('button', { name: 'Reader settings', exact: true }).click();
      await page.getByText('Advanced', { exact: true }).click();
      await page.getByRole('checkbox', { name: 'Remote images' }).check();
      await page.getByRole('button', { name: 'Close settings' }).click();
      await expect(page.getByRole('img', { name: 'Redirect image' })).toHaveAttribute(
        'src',
        `${origin}/nested/mark.svg`,
      );
      await page.getByRole('link', { name: 'Next relative document' }).click();
      await expect(page.getByText('Final directory link works.')).toBeVisible();
      const second = await context.newPage();
      await second.goto(viewerUrl);
      await expect(second.getByRole('heading', { name: 'Welcome to Quire' })).toBeVisible();
      await Promise.all([openRemote(page, `${origin}/first.md`), openRemote(second, `${origin}/second.md`)]);
      await expect(page.getByRole('heading', { name: 'First remote' })).toBeVisible();
      await expect(second.getByRole('heading', { name: 'Second remote' })).toBeVisible();
      await expect
        .poll(() =>
          page.evaluate(async () => {
            const stored = await chrome.storage.local.get('recent-resources');
            return (stored['recent-resources'] as { items: { url?: string }[] }).items.map((item) => item.url);
          }),
        )
        .toEqual(expect.arrayContaining([`${origin}/first.md`, `${origin}/second.md`]));
      for (const tab of [page, second]) {
        await tab.getByRole('button', { name: 'Open', exact: true }).click();
        await expect(tab.locator('.open-menu').getByRole('button', { name: /^first\.md / })).toBeVisible();
        await expect(tab.locator('.open-menu').getByRole('button', { name: /^second\.md / })).toBeVisible();
      }
    }),
  );
});

const paragraph = `${'Readable paragraph content. '.repeat(36)}\n\n`;
const largeHeader = '# Large document\n\n';
const largeDocument =
  largeHeader + paragraph.repeat(Math.floor((5 * 1024 * 1024 - largeHeader.length) / paragraph.length));
const performanceFixtures = [
  {
    name: '5 MiB paragraphs',
    markdown: largeDocument,
    selector: '.markdown-body > p',
    count: Math.floor((5 * 1024 * 1024 - largeHeader.length) / paragraph.length),
    budget: 8_000,
  },
  {
    name: '5 MiB short paragraphs',
    markdown: largeHeader + `${'a'.repeat(78)}\n\n`.repeat(65_535),
    selector: '.markdown-body > p',
    count: 65_535,
    budget: 8_000,
  },
  {
    name: '500 code blocks',
    markdown:
      '# Code fixture\n\n' + Array.from({ length: 500 }, (_, i) => `~~~js\nconst value${i} = ${i};\n~~~`).join('\n\n'),
    selector: '.markdown-body pre',
    count: 500,
    budget: 5_000,
  },
  {
    name: '100 diagrams',
    markdown:
      '# Diagram fixture\n\n' +
      Array.from({ length: 100 }, (_, i) => `~~~mermaid\nflowchart LR\n A${i} --> B${i}\n~~~`).join('\n\n'),
    selector: '.markdown-body .mermaid',
    count: 100,
    budget: 5_000,
  },
  {
    name: '1000 images',
    markdown:
      '# Image fixture\n\n' +
      Array.from({ length: 1000 }, (_, i) => `![Image ${i}](https://quire-privacy.invalid/${i}.svg)`).join('\n\n'),
    selector: '.markdown-body img',
    count: 1000,
    budget: 5_000,
  },
];

for (const fixture of performanceFixtures) {
  test(`keeps ${fixture.name} within the installed-reader performance guardrail`, async () => {
    await withReader(async (page) => {
      const started = performance.now();
      await paste(page, fixture.markdown);
      await expect(page.locator(fixture.selector)).toHaveCount(fixture.count);
      const layout = await page
        .locator('.markdown-body')
        .evaluate((element) => ({ height: element.scrollHeight, width: element.getBoundingClientRect().width }));
      const elapsed = Math.round(performance.now() - started);
      expect(layout.height).toBeGreaterThan(0);
      expect(layout.width).toBeGreaterThan(0);
      expect(elapsed).toBeLessThan(fixture.budget);
      const interactionStart = performance.now();
      await page.locator('.navigation-rail').getByRole('button', { name: 'Command center' }).click();
      await expect(page.getByRole('dialog', { name: 'Command center' }).getByRole('combobox')).toBeFocused();
      const interactionMs = Math.round(performance.now() - interactionStart);
      expect(interactionMs).toBeLessThan(2_000);
      await page.keyboard.press('Escape');
      if (fixture.name.startsWith('5 MiB')) {
        await expect(page.getByText('This is a large document; rendering may take a moment.')).toBeVisible();
        expect(
          await page
            .locator('.markdown-body > p')
            .last()
            .evaluate((element) => getComputedStyle(element).contentVisibility),
        ).toBe('auto');
      }
      if (fixture.name === '100 diagrams') {
        await page.locator('.mermaid').last().scrollIntoViewIfNeeded();
        await expect(page.locator('.mermaid').last()).toHaveAttribute('data-resource-state', 'ready');
      }
      const measurement = {
        fixture: fixture.name,
        bytes: Buffer.byteLength(fixture.markdown),
        elapsedMs: elapsed,
        interactionMs,
        budgetMs: fixture.budget,
        ...layout,
      };
      const measurementPath = test.info().outputPath('performance.json');
      await writeFile(measurementPath, JSON.stringify(measurement, null, 2));
      await test.info().attach('performance-measurement', { path: measurementPath, contentType: 'application/json' });
    });
  });
}
