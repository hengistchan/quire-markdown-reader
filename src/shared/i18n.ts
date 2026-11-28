import { en, type LocaleMessages, type TranslationKey } from './locales/en';

export type AppLocale = 'en' | 'zh-CN';
export type { LocaleMessages, TranslationKey };
export type Translator = (key: TranslationKey) => string;

const loadedLocales = new Map<AppLocale, LocaleMessages>([['en', en]]);
const pendingLocales = new Map<AppLocale, Promise<LocaleMessages>>();

export function resolveLocale(preference: 'system' | AppLocale, browserLocale = navigator.language): AppLocale {
  if (preference !== 'system') return preference;
  return browserLocale.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
}

export function getLoadedLocaleMessages(locale: AppLocale): LocaleMessages | undefined {
  return loadedLocales.get(locale);
}

export function loadLocaleMessages(locale: AppLocale): Promise<LocaleMessages> {
  const cached = loadedLocales.get(locale);
  if (cached) return Promise.resolve(cached);
  const pending = pendingLocales.get(locale);
  if (pending) return pending;
  const load = import('./locales/zh-CN')
    .then((module) => {
      loadedLocales.set(locale, module.zhCN);
      pendingLocales.delete(locale);
      return module.zhCN;
    })
    .catch((error: unknown) => {
      pendingLocales.delete(locale);
      throw error;
    });
  pendingLocales.set(locale, load);
  return load;
}

export function createTranslator(locale: AppLocale, messages?: LocaleMessages): Translator {
  const dictionary = messages ?? loadedLocales.get(locale) ?? en;
  return (key) => dictionary[key];
}

export async function loadTranslator(locale: AppLocale): Promise<Translator> {
  const messages = await loadLocaleMessages(locale);
  return createTranslator(locale, messages);
}
