import React, { useState } from 'react';
import { Briefcase, CalendarPlus, ChevronDown, ChevronUp, MapPin, ShieldCheck } from 'lucide-react';
import { Button, Card, StatusBadge } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatINR, formatRelativeTime } from '../../../shared/lib/format';
import { UnlockContact } from '../../unlocks/components/UnlockContact';
import { sizedImageUrl } from '../../../shared/lib/imageUrl';

export interface ApplicantWorker {
  full_name?: string;
  photo_url?: string;
  city?: string;
  state?: string;
  experience_years?: number;
  verification_status?: string;
  skills?: string[];
  minimum_salary?: number;
  joining_days?: string | number;
  address?: string;
  bio?: string;
}

export interface Applicant {
  id: string;
  worker_id?: string | null;
  status: string;
  created_at: string;
  cover_letter?: string | null;
  expected_salary?: number | null;
  worker_profiles?: ApplicantWorker | null;
}

interface ApplicantCardProps {
  applicant: Applicant;
  busy: boolean;
  onSchedule: () => void;
  onHire: () => void;
  onReject: () => void;
}

const Detail: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div>
    <dt className="text-base text-gray-600">{label}</dt>
    <dd className="text-base font-medium text-gray-900">{value}</dd>
  </div>
);

const Profile: React.FC<{ worker: ApplicantWorker }> = ({ worker }) => {
  const { t } = useI18n();
  const joining =
    worker.joining_days === 'immediate'
      ? t('applicants.joiningNow')
      : worker.joining_days
        ? t('applicants.joiningDays', { count: worker.joining_days })
        : null;
  return (
    <div className="mt-3 space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
      <dl className="grid grid-cols-2 gap-3">
        {worker.city && <Detail label={t('applicants.city')} value={[worker.city, worker.state].filter(Boolean).join(', ')} />}
        <Detail label={t('applicants.experience')} value={t('applicants.experienceYears', { count: worker.experience_years ?? 0 })} />
        {worker.minimum_salary ? <Detail label={t('applicants.minSalary')} value={formatINR(worker.minimum_salary)} /> : null}
        {joining && <Detail label={t('applicants.joining')} value={joining} />}
        {worker.address && <div className="col-span-2"><Detail label={t('applicants.address')} value={worker.address} /></div>}
      </dl>
      {worker.bio && <Detail label={t('applicants.about')} value={<span className="font-normal">{worker.bio}</span>} />}
    </div>
  );
};

export const ApplicantCard: React.FC<ApplicantCardProps> = ({ applicant, busy, onSchedule, onHire, onReject }) => {
  const { t, lang } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const worker = applicant.worker_profiles ?? {};
  const name = worker.full_name || t('applicants.candidate');
  const open = applicant.status === 'pending' || applicant.status === 'shortlisted';

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {worker.photo_url ? (
            <img src={sizedImageUrl(worker.photo_url, 56)} alt="" width={56} height={56} className="h-14 w-14 rounded-full object-cover border border-gray-200" />
          ) : (
            <div className="h-14 w-14 rounded-full bg-primary-50 flex items-center justify-center text-xl font-semibold text-primary-700" aria-hidden="true">
              {name[0]?.toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-gray-900 truncate">{name}</h2>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-gray-600">
              {worker.city && <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden="true" />{worker.city}</span>}
              {(worker.experience_years ?? 0) > 0 && (
                <span className="inline-flex items-center gap-1"><Briefcase className="h-4 w-4" aria-hidden="true" />{t('applicants.years', { count: worker.experience_years ?? 0 })}</span>
              )}
              {worker.verification_status === 'approved' && (
                <span className="inline-flex items-center gap-1 text-green-800"><ShieldCheck className="h-4 w-4" aria-hidden="true" />{t('applicants.verified')}</span>
              )}
            </p>
          </div>
        </div>
        <StatusBadge kind="application" status={applicant.status} size="sm" />
      </div>

      {worker.skills && worker.skills.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {worker.skills.map((skill) => (
            <li key={skill} className="rounded-lg bg-gray-100 px-2 py-1 text-base text-gray-800">{skill}</li>
          ))}
        </ul>
      )}
      {applicant.cover_letter && (
        <div className="mt-3 rounded-lg border border-gray-100 bg-gray-50 p-3">
          <p className="text-base font-medium text-gray-600">{t('applicants.coverLetter')}</p>
          <p className="text-base text-gray-800">{applicant.cover_letter}</p>
        </div>
      )}
      {applicant.expected_salary ? (
        <p className="mt-2 text-base text-gray-700">{t('applicants.expectedSalary', { amount: formatINR(applicant.expected_salary) })}</p>
      ) : null}

      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="mt-2 inline-flex min-h-[44px] items-center gap-1 text-base font-medium text-primary-700"
      >
        {expanded ? <ChevronUp className="h-5 w-5" aria-hidden="true" /> : <ChevronDown className="h-5 w-5" aria-hidden="true" />}
        {expanded ? t('applicants.showLess') : t('applicants.showMore')}
      </button>
      {expanded && <Profile worker={worker} />}

      {applicant.worker_id && applicant.status !== 'withdrawn' && (
        <div className="mt-3 border-t border-gray-100 pt-3">
          {/* One primary action per card: contacting the worker. Scheduling, hiring and rejecting step down in weight. */}
          <UnlockContact workerId={applicant.worker_id} applicationId={applicant.id} />
        </div>
      )}

      <div className="mt-3 border-t border-gray-100 pt-3">
        {open && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button variant="secondary" fullWidth onClick={onSchedule} disabled={busy} icon={<CalendarPlus className="h-5 w-5" aria-hidden="true" />}>
              {t('applicants.schedule')}
            </Button>
            <Button variant="outline" fullWidth onClick={onHire} disabled={busy}>{t('applicants.markHired')}</Button>
            <Button variant="ghost" fullWidth onClick={onReject} disabled={busy}>{t('applicants.reject')}</Button>
          </div>
        )}
        {applicant.status === 'withdrawn' && (
          <p className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-center text-base font-semibold text-gray-800">{t('applicants.withdrawnNote')}</p>
        )}
        {applicant.status === 'hired' && (
          <p className="rounded-lg border border-green-200 bg-green-50 p-3 text-center text-base font-semibold text-green-800">{t('applicants.hiredNote')}</p>
        )}
        <p className="mt-2 text-base text-gray-600">{t('applicants.appliedOn', { when: formatRelativeTime(applicant.created_at, lang) })}</p>
      </div>
    </Card>
  );
};
