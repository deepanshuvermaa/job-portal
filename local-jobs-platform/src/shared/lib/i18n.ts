import { createContext, useContext } from 'react';
import { useAppStore } from '../../store/appStore';
import { loadDictionary, useTranslation } from '../../utils/translations';
import type { Language } from '../../types';

const PageLanguageContext = createContext<Language | null>(null);

/**
 * Wraps a page whose URL fixes its language (`/hi/...`): everything inside renders in that language, while the
 * person's own app language (which also sets the language of their messages) stays as they chose it.
 */
export const PageLanguage = PageLanguageContext.Provider;

/** The page's language when its URL fixes one, otherwise the app language. */
export function usePageLanguage(): Language {
  const page = useContext(PageLanguageContext);
  const chosen = useAppStore((s) => s.language);
  return page ?? chosen;
}

/** `t()` bound to the page's language. Same mechanism as useTranslation, without the plumbing. */
export function useI18n() {
  return useTranslation(usePageLanguage());
}

/** Changes the app language once its dictionary is in, so the screen never shows keys in between. Rejects if it can't be fetched. */
export async function switchLanguage(language: Language): Promise<void> {
  await loadDictionary(language);
  useAppStore.getState().setLanguage(language);
}
