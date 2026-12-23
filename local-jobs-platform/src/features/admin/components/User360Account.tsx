import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Ban, KeyRound, LogOut, RefreshCw, RotateCcw, ShieldOff, ShieldCheck, Trash2, UserCheck } from 'lucide-react';
import { Button, Card, StatusBadge, useConfirm } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatDate } from '../../../shared/lib/format';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { useCan } from '../api';
import { usePeopleActions, type Reason } from '../people.api';
import { useAdminActions } from '../useAdminActions';
import { nameOf, type User360 } from '../insight.api';
import { BanUserDialog } from './BanUserDialog';
import { ReasonDialog } from './ReasonDialog';
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog';

export const Fact: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div>
    <dt className="text-base text-gray-600">{label}</dt>
    <dd className="text-base font-medium text-gray-900">{value}</dd>
  </div>
);

/** Who this is, whether they can sign in, and every account-level action: ban, remove, restore, pause posting. */
export const AccountCard: React.FC<{ data: User360; onDelete: () => void }> = ({ data, onDelete }) => {
  const { t, lang } = useI18n();
  const confirmAction = useConfirm();
  const actions = useAdminActions();
  const people = usePeopleActions();
  const canBan = useCan('users.ban');
  const canDelete = useCan('users.delete');
  const canSetPassword = useCan('users.credentials');
  const [dialog, setDialog] = useState<'ban' | 'suspend' | 'password' | null>(null);
  const { account, profile } = data;
  const suspended = Boolean(profile?.posting_suspended_at);
  const state = account.sign_in.state;
  const isEmployer = account.role === 'employer';
  const manageable = account.role !== 'admin' && state !== 'erased';

  const done = { onSuccess: () => { toast.success(t('adminPeople.saved')); setDialog(null); }, onError: (e: unknown) => toast.error(apiErrorMessage(e, t)) };

  const restore = async () => {
    const ok = await confirmAction({ title: t('adminPeople.restoreTitle'), message: t('adminPeople.restoreBody', { date: account.sign_in.restore_until ? formatDate(account.sign_in.restore_until, lang) : '' }), confirmLabel: t('adminPeople.restore') });
    if (ok) people.restore.mutate({ userId: account.id }, done);
  };
  const liftPause = async () => {
    const ok = await confirmAction({ title: t('adminPeople.liftPauseTitle'), message: t('adminPeople.liftPauseBody'), confirmLabel: t('adminPeople.liftPause') });
    if (ok) people.restorePosting.mutate({ userId: account.id }, done);
  };
  const suspend = (why: Reason) => people.suspendPosting.mutate({ userId: account.id, ...why }, done);
  const signOutEverywhere = async () => {
    const ok = await confirmAction({ title: t('adminPeople.signOutTitle'), message: t('adminPeople.signOutBody'), confirmLabel: t('adminPeople.signOut') });
    if (ok) people.signOutEverywhere.mutate({ userId: account.id }, done);
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-semibold text-gray-900">{nameOf(data)}</h2>
        {profile && <StatusBadge kind="verification" status={profile.verification_status} size="sm" />}
        <span className={state === 'active' ? 'text-base font-medium text-green-700' : 'text-base font-medium text-red-700'}>
          {t(`adminPeople.state.${state}`, { date: account.sign_in.restore_until ? formatDate(account.sign_in.restore_until, lang) : '' })}
        </span>
        {suspended && <span className="rounded-full bg-amber-50 px-3 py-1 text-base font-medium text-amber-900">{t('adminPeople.postingPaused')}</span>}
      </div>
      {profile?.verification_status === 'pending' && profile.verified_at && (
        <p className="mt-2 inline-flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-base font-medium text-amber-900">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {t('adminUser.reverification')}
        </p>
      )}
      <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Fact label={t('adminUser.phone')} value={account.phone} />
        <Fact label={t('adminUser.role')} value={account.admin_role ? `${account.role} (${account.admin_role})` : account.role} />
        <Fact label={t('adminUser.language')} value={account.language === 'hi' ? 'हिन्दी' : 'English'} />
        <Fact label={t('adminPeople.joinedLabel')} value={account.created_at ? formatDate(account.created_at, lang) : '-'} />
        <Fact label={t('adminPeople.consent')} value={account.terms_accepted_at ? t('adminPeople.consentGiven', { version: account.terms_version ?? '-', date: formatDate(account.terms_accepted_at, lang) }) : t('adminUser.termsNone')} />
        <Fact label={t('adminUser.whatsapp')} value={t(account.whatsapp_opt_in ? 'adminUser.yes' : 'adminUser.no')} />
        {account.banned_at && <Fact label={t('adminPeople.bannedOn')} value={formatDate(account.banned_at, lang)} />}
        {account.deleted_at && <Fact label={t('adminPeople.deletedOn')} value={t(account.deleted_by === 'self' ? 'adminPeople.deletedBySelf' : 'adminPeople.deletedByAdmin', { date: formatDate(account.deleted_at, lang) })} />}
      </dl>
      {manageable && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-gray-100 pt-4">
          {canBan && state !== 'grace' && state !== 'removed_by_admin' && (
            <Button
              variant="outline"
              loading={actions.busyId === account.id}
              onClick={() => (state === 'banned' ? actions.setBanned(account.id, false) : setDialog('ban'))}
              icon={state === 'banned' ? <UserCheck className="h-4 w-4" aria-hidden="true" /> : <Ban className="h-4 w-4" aria-hidden="true" />}
            >
              {t(state === 'banned' ? 'adminUser.unban' : 'adminUser.ban')}
            </Button>
          )}
          {canBan && isEmployer && state === 'active' && (
            <Button variant="outline" onClick={() => (suspended ? liftPause() : setDialog('suspend'))} icon={suspended ? <ShieldCheck className="h-4 w-4" aria-hidden="true" /> : <ShieldOff className="h-4 w-4" aria-hidden="true" />}>
              {t(suspended ? 'adminPeople.liftPause' : 'adminPeople.pause')}
            </Button>
          )}
          {canSetPassword && state === 'active' && (
            <Button variant="outline" onClick={() => setDialog('password')} icon={<KeyRound className="h-4 w-4" aria-hidden="true" />}>{t('adminPeople.passwordTitle')}</Button>
          )}
          {canBan && state === 'active' && (
            <Button variant="outline" onClick={signOutEverywhere} loading={people.signOutEverywhere.isPending} icon={<LogOut className="h-4 w-4" aria-hidden="true" />}>{t('adminPeople.signOut')}</Button>
          )}
          {canDelete && state === 'grace' && <Button variant="outline" onClick={restore} loading={people.restore.isPending} icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}>{t('adminPeople.restore')}</Button>}
          {canDelete && state !== 'removed_by_admin' && <Button variant="danger" onClick={onDelete} icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}>{t('adminUser.delete')}</Button>}
        </div>
      )}
      {state === 'removed_by_admin' && <p className="mt-3 text-base text-gray-700">{t('adminPeople.removedFinal')}</p>}
      <BanUserDialog
        open={dialog === 'ban'}
        busy={actions.busyId === account.id}
        onClose={() => setDialog(null)}
        onConfirm={(reason) => actions.setBanned(account.id, true, reason, () => setDialog(null))}
      />
      {dialog === 'password' && <TemporaryPasswordDialog userId={account.id} phone={account.phone} onClose={() => setDialog(null)} />}
      {dialog === 'suspend' && (
        <ReasonDialog
          title={t('adminPeople.pauseTitle')}
          description={t('adminPeople.pauseBody')}
          confirmLabel={t('adminPeople.pause')}
          busy={people.suspendPosting.isPending}
          onClose={() => setDialog(null)}
          onConfirm={suspend}
        />
      )}
    </Card>
  );
};
