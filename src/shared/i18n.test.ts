import { describe, expect, it } from 'vitest';
import { createTranslator, getLoadedLocaleMessages, loadTranslator, resolveLocale } from './i18n';

describe('reader localization', () => {
  it('resolves Chinese browser locales and defaults other systems to English', () => {
    expect(resolveLocale('system', 'zh-Hans-CN')).toBe('zh-CN');
    expect(resolveLocale('system', 'en-GB')).toBe('en');
    expect(resolveLocale('en', 'zh-CN')).toBe('en');
  });

  it('provides complete English messages synchronously and loads Chinese messages on demand', async () => {
    expect(createTranslator('en')('openFolder')).toBe('Open folder');
    expect(createTranslator('en')('localFile')).toBe('Local file');

    const zh = await loadTranslator('zh-CN');
    expect(zh('openFolder')).toBe('打开文件夹');
    expect(zh('privateByDesign')).toBeTruthy();
    expect(zh('localFile')).toBe('本地文件');
    expect(zh('welcomeDocument')).toContain('# 欢迎使用 Quire');
    expect(zh('remoteTooLarge')).toContain('5 MB');
    expect(getLoadedLocaleMessages('zh-CN')).toBeDefined();
    expect(createTranslator('zh-CN')('openFolder')).toBe('打开文件夹');
  });
});
