import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { defaultSettings } from '../src/shared/defaultSettings';

const extensionPath = resolve('.output/chrome-mv3');

async function captureLayout(page: Page, name: string, width: number, height: number): Promise<void> {
  const directory = process.env.QUIRE_LAYOUT_ARTIFACT_DIR;
  if (!directory || width !== 320 || height !== 400) return;
  await mkdir(directory, { recursive: true });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let lastScroll = scrollY;
        let stableFrames = 0;
        const check = () => {
          stableFrames = scrollY === lastScroll ? stableFrames + 1 : 0;
          lastScroll = scrollY;
          if (stableFrames >= 8) resolve();
          else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
  );
  await page.screenshot({ path: join(directory, `${name}-${width}x${height}.png`), animations: 'disabled' });
}

async function installWorkspace(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const write = async (handle: FileSystemFileHandle, contents: string) => {
      const writable = await handle.createWritable();
      await writable.write(contents);
      await writable.close();
    };
    Object.defineProperty(window, 'showDirectoryPicker', {
      configurable: true,
      value: async () => {
        const root = await navigator.storage.getDirectory();
        const workspace = await root.getDirectoryHandle('Layout Workspace', { create: true });
        const docs = await workspace.getDirectoryHandle('docs', { create: true });
        await write(await workspace.getFileHandle('README.md', { create: true }), '# Layout Home\n\nHome document.');
        await write(
          await docs.getFileHandle('guide.md', { create: true }),
          '# Layout Guide\n\nalpha alpha alpha\n\n## Section 1\n\nFirst section.\n\n## Section 2\n\nSecond section.',
        );
        return workspace;
      },
    });
  });
}

async function withReader(
  viewport: { width: number; height: number },
  run: (page: Page) => Promise<void>,
): Promise<void> {
  const profile = await mkdtemp(join(tmpdir(), 'quire-layout-'));
  let context: BrowserContext | undefined;
  try {
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      locale: 'en-US',
      viewport,
      reducedMotion: 'reduce',
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`, '--lang=en-US'],
    });
    let [worker] = context.serviceWorkers();
    worker ??= await context.waitForEvent('serviceworker');
    await worker.evaluate(
      async (settings) => {
        await chrome.storage.local.set({ 'reader-settings': { version: 4, settings } });
      },
      { ...defaultSettings, locale: 'en', theme: 'light', autoRefresh: false, enableMermaid: false },
    );
    const page = context.pages()[0] ?? (await context.newPage());
    await installWorkspace(page);
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/viewer.html`);
    await run(page);
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
}

for (const width of [320, 375, 720]) {
  for (const height of [400, 600]) {
    test(`reader controls remain usable at ${width}x${height}`, async () => {
      await withReader({ width, height }, async (page) => {
        const welcome = page.getByRole('region', { name: 'Start reading' });
        await expect(welcome.getByRole('button', { name: 'Choose a file' })).toBeVisible();
        await expect(welcome.getByRole('button', { name: 'Connect a folder' })).toBeVisible();
        await expect(welcome.getByRole('button', { name: 'Open a web URL' })).toBeVisible();

        const openTrigger = page.getByRole('button', { name: 'Open', exact: true });
        await openTrigger.click();
        const menu = page.locator('.open-menu');
        await expect(menu).toBeVisible();
        expect(
          await menu.evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            return bounds.left >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight;
          }),
        ).toBe(true);
        await page.keyboard.press('Escape');
        await captureLayout(page, 'welcome', width, height);
        await expect(openTrigger).toBeFocused();

        await welcome.getByRole('button', { name: 'Connect a folder' }).click();
        await expect(page.getByRole('heading', { name: /Layout Home/, level: 1 })).toBeVisible();
        await expect(page.locator('.file-row[aria-current="page"]')).toContainText('README.md');
        await expect(page.locator('.folder-row')).toHaveAttribute('aria-expanded', 'true');
        const fileFilter = page.getByRole('textbox', { name: 'Filter files…' });
        await fileFilter.fill('nothing-matches-this-file');
        await expect(page.getByText('No matching files.', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Clear filter' }).click();
        await expect(fileFilter).toHaveValue('');
        await expect(page.locator('.file-row')).toHaveCount(2);
        await page.getByRole('button', { name: 'guide.md', exact: true }).click();
        await expect(page.getByRole('heading', { name: /Layout Guide/, level: 1 })).toBeVisible();
        await expect(page.locator('.context-panel')).toHaveCount(0);

        await page.getByRole('button', { name: 'Toggle file workspace' }).click();
        await expect(page.locator('.file-row[aria-current="page"]')).toContainText('guide.md');
        await page.getByRole('button', { name: 'Close sidebar' }).click();
        await expect(page.locator('.context-panel')).toHaveCount(0);
        await page.getByRole('button', { name: 'Toggle document outline' }).click();
        await page.locator('.outline-navigation').getByRole('button', { name: 'Section 2', exact: true }).click();
        await expect(page.locator('.context-panel')).toHaveCount(0);
        await expect(page.locator('.markdown-body h2').filter({ hasText: 'Section 2' })).toBeFocused();
        await expect(page.locator('.markdown-body h2').filter({ hasText: 'Section 2' })).toBeInViewport();
        await captureLayout(page, 'focused-reader', width, height);

        const commandTrigger = page.locator('.navigation-rail').getByRole('button', { name: 'Command center' });
        await commandTrigger.click();
        const command = page.getByRole('dialog', { name: 'Command center' });
        const input = command.getByRole('combobox');
        await expect(input).toBeFocused();
        await page.keyboard.press('ArrowDown');
        await expect(input).toBeFocused();
        await page.keyboard.type('dark');
        await expect(input).toHaveValue('dark');
        await expect(input).toBeFocused();
        await expect(command.getByRole('option', { selected: true })).toContainText('Use dark theme');
        await page.mouse.click(8, height - 8);
        await expect(command).toHaveCount(0);
        await expect(commandTrigger).toBeFocused();

        await commandTrigger.click();
        const results = page.locator('.command-results');
        await results.hover();
        await page.mouse.wheel(0, 1000);
        const lastOption = page.getByRole('dialog', { name: 'Command center' }).getByRole('option').last();
        await expect
          .poll(() =>
            lastOption.evaluate((element) => {
              const bounds = element.getBoundingClientRect();
              const scroller = element.closest('.command-results')!.getBoundingClientRect();
              return (
                bounds.top >= scroller.top - 1 && bounds.bottom <= scroller.bottom + 1 && bounds.bottom <= innerHeight
              );
            }),
          )
          .toBe(true);
        await expect(lastOption).toContainText('Reader settings');
        await captureLayout(page, 'command-last-option', width, height);
        await lastOption.click();
        const settings = page.getByRole('dialog', { name: 'Reader settings' });
        await expect(settings).toBeVisible();
        await expect(settings.getByRole('button', { name: 'Light', exact: true })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        await settings.getByRole('button', { name: 'Dark', exact: true }).click();
        await expect(settings.getByRole('button', { name: 'Dark', exact: true })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        await expect(settings.getByRole('button', { name: 'Light', exact: true })).toHaveAttribute(
          'aria-pressed',
          'false',
        );
        const families = await settings.locator('.font-choice').evaluate((element) => {
          const serif = element.querySelector('.font-preview-serif')!;
          const sans = element.querySelector('.font-preview-sans')!;
          return [getComputedStyle(serif).fontFamily, getComputedStyle(sans).fontFamily];
        });
        expect(families[0]).not.toBe(families[1]);
        await expect(settings.getByRole('button', { name: 'Sans', exact: true })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        await settings.getByRole('button', { name: 'Serif', exact: true }).click();
        await expect(settings.getByRole('button', { name: 'Serif', exact: true })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        await captureLayout(page, 'settings', width, height);
        await settings.getByRole('button', { name: 'Close settings' }).click();

        await commandTrigger.click();
        await page.getByRole('combobox').fill('alpha');
        const matches = page.locator('.command-row.document-match');
        await expect(matches).toHaveCount(3);
        await matches.nth(1).click();
        const mark = page.locator('mark[data-quire-search-hit]');
        await expect(mark).toHaveText('alpha');
        expect(await mark.evaluate((element) => element.previousSibling?.textContent)).toBe('alpha ');
      });
    });
  }
}

test('opens and navigates the supported 5000-file OPFS workspace boundary', async () => {
  test.setTimeout(120_000);
  await withReader({ width: 1280, height: 800 }, async (page) => {
    const preparationMs = await page.evaluate(async () => {
      const started = performance.now();
      const root = await navigator.storage.getDirectory();
      const workspace = await root.getDirectoryHandle('Large Layout Workspace', { create: true });
      const write = async (handle: FileSystemFileHandle, contents: string) => {
        const writable = await handle.createWritable();
        await writable.write(contents);
        await writable.close();
      };
      await write(
        await workspace.getFileHandle('README.md', { create: true }),
        '# Large Workspace Ready\n\nREADME body.',
      );
      for (let first = 1; first < 5000; first += 32) {
        await Promise.all(
          Array.from({ length: Math.min(32, 5000 - first) }, (_, index) =>
            workspace.getFileHandle(`note-${String(first + index).padStart(4, '0')}.md`, { create: true }),
          ),
        );
      }
      await write(await workspace.getFileHandle('note-4999.md'), '# Last Workspace File\n\nBoundary content.');
      Object.defineProperty(window, 'showDirectoryPicker', { configurable: true, value: async () => workspace });
      return Math.round(performance.now() - started);
    });
    const openedAt = Date.now();
    await page.getByRole('region', { name: 'Start reading' }).getByRole('button', { name: 'Connect a folder' }).click();
    await expect(page.getByRole('heading', { name: /Large Workspace Ready/, level: 1 })).toBeVisible();
    await expect(page.locator('.file-row')).toHaveCount(5000);
    const openMs = Date.now() - openedAt;
    if (process.env.QUIRE_LAYOUT_ARTIFACT_DIR) {
      await writeFile(
        join(process.env.QUIRE_LAYOUT_ARTIFACT_DIR, 'workspace-boundary-performance.json'),
        JSON.stringify({ fileCount: 5000, preparationMs, openMs }, null, 2),
      );
    }
    await test.info().attach('workspace-boundary-performance', {
      body: JSON.stringify({ fileCount: 5000, preparationMs, openMs }),
      contentType: 'application/json',
    });
    expect(openMs, 'opening excludes OPFS preparation time').toBeLessThan(10_000);

    const fileFilter = page.getByRole('textbox', { name: 'Filter files…' });
    await fileFilter.fill('note-4999');
    await expect(page.locator('.file-row')).toHaveCount(1);
    await page.getByRole('button', { name: 'note-4999.md', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Last Workspace File/, level: 1 })).toBeVisible();
    await expect(page.locator('.file-row[aria-current="page"]')).toContainText('note-4999.md');
    await page.getByRole('button', { name: 'Toggle file workspace' }).click();
    await expect(page.locator('.context-panel')).toHaveCount(0);
    await page.getByRole('button', { name: 'Toggle file workspace' }).click();
    await expect(fileFilter).toBeVisible();
    await fileFilter.fill('');
    await expect(page.locator('.file-row')).toHaveCount(5000);
  });
});
