import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { ShieldCheck, UserMinus, UserPlus } from 'lucide-react';
import { Button, Card, EmptyState, ErrorState, Input, Select, SkeletonList, useConfirm } from '../../../shared/ui';
import { apiErrorMessage, getApiErrorCode } from '../../../shared/lib/apiError';
import { formatDate } from '../../../shared/lib/format';
import { useI18n } from '../../../shared/lib/i18n';
import { useAuthStore } from '../../../store/authStore';
import { AdminPage } from '../components/AdminPage';
import { ADMIN_ROLES, useTeam, useTeamActions, type AdminRole, type TeamMember } from '../team.api';

const MemberRow: React.FC<{ member: TeamMember; self: boolean }> = ({ member, self }) => {
  const { t, lang } = useI18n();
  const confirmAction = useConfirm();
  const actions = useTeamActions();
  const roleOptions = ADMIN_ROLES.map((role) => ({ value: role, label: t(`adminTeam.role.${role}`) }));
  const failed = (e: unknown) => toast.error(apiErrorMessage(e, t));

  const remove = async () => {
    const ok = await confirmAction({ title: t('adminTeam.removeTitle'), message: t('adminTeam.removeBody', { phone: member.phone }), confirmLabel: t('adminTeam.remove'), tone: 'danger' });
    if (ok) actions.remove.mutate({ userId: member.id }, { onSuccess: () => toast.success(t('adminTeam.removed')), onError: failed });
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold text-gray-900">{member.phone}{self && <span className="ml-2 text-base font-medium text-gray-600">{t('adminTeam.you')}</span>}</p>
          <p className="text-base text-gray-600">
            {member.role ? t(`adminTeam.roleHint.${member.role}`) : t('adminTeam.noRole')}
            {member.role_since ? ` · ${t('adminTeam.since', { date: formatDate(member.role_since, lang) })}` : ''}
          </p>
        </div>
        {self ? (
          <span className="rounded-full bg-primary-50 px-3 py-1 text-base font-medium text-primary-800">{member.role ? t(`adminTeam.role.${member.role}`) : t('adminTeam.noRole')}</span>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <Select
              label={t('adminTeam.roleLabel')}
              options={roleOptions}
              value={member.role ?? ''}
              placeholder={t('adminTeam.noRole')}
              onChange={(e) => actions.change.mutate({ userId: member.id, role: e.target.value as AdminRole }, { onSuccess: () => toast.success(t('adminTeam.saved')), onError: failed })}
              fullWidth={false}
            />
            {member.role && (
              <Button variant="outline" onClick={remove} loading={actions.remove.isPending} icon={<UserMinus className="h-4 w-4" aria-hidden="true" />}>
                {t('adminTeam.remove')}
              </Button>
            )}
          </div>
        )}
      </div>
    </Card>
  );
};

/** Who can use the console and with which role. Owner only; nobody changes their own access. */
export const AdminTeamPage: React.FC = () => {
  const { t } = useI18n();
  const me = useAuthStore((s) => s.user?.id);
  const team = useTeam();
  const actions = useTeamActions();
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<AdminRole>('support');
  const [error, setError] = useState('');

  const add = (event: React.FormEvent) => {
    event.preventDefault();
    if (!/^[6-9]\d{9}$/.test(phone)) {
      setError(t('adminTeam.errPhone'));
      document.getElementById('team-phone')?.focus();
      return;
    }
    setError('');
    actions.add.mutate(
      { phone, role },
      {
        onSuccess: () => {
          toast.success(t('adminTeam.added'));
          setPhone('');
        },
        onError: (e) => setError(getApiErrorCode(e) === 'CONFLICT' ? t('adminTeam.errTaken') : apiErrorMessage(e, t)),
      },
    );
  };

  return (
    <AdminPage title={t('adminTeam.title')} subtitle={t('adminTeam.subtitle')}>
      <Card>
        <form onSubmit={add} noValidate className="space-y-3">
          <h2 className="text-lg font-semibold text-gray-900">{t('adminTeam.addTitle')}</h2>
          <p className="text-base text-gray-700">{t('adminTeam.addHint')}</p>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <Input id="team-phone" label={t('adminTeam.phone')} inputMode="numeric" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} error={error || undefined} />
            <Select label={t('adminTeam.roleLabel')} options={ADMIN_ROLES.map((r) => ({ value: r, label: t(`adminTeam.role.${r}`) }))} value={role} onChange={(e) => setRole(e.target.value as AdminRole)} fullWidth={false} />
            <Button type="submit" loading={actions.add.isPending} icon={<UserPlus className="h-4 w-4" aria-hidden="true" />}>{t('adminTeam.add')}</Button>
          </div>
        </form>
      </Card>
      <ul className="mt-4 space-y-2 text-base text-gray-700">
        {ADMIN_ROLES.map((r) => (
          <li key={r} className="flex gap-2"><ShieldCheck className="mt-0.5 h-5 w-5 flex-none text-primary-700" aria-hidden="true" /><span><strong>{t(`adminTeam.role.${r}`)}</strong>: {t(`adminTeam.roleHint.${r}`)}</span></li>
        ))}
      </ul>
      <section aria-labelledby="team-list" className="mt-6 space-y-3">
        <h2 id="team-list" className="text-lg font-semibold text-gray-900">{t('adminTeam.listTitle')}</h2>
        {team.isPending && <SkeletonList count={3} />}
        {team.isError && <ErrorState error={team.error} onRetry={() => team.refetch()} />}
        {team.data?.length === 0 && <EmptyState icon={ShieldCheck} title={t('adminTeam.empty')} />}
        {team.data?.map((member) => <MemberRow key={member.id} member={member} self={member.id === me} />)}
      </section>
    </AdminPage>
  );
};
