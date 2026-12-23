import React from 'react';
import { Link } from 'react-router-dom';
import { Bell, ChevronRight, Flag, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { Card, StatusBadge } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { JOB_CATEGORIES } from '../../../utils/constants';
import { optionLabel } from '../../jobs/optionLabel';
import { profileEditPath } from '../../profile/fields';
import type { WorkerApplication } from '../../applications/api';
import type { WorkerProfile } from '../api';

const ID_HINT: Record<string, string> = {
  pending: 'workerDashboard.idPending',
  approved: 'workerDashboard.idApproved',
  rejected: 'workerDashboard.idRejected',
};

/** The ID check's state. A pending worker who has not sent an ID photo is asked for one, not told it is being checked. */
export const IdCheckCard: React.FC<{ profile: Pick<WorkerProfile, 'verification_status' | 'aadhaar_front_url'> }> = ({ profile }) => {
  const { t } = useI18n();
  const status = profile.verification_status ?? 'pending';
  const missing = status === 'pending' && !profile.aadhaar_front_url;
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
          <ShieldCheck className="h-5 w-5 text-gray-600" aria-hidden="true" />
          {t('workerDashboard.idCheck')}
        </h2>
        {!missing && <StatusBadge kind="verification" status={status} size="sm" />}
      </div>
      <p className="mt-2 text-base text-gray-700">{t(missing ? 'workerDashboard.idMissing' : (ID_HINT[status] ?? ID_HINT.pending))}</p>
      {missing && (
        <Link to={profileEditPath('worker', 'id_document')} className="inline-flex min-h-[44px] items-center text-base font-semibold text-primary-700">
          {t('workerDashboard.idAdd')}
        </Link>
      )}
    </Card>
  );
};

export const RecentApplications: React.FC<{ items: WorkerApplication[] }> = ({ items }) => {
  const { t } = useI18n();
  const shortlisted = items.filter((a) => a.status === 'shortlisted' || a.status === 'hired').length;
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-900">{t('workerDashboard.recentTitle')}</h2>
        <Link to="/worker/applications" className="inline-flex min-h-[44px] items-center text-base font-semibold text-primary-700">
          {t('workerDashboard.viewAll')}
        </Link>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-3">
        <div className="rounded-lg bg-gray-50 p-3">
          <dt className="text-base text-gray-600">{t('workerDashboard.applications')}</dt>
          <dd className="text-2xl font-semibold text-gray-900">{items.length}</dd>
        </div>
        <div className="rounded-lg bg-gray-50 p-3">
          <dt className="text-base text-gray-600">{t('workerDashboard.shortlisted')}</dt>
          <dd className="text-2xl font-semibold text-gray-900">{shortlisted}</dd>
        </div>
      </dl>
      {items.length === 0 ? (
        <p className="mt-3 text-base text-gray-700">{t('workerDashboard.noApplications')}</p>
      ) : (
        <ul className="mt-3 divide-y divide-gray-100">
          {items.slice(0, 3).map((app) => (
            <li key={app.id}>
              <Link to={`/worker/jobs/${app.job_id}`} className="flex min-h-[48px] items-center justify-between gap-3 py-2">
                <span className="text-base font-medium text-gray-900">{app.jobs?.title || t('myApplications.job')}</span>
                <StatusBadge kind="application" status={app.status} size="sm" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};

export const ProfileSummary: React.FC<{ profile: WorkerProfile }> = ({ profile }) => {
  const { t, lang } = useI18n();
  const notSet = <span className="text-gray-500">{t('workerDashboard.notSet')}</span>;
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-900">{t('workerDashboard.profileTitle')}</h2>
        <Link to="/worker/profile/edit" className="inline-flex min-h-[44px] items-center text-base font-semibold text-primary-700">
          {t('workerDashboard.editProfile')}
        </Link>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-3">
        <div>
          <dt className="text-base text-gray-600">{t('workerDashboard.name')}</dt>
          <dd className="text-base font-medium text-gray-900">{profile.full_name || notSet}</dd>
        </div>
        <div>
          <dt className="text-base text-gray-600">{t('workerDashboard.city')}</dt>
          <dd className="text-base font-medium text-gray-900">{profile.city || notSet}</dd>
        </div>
        <div>
          <dt className="text-base text-gray-600">{t('workerDashboard.experience')}</dt>
          <dd className="text-base font-medium text-gray-900">{t('workerDashboard.experienceYears', { count: profile.experience_years ?? 0 })}</dd>
        </div>
      </dl>
      {profile.skills && profile.skills.length > 0 && (
        <div className="mt-3">
          <p className="text-base text-gray-700">{t('workerDashboard.skills')}</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {profile.skills.map((skill) => (
              <li key={skill} className="rounded-full bg-gray-100 px-3 py-1 text-base text-gray-800">
                {optionLabel(JOB_CATEGORIES, skill, lang)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
};

const MENU = [
  { to: '/worker/job-alerts', icon: Bell, title: 'workerDashboard.jobAlerts', hint: 'workerDashboard.jobAlertsHint' },
  { to: '/reports', icon: Flag, title: 'workerDashboard.myReports', hint: 'workerDashboard.myReportsHint' },
  { to: '/account/password', icon: KeyRound, title: 'accountPassword.menuLabel', hint: 'accountPassword.menuHint' },
  { to: '/account', icon: Lock, title: 'account.menuLabel', hint: 'account.menuHint' },
];

export const ProfileMenu: React.FC = () => {
  const { t } = useI18n();
  return (
    <Card className="p-0">
      <ul className="divide-y divide-gray-100">
        {MENU.map(({ to, icon: Icon, title, hint }) => (
          <li key={to}>
            <Link to={to} className="flex min-h-[56px] items-center gap-3 px-5 py-3 hover:bg-gray-50">
              <Icon className="h-5 w-5 shrink-0 text-gray-600" aria-hidden="true" />
              <span className="flex-1">
                <span className="block text-base font-semibold text-gray-900">{t(title)}</span>
                <span className="block text-base text-gray-600">{t(hint)}</span>
              </span>
              <ChevronRight className="h-5 w-5 text-gray-400" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
};
