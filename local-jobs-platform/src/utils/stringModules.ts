import type { Language, Translation } from '../types';

/**
 * How strings are registered. A feature adds its copy as two files next to its code:
 * `strings.en.ts` and `strings.hi.ts`, each `export default { namespace: { key: 'text' } }`
 * (a feature may split further as `strings.<part>.en.ts` / `strings.<part>.hi.ts`).
 *
 * `dictionaries/<lang>.ts` collects every file of its language with `import.meta.glob`, so there is
 * nothing to register by hand, and each language ships as its own chunk, fetched only when used.
 */
export const DICTIONARY_LOADERS: Record<Language, () => Promise<{ default: Translation }>> = {
  en: () => import('./dictionaries/en'),
  hi: () => import('./dictionaries/hi'),
};
