import toast from 'react-hot-toast';
import { useAppStore } from '../../store/appStore';
import { getTranslation } from '../../utils/translations';
import { apiErrorMessage, getApiErrorCode, markErrorTold, wasErrorTold } from './apiError';

/**
 * The one way to tell the user a request failed. One toast per kind of failure, so a screen that calls this
 * and the shared mutation handler below never stack two messages (E-13, A-14).
 */
export function showApiError(error: unknown, t: (key: string) => string): void {
  markErrorTold(error);
  toast.error(apiErrorMessage(error, t), { id: getApiErrorCode(error) });
}

/**
 * Safety net for mutations (a button press that changes something): if nobody has shown the error by the
 * time the failing handlers have run, show it here. A mutation that handles errors itself is left alone;
 * `meta: { silent: true }` opts out for the rare one that wants no toast at all.
 */
export function toastUnhandledMutationError(error: unknown, meta: Record<string, unknown> | undefined): void {
  if (meta?.silent) return;
  // Per-call `onError` callbacks run after the cache's, so look again once they have had their turn.
  setTimeout(() => {
    if (wasErrorTold(error)) return;
    const language = useAppStore.getState().language;
    showApiError(error, (key) => getTranslation(language, key));
  }, 0);
}
