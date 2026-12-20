import toast from 'react-hot-toast';
import { apiErrorMessage, markErrorTold } from '../../shared/lib/apiError';
import { CheckoutError } from './checkout';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** A closed payment window is the user's choice, not an error, so it gets a neutral toast. */
export function notifyPurchaseError(error: unknown, t: T) {
  if (error instanceof CheckoutError) {
    markErrorTold(error);
    if (error.reason === 'dismissed') toast(t('payments.cancelled'));
    else toast.error(t(`payments.${error.reason}`));
    return;
  }
  toast.error(apiErrorMessage(error, t));
}

export function notifyCreditsAdded(creditsAdded: number, t: T) {
  toast.success(creditsAdded > 0 ? t('payments.added', { count: creditsAdded }) : t('payments.alreadyApplied'));
}
