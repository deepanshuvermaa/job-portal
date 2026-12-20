import React from 'react';
import { Briefcase, MapPin, User } from 'lucide-react';
import { Card, StatusBadge } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatSalary } from '../../../shared/lib/format';
import { UnlockContact } from '../../unlocks/components/UnlockContact';
import type { BrowseWorker } from '../api';
import { sizedImageUrl } from '../../../shared/lib/imageUrl';

export const WorkerCard: React.FC<{ worker: BrowseWorker }> = ({ worker }) => {
  const { t, lang } = useI18n();
  const years = worker.experience_years ?? 0;
  const joining =
    worker.joining_days === 'immediate'
      ? t('browseWorkers.joinNow')
      : worker.joining_days
        ? t('browseWorkers.joinDays', { count: worker.joining_days })
        : null;

  return (
    <Card>
      <div className="flex items-start gap-3">
        {worker.photo_url ? (
          <img src={sizedImageUrl(worker.photo_url, 56)} alt="" width={56} height={56} loading="lazy" className="h-14 w-14 shrink-0 rounded-full object-cover" />
        ) : (
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gray-100" aria-hidden="true">
            <User className="h-7 w-7 text-gray-500" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-gray-900">{worker.full_name}</h2>
            {worker.verification_status === 'approved' && <StatusBadge kind="verification" status="approved" size="sm" />}
          </div>
          <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-base text-gray-700">
            {worker.city && (
              <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden="true" />{worker.city}</span>
            )}
            <span className="inline-flex items-center gap-1">
              <Briefcase className="h-4 w-4" aria-hidden="true" />
              {years > 0 ? t('browseWorkers.years', { count: years }) : t('browseWorkers.fresher')}
            </span>
          </p>
          {worker.minimum_salary ? (
            <p className="mt-1 text-base text-gray-800">
              {t('browseWorkers.expects', { amount: formatSalary(worker.minimum_salary, null, 'monthly', lang) })}
            </p>
          ) : null}
          {joining && <p className="text-base text-gray-700">{joining}</p>}
        </div>
      </div>
      {worker.skills && worker.skills.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {worker.skills.slice(0, 5).map((skill) => (
            <li key={skill} className="rounded-full bg-gray-100 px-3 py-1 text-base text-gray-800">{skill}</li>
          ))}
        </ul>
      )}
      {worker.bio && <p className="mt-3 line-clamp-2 text-base text-gray-700">{worker.bio}</p>}
      <div className="mt-3 border-t border-gray-100 pt-3">
        <UnlockContact workerId={worker.user_id} />
      </div>
    </Card>
  );
};
