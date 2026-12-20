import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Button, Chip, Modal } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { useAuthStore } from '../../../store/authStore';
import { LEGAL_VERSION } from '../../legal/documents';
import { useAcceptConsent, useConsent } from '../api';

/** The legal pages must stay readable while the prompt is open, so it stays out of their way. */
const LEGAL_PATHS = ['/terms', '/privacy', '/refund-policy', '/grievance'];

/**
 * Asks signed-in users whose accepted terms are older than the current version to accept again.
 * It cannot be dismissed by a stray tap; the way out without agreeing is Log out.
 */
export const ReconsentPrompt: React.FC = () => {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const consent = useConsent();
  const accept = useAcceptConsent();
  const [whatsapp, setWhatsapp] = useState<boolean | null>(null);

  if (!consent.data?.needs_reconsent || LEGAL_PATHS.some((p) => pathname.startsWith(p))) return null;
  const optIn = whatsapp ?? consent.data.whatsapp_opt_in;

  const agree = () =>
    accept.mutate({ terms_version: consent.data?.current_version ?? LEGAL_VERSION, whatsapp_opt_in: optIn }, { onError: () => toast.error(t('reconsent.failed')) });

  const logout = () => {
    useAuthStore.getState().logout();
    navigate('/', { replace: true });
  };

  return (
    <Modal
      open
      onClose={() => undefined}
      dismissible={false}
      title={t('reconsent.title')}
      description={t('reconsent.body')}
      footer={
        <div className="flex flex-col gap-3">
          <Button size="lg" fullWidth loading={accept.isPending} onClick={agree}>{t('reconsent.agree')}</Button>
          <Button variant="ghost" fullWidth onClick={logout}>{t('reconsent.logout')}</Button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="flex flex-wrap gap-x-5">
          <Link to="/terms" target="_blank" className="inline-flex min-h-[44px] items-center font-semibold text-primary-700 underline">{t('reconsent.read')}</Link>
          <Link to="/privacy" target="_blank" className="inline-flex min-h-[44px] items-center font-semibold text-primary-700 underline">{t('reconsent.readPrivacy')}</Link>
        </p>
        <Chip selected={optIn} onToggle={setWhatsapp}>{t('reconsent.whatsapp')}</Chip>
      </div>
    </Modal>
  );
};
