import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Download, Trash2 } from 'lucide-react';
import { Button, Card, Chip, PageHeader, useConfirm } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { useAuthStore } from '../../../store/authStore';
import { dashboardFor } from '../../auth/redirect';
import { LEGAL_PATH, LEGAL_TITLE } from '../../legal/documents';
import { LanguageSetting } from '../components/LanguageSetting';
import { downloadMyData, useAcceptConsent, useConsent, useDeleteAccount } from '../api';

const LINK = 'inline-flex min-h-[44px] items-center font-semibold text-primary-700 underline';

export const AccountPage: React.FC = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const confirmAction = useConfirm();
  const role = useAuthStore((s) => s.user?.role);
  const consent = useConsent();
  const accept = useAcceptConsent();
  const remove = useDeleteAccount();
  const [exporting, setExporting] = React.useState(false);
  // Sign out only once this page is gone (QW-12). Logging out while still on /account makes the guard send the
  // person to login with next=/account, because the router applies navigation in a transition and the auth store
  // re-renders first; someone signing in to restore would then land straight back here.
  const signOutOnLeave = React.useRef(false);
  React.useEffect(() => () => {
    if (signOutOnLeave.current) useAuthStore.getState().logout();
  }, []);

  const exportData = async () => {
    setExporting(true);
    try {
      await downloadMyData();
      toast.success(t('account.exportDone'));
    } catch (error) {
      toast.error(apiErrorMessage(error, t));
    } finally {
      setExporting(false);
    }
  };

  const deleteAccount = async () => {
    const ok = await confirmAction({ title: t('account.confirmTitle'), message: t('account.confirmBody'), confirmLabel: t('account.confirmAction'), tone: 'danger' });
    if (!ok) return;
    remove.mutate(undefined, {
      onSuccess: () => {
        signOutOnLeave.current = true;
        toast.success(t('account.deleted'));
        navigate('/', { replace: true });
      },
      onError: (error) => toast.error(apiErrorMessage(error, t)),
    });
  };

  const status = consent.data;
  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={t('account.title')} backTo={role ? dashboardFor(role) : '/'} />
      <div className="mx-auto max-w-2xl space-y-4 px-4 py-4">
        <LanguageSetting />
        <Card>
          <h2 className="text-lg font-semibold text-gray-900">{t('account.consentTitle')}</h2>
          <p className="mt-1 text-base text-gray-700">
            {status?.accepted_version ? t('account.consentVersion', { version: status.accepted_version }) : t('account.consentNone')}
          </p>
          <p className="flex flex-wrap gap-x-5">
            <Link to="/terms" className={LINK}>{t('account.readTerms')}</Link>
            <Link to="/privacy" className={LINK}>{t('account.readPrivacy')}</Link>
            {(['refund', 'grievance', 'contact'] as const).map((doc) => (
              <Link key={doc} to={LEGAL_PATH[doc]} className={LINK}>{t(LEGAL_TITLE[doc])}</Link>
            ))}
          </p>
          {status && (
            <div className="mt-2 space-y-2 border-t border-gray-100 pt-3">
              <h3 className="text-base font-semibold text-gray-900">{t('account.whatsappTitle')}</h3>
              <p className="text-base text-gray-700">{t(status.whatsapp_opt_in ? 'account.whatsappOn' : 'account.whatsappOff')}</p>
              <Chip
                selected={status.whatsapp_opt_in}
                onToggle={(next) => accept.mutate({ terms_version: status.current_version, whatsapp_opt_in: next })}
                disabled={accept.isPending}
              >
                {t('account.whatsappChip')}
              </Chip>
            </div>
          )}
        </Card>
        <Card>
          <h2 className="text-lg font-semibold text-gray-900">{t('account.exportTitle')}</h2>
          <p className="mt-1 text-base text-gray-700">{t('account.exportBody')}</p>
          <Button className="mt-3" variant="outline" loading={exporting} onClick={exportData} icon={<Download className="h-4 w-4" aria-hidden="true" />}>
            {t('account.exportAction')}
          </Button>
        </Card>
        <Card>
          <h2 className="text-lg font-semibold text-gray-900">{t('account.deleteTitle')}</h2>
          {role === 'admin' ? (
            <p className="mt-1 text-base text-gray-700">{t('account.adminNote')}</p>
          ) : (
            <>
              <p className="mt-1 text-base text-gray-700">{t('account.deleteBody')}</p>
              <Button className="mt-3" variant="danger" loading={remove.isPending} onClick={deleteAccount} icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}>
                {t('account.deleteAction')}
              </Button>
            </>
          )}
        </Card>
      </div>
    </div>
  );
};
