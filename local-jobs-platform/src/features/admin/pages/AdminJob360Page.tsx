import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle, Lock, Pencil, RotateCcw, Trash2, UserCheck } from 'lucide-react';
import { Button, Card, ErrorState, SkeletonList, StatusBadge, useConfirm } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { formatDate, formatSalary } from '../../../shared/lib/format';
import { useCan, useJobDecision } from '../api';
import { useJob360, useJob360Action, type Job360Action, type Job360Job, type Why } from '../job360.api';
import { AdminPage } from '../components/AdminPage';
import { EditJobDialog } from '../components/EditJobDialog';
import { HoldReasons } from '../components/HoldReasons';
import { PeopleSections, TrailSections } from '../components/Job360Sections';
import { RejectReasonModal } from '../components/RejectReasonModal';

/** The dialog that asks for a reason, and what to do with it once given. */
interface Asking {
  title: string;
  hint: string;
  confirmLabel: string;
  run: (why: Why) => Job360Action;
}

const Fact: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div>
    <dt className="text-base text-gray-600">{label}</dt>
    <dd className="break-words text-base font-medium text-gray-900">{value}</dd>
  </div>
);

const FactsCard: React.FC<{ job: Job360Job }> = ({ job }) => {
  const { t, lang } = useI18n();
  const rejectedWhy = job.status === 'cancelled' && job.rejection_reason ? [t(`rejectionReasons.${job.rejection_reason}`), job.rejection_note].filter(Boolean).join('. ') : null;
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <h2 className="flex-1 break-words text-xl font-semibold text-gray-900">{job.title}</h2>
        <StatusBadge kind="job" status={job.status} size="sm" />
      </div>
      {job.business_name && (
        <p className="mt-1 text-base text-gray-700">
          {job.employer_id ? <Link to={`/admin/users/${job.employer_id}`} className="font-medium text-primary-700 underline">{t('adminJob360.by', { name: job.business_name })}</Link> : t('adminJob360.by', { name: job.business_name })}
          {job.employer_verification && <> <StatusBadge kind="verification" status={job.employer_verification} size="sm" /></>}
        </p>
      )}
      {!job.employer_in_good_standing && <p className="mt-2 rounded-lg bg-red-50 p-3 text-base font-medium text-red-800">{t('adminJob360.employerBanned')}</p>}
      <HoldReasons reasons={job.moderation_reasons ?? []} phrases={job.moderation_phrases ?? []} />
      {rejectedWhy && <p className="mt-2 text-base font-medium text-red-800">{t('adminJob360.rejectedWhy', { reason: rejectedWhy })}</p>}
      <p className="mt-3 line-clamp-6 whitespace-pre-line break-words text-base text-gray-800">{job.description}</p>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Fact label={t('adminJob360.pay')} value={formatSalary(job.salary_min, job.salary_max, job.salary_type ?? undefined, lang)} />
        <Fact label={t('adminJob360.place')} value={[job.city, job.state].filter(Boolean).join(', ')} />
        {job.vacancies !== null && <Fact label={t('adminJob360.vacancies')} value={job.vacancies} />}
        {job.required_skills && job.required_skills.length > 0 && <Fact label={t('adminJob360.skills')} value={job.required_skills.join(', ')} />}
        {(job.contact_person || job.contact_phone || job.contact_email) && (
          <Fact label={t('adminJob360.contact')} value={[job.contact_person, job.contact_phone, job.contact_email].filter(Boolean).join(' · ')} />
        )}
        <Fact label={t('adminJob360.postedLabel')} value={formatDate(job.created_at, lang)} />
      </dl>
    </Card>
  );
};

export const AdminJob360Page: React.FC = () => {
  const { t } = useI18n();
  const { jobId = '' } = useParams();
  const data = useJob360(jobId);
  const canAct = useCan('jobs.moderate');
  const confirmAction = useConfirm();
  const act = useJob360Action();
  const decide = useJobDecision();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [takingDown, setTakingDown] = useState(false);
  const [editing, setEditing] = useState(false);
  const busy = act.isPending || decide.isPending;

  const done = (after?: () => void) => ({
    onSuccess: () => { toast.success(t('adminJob360.saved')); after?.(); },
    onError: (error: unknown) => toast.error(apiErrorMessage(error, t)),
  });
  const run = (action: Job360Action, after?: () => void) => act.mutate(action, done(after));
  const confirmThen = async (title: string, message: string, confirmLabel: string, action: Job360Action) => {
    if (await confirmAction({ title, message, confirmLabel })) run(action);
  };
  const ask = (what: Omit<Asking, 'confirmLabel'> & { confirmLabel: string }) => setAsking(what);

  const job = data.data?.job;
  const live = job?.status === 'open';
  const flagged = Boolean(job && (job.status === 'draft' || (job.moderation_reasons?.length ?? 0) > 0));

  return (
    <AdminPage
      title={t('adminJob360.title')}
      actions={<Link to="/admin/jobs" className="inline-flex min-h-[44px] items-center gap-1 font-medium text-primary-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{t('adminJob360.back')}</Link>}
    >
      {data.isPending && <SkeletonList count={3} />}
      {data.isError && <ErrorState error={data.error} title={t('adminJob360.loadError')} onRetry={() => data.refetch()} />}
      {data.isSuccess && job && (
        <div className="space-y-4">
          <FactsCard job={job} />
          {canAct && (
            <Card>
              <h2 className="text-lg font-semibold text-gray-900">{t('adminJob360.actionsTitle')}</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {flagged && (
                  <Button
                    className="min-h-[44px]"
                    loading={decide.isPending}
                    icon={<CheckCircle className="h-4 w-4" aria-hidden="true" />}
                    onClick={async () => {
                      if (await confirmAction({ title: t('adminJob360.confirmCheckedTitle'), message: t('adminJob360.confirmCheckedBody'), confirmLabel: t('adminJob360.markChecked') })) {
                        decide.mutate({ jobId, decision: 'approve' }, done());
                      }
                    }}
                  >
                    {t('adminJob360.markChecked')}
                  </Button>
                )}
                {(live || job.status === 'draft') && (
                  <Button className="min-h-[44px]" variant="danger" disabled={busy} icon={<Trash2 className="h-4 w-4" aria-hidden="true" />} onClick={() => setTakingDown(true)}>
                    {t('adminJob360.takeDown')}
                  </Button>
                )}
                {live && (
                  <>
                    <Button className="min-h-[44px]" variant="outline" disabled={busy} icon={<Lock className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => ask({ title: t('adminJob360.closeTitle'), hint: t('adminJob360.closeHint'), confirmLabel: t('adminJob360.closeConfirm'), run: (why) => ({ kind: 'close', jobId, why }) })}>
                      {t('adminJob360.close')}
                    </Button>
                    <Button className="min-h-[44px]" variant="outline" disabled={busy} icon={<UserCheck className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => confirmThen(t('adminJob360.confirmFillTitle'), t('adminJob360.confirmFillBody'), t('adminJob360.fill'), { kind: 'fill', jobId })}>
                      {t('adminJob360.fill')}
                    </Button>
                  </>
                )}
                {job.status === 'closed' && (
                  <Button className="min-h-[44px]" variant="outline" disabled={busy} icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => confirmThen(t('adminJob360.confirmReopenTitle'), t('adminJob360.confirmReopenBody'), t('adminJob360.reopen'), { kind: 'reopen', jobId })}>
                    {t('adminJob360.reopen')}
                  </Button>
                )}
                {job.status === 'cancelled' && job.rejected_at && (
                  <Button className="min-h-[44px]" variant="outline" disabled={busy} icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                    onClick={() => confirmThen(t('adminJob360.confirmRestoreTitle'), t('adminJob360.confirmRestoreBody'), t('adminJob360.restore'), { kind: 'restore', jobId })}>
                    {t('adminJob360.restore')}
                  </Button>
                )}
                <Button className="min-h-[44px]" variant="outline" disabled={busy} icon={<Pencil className="h-4 w-4" aria-hidden="true" />} onClick={() => setEditing(true)}>
                  {t('adminJob360.edit')}
                </Button>
              </div>
            </Card>
          )}
          <PeopleSections
            data={data.data}
            jobOpen={live}
            canAct={canAct}
            busy={busy}
            onCloseApplication={(applicationId) => ask({ title: t('adminJob360.closeApplicationTitle'), hint: t('adminJob360.closeApplicationHint'), confirmLabel: t('adminJob360.closeApplicationConfirm'), run: (why) => ({ kind: 'closeApplication', applicationId, why }) })}
            onReopenApplication={(applicationId) => confirmThen(t('adminJob360.reopenApplicationTitle'), t('adminJob360.reopenApplicationBody'), t('adminJob360.reopenApplication'), { kind: 'reopenApplication', applicationId })}
            onCancelInterview={(interviewId) => ask({ title: t('adminJob360.cancelInterviewTitle'), hint: t('adminJob360.cancelInterviewHint'), confirmLabel: t('adminJob360.cancelInterviewConfirm'), run: (why) => ({ kind: 'cancelInterview', interviewId, why }) })}
            onRevokeInvite={(inviteId) => ask({ title: t('adminJob360.revokeInviteTitle'), hint: t('adminJob360.revokeInviteHint'), confirmLabel: t('adminJob360.revokeInviteConfirm'), run: (why) => ({ kind: 'revokeInvite', inviteId, why }) })}
            onHideMatch={(workerId) => ask({ title: t('adminJob360.hideMatchTitle'), hint: t('adminJob360.hideMatchHint'), confirmLabel: t('adminJob360.hideMatchConfirm'), run: (why) => ({ kind: 'hideMatch', jobId, workerId, why }) })}
            onShowMatch={(workerId) => confirmThen(t('adminJob360.confirmShowMatchTitle'), t('adminJob360.confirmShowMatchBody'), t('adminJob360.showMatch'), { kind: 'showMatch', jobId, workerId })}
          />
          <TrailSections data={data.data} />

          {asking && (
            <RejectReasonModal
              target="job_action"
              count={1}
              busy={act.isPending}
              title={asking.title}
              hint={asking.hint}
              confirmLabel={asking.confirmLabel}
              onClose={() => setAsking(null)}
              onConfirm={({ code, note }) => run(asking.run({ code: code ?? 'policy_violation', note }), () => setAsking(null))}
            />
          )}
          {takingDown && (
            <RejectReasonModal
              target="live_job"
              count={1}
              busy={decide.isPending}
              onClose={() => setTakingDown(false)}
              onConfirm={({ code, note }) => decide.mutate({ jobId, decision: 'reject', reasonCode: code ?? 'policy_violation', note }, done(() => setTakingDown(false)))}
            />
          )}
          {editing && <EditJobDialog job={job} busy={act.isPending} onClose={() => setEditing(false)} onSave={(fields, reason) => run({ kind: 'edit', jobId, fields, reason }, () => setEditing(false))} />}
        </div>
      )}
    </AdminPage>
  );
};
