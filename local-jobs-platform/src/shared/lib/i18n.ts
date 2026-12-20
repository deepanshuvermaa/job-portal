import { useAppStore } from '../../store/appStore';
import { loadDictionary, useTranslation } from '../../utils/translations';
import type { Language } from '../../types';

/** `t()` bound to the user's chosen language. Same mechanism as useTranslation, without the plumbing. */
export function useI18n() {
  const language = useAppStore((s) => s.language);
  return useTranslation(language);
}

/** Changes the app language once its dictionary is in, so the screen never shows keys in between. Rejects if it can't be fetched. */
export async function switchLanguage(language: Language): Promise<void> {
  await loadDictionary(language);
  useAppStore.getState().setLanguage(language);
}
