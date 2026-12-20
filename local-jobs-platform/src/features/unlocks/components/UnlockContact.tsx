import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { Lock, MessageCircle, Phone, Unlock } from 'lucide-react';
import { Button, Skeleton, buttonClasses } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage, getApiErrorCode } from '../../../shared/lib/apiError';
import { useCredits } from '../../payments/api';
import { useBillingStatus } from '../../payments/billingStatus';
import { BuyCreditsSheet } from '../../payments/components/BuyCreditsSheet';
import { useUnlockContact, useUnlockedContact, useUnlockedWorkerIds } from '../api';

interface UnlockContactProps {
  workerId: string;
  applicationId?: string | null;
  /** A number the screen already has because contact was unlocked another way (an interview). */
  knownPhone?: string | null;
}

const ContactButtons: React.FC<{ phone: string; whatsappUrl: string | null }> = ({ phone, whatsappUrl }) => {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <a href={`tel:${phone}`} className={buttonClasses({ size: 'lg', fullWidth: true })}>
        <Phone className="h-5 w-5" aria-hidden="true" />
        {t('unlocks.call', { phone })}
      </a>
      {whatsappUrl && (
        <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: 'secondary', size: 'lg', fullWidth: true })}>
          <MessageCircle className="h-5 w-5" aria-hidden="true" />
          {t('unlocks.whatsapp')}
        </a>
      )}
    </div>
  );
};

const Unlocked: React.FC<{ workerId: string; knownPhone: string | null }> = ({ workerId, knownPhone }) => {
  const { t } = useI18n();
  const contact = useUnlockedContact(workerId, true);
  const phone = contact.data?.phone ?? knownPhone;
  if (phone) return <ContactButtons phone={phone} whatsappUrl={contact.data?.whatsapp_url ?? null} />;
  if (contact.isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-base text-red-800">
        {t('unlocks.loadError')}
        <Button size="sm" variant="outline" onClick={() => contact.refetch()}>{t('unlocks.retry')}</Button>
      </div>
    );
  }
  return <Skeleton className="h-14 w-full" />;
};

/**
 * The one way an employer reveals a worker's number: a single button that costs one credit, with
 * a bottom sheet to buy more when the balance runs out and then carries on with the unlock.
 */
export const UnlockContact: React.FC<UnlockContactProps> = ({ workerId, applicationId, knownPhone = null }) => {
  const { t } = useI18n();
  const unlockedIds = useUnlockedWorkerIds();
  const { employerPays, employerFree } = useBillingStatus();
  const credits = useCredits(employerPays);
  const unlock = useUnlockContact();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const unlocked = Boolean(knownPhone) || unlockedIds.data?.has(workerId) === true;

  const runUnlock = () =>
    unlock.mutate(
      { workerId, applicationId },
      {
        onSuccess: () => {
          setNeedsVerification(false);
          toast.success(t('unlocks.done'));
        },
        onError: (error) => {
          const code = getApiErrorCode(error);
          // The server only says this while employers pay, so it settles an unknown status too.
          if (code === 'INSUFFICIENT_CREDITS' && !employerFree) setSheetOpen(true);
          else if (code === 'RATE_LIMITED') toast.error(t('unlocks.dailyLimit'));
          else if (code === 'VERIFICATION_REQUIRED') setNeedsVerification(true);
          else if (code === 'FORBIDDEN') toast.error(t('unlocks.notAllowed'));
          else toast.error(apiErrorMessage(error, t));
        },
      }
    );

  if (unlocked) return <Unlocked workerId={workerId} knownPhone={knownPhone} />;

  const balance = employerPays ? credits.data?.credits_remaining : undefined;
  return (
    <div className="space-y-2">
      <Button size="lg" fullWidth loading={unlock.isPending} onClick={balance === 0 ? () => setSheetOpen(true) : runUnlock} icon={<Unlock className="h-5 w-5" aria-hidden="true" />}>
        {t(employerPays ? 'unlocks.unlock' : 'unlocks.unlockFree')}
      </Button>
      <p className="flex items-start gap-2 text-base text-gray-700">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          {t(employerPays ? 'unlocks.costNote' : employerFree ? 'unlocks.freeNote' : 'unlocks.lookedNote')}
          {balance !== undefined && <span className="block font-medium text-gray-900">{t('unlocks.balance', { count: balance })}</span>}
        </span>
      </p>
      {needsVerification && (
        <div role="alert" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-base text-gray-900">
          <p>{t('apiErrors.VERIFICATION_REQUIRED')}</p>
          <Link to="/employer/profile" className={buttonClasses({ variant: 'outline', size: 'lg', fullWidth: true })}>
            {t('unlocks.verifyAction')}
          </Link>
        </div>
      )}
      {(employerPays || sheetOpen) && (
        <BuyCreditsSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          onPurchased={() => {
            setSheetOpen(false);
            runUnlock();
          }}
        />
      )}
    </div>
  );
};
