import toast from 'react-hot-toast';
import { useAppStore } from '../../store/appStore';
import { getAuthStrings } from './strings';

/** Signing in during the 30-day deletion grace period cancels the deletion; say so, or the person never knows (W-03). */
export function announceRestoredAccount(result: { accountRestored?: boolean }): void {
  if (result.accountRestored) toast.success(getAuthStrings(useAppStore.getState().language).accountRestored, { duration: 6000 });
}
