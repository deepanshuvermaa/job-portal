import React from 'react';
import { useParams } from 'react-router-dom';
import { Briefcase, Lock, MapPin, SearchX, User } from 'lucide-react';
import { Card, EmptyState, ErrorState, PageHeader, SkeletonList, StatusBadge } from '../shared/ui';
import { useI18n } from '../shared/lib/i18n';
import { getApiErrorCode } from '../shared/lib/apiError';
import { RatingStars } from '../components/shared/RatingStars';
import { usePublicWorker, type PublicWorker } from '../features/profiles/api';
import { UnlockContact } from '../features/unlocks/components/UnlockContact';
import { ReportLink } from '../features/profiles/components/ReportLink';
import { sizedImageUrl } from '../shared/lib/imageUrl';

const ContactSection: React.FC<{ workerId: string; phone: string | null }> = ({ workerId, phone }) => {
  const { t } = useI18n();
  return (
    <section className="mt-5 border-t border-gray-100 pt-4">
      <h2 className="mb-2 text-lg font-semibold text-gray-900">{t('publicProfile.contact')}</h2>
      <UnlockContact workerId={workerId} knownPhone={phone} />
    </section>
  );
};

const WorkerSummary: React.FC<{ worker: PublicWorker; workerId: string }> = ({ worker, workerId }) => {
  const { t } = useI18n();
  return (
    <Card>
      <div className="flex items-start gap-4">
        {worker.photo_url ? (
          <img src={sizedImageUrl(worker.photo_url, 80)} alt="" width={80} height={80} className="h-20 w-20 rounded-full border border-gray-200 object-cover" />
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-full bg-gray-100" aria-hidden="true">
            <User className="h-10 w-10 text-gray-500" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold text-gray-900">{worker.full_name}</h1>
          {worker.verification_status === 'approved' && <StatusBadge kind="verification" status="approved" size="sm" className="mt-1" />}
          {worker.city && (
            <p className="mt-2 flex items-center gap-1.5 text-base text-gray-700">
              <MapPin className="h-4 w-4" aria-hidden="true" />
              {[worker.city, worker.state].filter(Boolean).join(', ')}
            </p>
          )}
          <p className="mt-1 flex items-center gap-1.5 text-base text-gray-700">
            <Briefcase className="h-4 w-4" aria-hidden="true" />
            {t('publicProfile.experience', { count: worker.experience_years ?? 0 })}
          </p>
          <div className="mt-2 flex items-center gap-3 text-base text-gray-700">
            <RatingStars rating={worker.average_rating || 0} readonly showNumber />
            <span>{t('publicProfile.reviews', { count: worker.total_ratings ?? 0 })}</span>
          </div>
        </div>
      </div>
      {worker.bio && (
        <section className="mt-5">
          <h2 className="text-lg font-semibold text-gray-900">{t('publicProfile.about')}</h2>
          <p className="mt-1 text-base text-gray-800">{worker.bio}</p>
        </section>
      )}
      {worker.skills && worker.skills.length > 0 && (
        <section className="mt-5">
          <h2 className="text-lg font-semibold text-gray-900">{t('publicProfile.skills')}</h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {worker.skills.map((skill) => (
              <li key={skill} className="rounded-lg bg-gray-100 px-3 py-1 text-base text-gray-800">{skill}</li>
            ))}
          </ul>
        </section>
      )}
      <ContactSection workerId={workerId} phone={worker.phone} />
      <div className="mt-3 border-t border-gray-100 pt-2">
        <ReportLink to={`/report/user/${workerId}`} label={t('publicProfile.reportWorker')} />
      </div>
    </Card>
  );
};

export const PublicWorkerProfile: React.FC = () => {
  const { workerId } = useParams<{ workerId: string }>();
  const { t } = useI18n();
  const worker = usePublicWorker(workerId);
  const code = worker.isError ? getApiErrorCode(worker.error) : null;

  return (
    <div className="min-h-screen bg-gray-50 pb-nav">
      <PageHeader title={worker.data?.full_name ?? ''} backTo="/employer/jobs" />
      <div className="max-w-3xl mx-auto px-4 py-5">
        {worker.isPending && <SkeletonList count={2} />}
        {code === 'FORBIDDEN' && (
          <EmptyState icon={Lock} title={t('publicProfile.workerLocked')} action={{ label: t('publicProfile.backToApplicants'), to: '/employer/jobs' }} />
        )}
        {code === 'NOT_FOUND' && (
          <EmptyState icon={SearchX} title={t('publicProfile.workerNotFound')} action={{ label: t('publicProfile.backToApplicants'), to: '/employer/jobs' }} />
        )}
        {worker.isError && code !== 'FORBIDDEN' && code !== 'NOT_FOUND' && (
          <ErrorState error={worker.error} title={t('publicProfile.loadError')} onRetry={() => worker.refetch()} />
        )}
        {worker.data && workerId && <WorkerSummary worker={worker.data} workerId={workerId} />}
      </div>
    </div>
  );
};
