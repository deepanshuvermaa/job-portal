import { use } from 'react';
import type { Language, Translation } from '../types';
import { DICTIONARY_LOADERS } from './stringModules';

/** Dictionaries fetched so far. Only the active language is loaded; the other arrives on switch. */
export const translations: Partial<Record<Language, Translation>> = {};

/** A dictionary fetch, marked the way React's `use()` reads a settled promise. */
type DictionaryPromise = Promise<void> & { status?: 'fulfilled' };

const pending: Partial<Record<Language, DictionaryPromise>> = {};

export const isLoaded = (lang: Language) => lang in translations;

/** Fetches a language's dictionary once. The same promise is returned from then on, so React `use()` can wait on it. */
export function loadDictionary(lang: Language): Promise<void> {
  if (!pending[lang]) {
    const promise: DictionaryPromise = DICTIONARY_LOADERS[lang]().then(
      (module) => {
        translations[lang] = module.default;
        // use() returns at once for a promise marked fulfilled, so a dictionary that is already in never suspends.
        promise.status = 'fulfilled';
      },
      (error: unknown) => {
        delete pending[lang]; // a failed fetch (offline) can be retried
        throw error;
      }
    );
    pending[lang] = promise;
  }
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

/**
 * Suspends until the language's dictionary has arrived, so a screen never paints raw keys. Once a fetch exists it is
 * use()d on every render: React expects the same use() call when it retries a render that suspended on it.
 */
export function useTranslation(lang: Language) {
  if (pending[lang] || !isLoaded(lang)) use(loadDictionary(lang));
  return {
    t: (key: string, vars?: TranslationVars) => getTranslation(lang, key, vars),
    lang,
  };
}
