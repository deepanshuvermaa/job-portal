import { use } from 'react';
import type { Language, Translation } from '../types';
import { DICTIONARY_LOADERS } from './stringModules';

/** Dictionaries fetched so far. Only the active language is loaded; the other arrives on switch. */
export const translations: Partial<Record<Language, Translation>> = {};

const pending: Partial<Record<Language, Promise<void>>> = {};

export const isLoaded = (lang: Language) => lang in translations;

/** Fetches a language's dictionary once. The same promise is returned until it settles, so React `use()` can wait on it. */
export function loadDictionary(lang: Language): Promise<void> {
  pending[lang] ??= DICTIONARY_LOADERS[lang]().then(
    (module) => {
      translations[lang] = module.default;
    },
    (error: unknown) => {
      delete pending[lang]; // a failed fetch (offline) can be retried
      throw error;
    }
  );
  return pending[lang];
}

export type TranslationVars = Record<string, string | number>;

const interpolate = (text: string, vars?: TranslationVars) =>
  vars ? text.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match)) : text;

export function getTranslation(lang: Language, key: string, vars?: TranslationVars): string {
  const keys = key.split('.');
  let value: string | Translation | undefined = translations[lang];

  for (const k of keys) {
    if (value && typeof value === 'object') {
      value = value[k];
    } else {
      return key;
    }
  }

  return typeof value === 'string' ? interpolate(value, vars) : key;
}

/** Suspends until the language's dictionary has arrived, so a screen never paints raw keys. */
export function useTranslation(lang: Language) {
  if (!isLoaded(lang)) use(loadDictionary(lang));
  return {
    t: (key: string, vars?: TranslationVars) => getTranslation(lang, key, vars),
    lang,
  };
}
