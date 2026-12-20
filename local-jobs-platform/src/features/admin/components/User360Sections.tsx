import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, Undo2, Unlink } from 'lucide-react';
import { Button, Card, StatusBadge, Textarea, useConfirm } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatDate, formatINR } from '../../../shared/lib/format';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { useCan } from '../api';
import type { Review360, Unlock360, User360 } from '../insight.api';
import { usePeopleActions, type Reason } from '../people.api';
import { useSetReviewVisible } from '../reviews.api';
import { ReasonDialog } from './ReasonDialog';

const Section: React.FC<{ title: string; empty: boolean; children: React.ReactNode }> = ({ title, empty, children }) => {
  const { t } = useI18n();
  return (
    <Card>
      <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
      {empty ? <p className="mt-2 text-base text-gray-600">{t('adminUser.none')}</p> : <ul className="mt-2 divide-y divide-gray-100">{children}</ul>}
    </Card>
  );
};

const Row: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-base text-gray-800">{children}</li>
);

const NameLink: React.FC<{ to: string; children: React.ReactNode }> = ({ to, children }) => (
  <Link to={to} className="inline-flex min-h-[44px] items-center font-medium text-primary-700 underline-offset-2 hover:underline">{children}</Link>
);

const personLink = (id: string) => `/admin/users/${id}`;
const jobLink = (id: string) => `/admin/jobs/${id}`;

export const ActivitySection: React.FC<{ data: User360 }> = ({ data }) => {
  const { t, lang } = useI18n();
  const isJobs = data.activity_kind === 'jobs';
  return (
    <Section title={t(isJobs ? 'adminUser.jobs' : 'adminUser.applications')} empty={data.activity.length === 0}>
      {data.activity.map((a) => {
        const jobId = isJobs ? a.id : a.job_id;
        const title = a.title ?? a.job_title ?? t('adminPeople.untitled');
        return (
          <Row key={a.id}>
            {jobId ? <NameLink to={jobLink(jobId)}>{title}</NameLink> : <span className="font-medium">{title}</span>}
            <StatusBadge kind={isJobs ? 'job' : 'application'} status={a.status} size="sm" />
            {a.created_at && <span className="text-base text-gray-600">{formatDate(a.created_at, lang)}</span>}
          </Row>
        );
      })}
    </Section>
  );
};

export const MoneySections: React.FC<{ data: User360 }> = ({ data }) => {
  const { t, lang } = useI18n();
  return (
    <>
      <Section title={t('adminUser.payments')} empty={data.payments.length === 0}>
        {data.payments.map((p) => (
          <Row key={p.id}>
            <span className="font-medium">{formatINR(p.amount)}</span>
            <span>{t('adminUser.credits', { count: p.credits })}</span>
            <StatusBadge kind="payment" status={p.status} size="sm" />
            {p.created_at && <span className="text-base text-gray-600">{formatDate(p.created_at, lang)}</span>}
          </Row>
        ))}
      </Section>
      <Section title={t('adminUser.ledger')} empty={data.ledger.length === 0}>
        {data.ledger.map((l) => (
          <Row key={l.id}>
            <span className="font-medium">{l.delta > 0 ? `+${l.delta}` : l.delta}</span>
            <span>{l.reason.replace(/_/g, ' ')}</span>
            <span className="text-base text-gray-600">{formatDate(l.created_at, lang)}</span>
          </Row>
        ))}
      </Section>
    </>
  );
};

export const MeetingsSections: React.FC<{ data: User360 }> = ({ data }) => {
  const { t, lang } = useI18n();
  const isEmployer = data.account.role === 'employer';
  return (
    <>
      <Section title={t('adminPeople.interviews')} empty={data.interviews.length === 0}>
        {data.interviews.map((i) => (
          <Row key={i.id}>
            {i.job_id ? <NameLink to={jobLink(i.job_id)}>{i.job_title ?? t('adminPeople.untitled')}</NameLink> : <span className="font-medium">{i.job_title ?? t('adminPeople.untitled')}</span>}
            <NameLink to={personLink(i.other_id)}>{i.other_name}</NameLink>
            <StatusBadge kind="interview" status={i.status} size="sm" />
            <span className="text-base text-gray-600">{formatDate(i.scheduled_at, lang)}</span>
          </Row>
        ))}
      </Section>
      <Section title={t(isEmployer ? 'adminPeople.invitesSent' : 'adminPeople.invitesReceived')} empty={data.invites.length === 0}>
        {data.invites.map((i) => (
          <Row key={i.id}>
            <NameLink to={jobLink(i.job_id)}>{i.job_title ?? t('adminPeople.untitled')}</NameLink>
            <NameLink to={personLink(i.other_id)}>{i.other_name}</NameLink>
            <span className="text-base text-gray-600">{formatDate(i.created_at, lang)}</span>
          </Row>
        ))}
      </Section>
    </>
  );
};

/** Contacts the user unlocked or had unlocked. Revoking is the moderator's; returning the credit needs billing access too. */
export const UnlocksSection: React.FC<{ data: User360 }> = ({ data }) => {
  const { t, lang } = useI18n();
  const confirmAction = useConfirm();
  const people = usePeopleActions();
  const canRevoke = useCan('users.ban');
  const canRefund = useCan('billing.manage');
  const [target, setTarget] = useState<Unlock360 | null>(null);
  const [refund, setRefund] = useState(false);
  const userId = data.account.id;
  const done = { onSuccess: () => { toast.success(t('adminPeople.saved')); setTarget(null); }, onError: (e: unknown) => toast.error(apiErrorMessage(e, t)) };

  const reinstate = async (unlock: Unlock360) => {
    const ok = await confirmAction({ title: t('adminPeople.reinstateTitle'), message: t('adminPeople.reinstateBody'), confirmLabel: t('adminPeople.reinstate') });
    if (ok) people.reinstateUnlock.mutate({ userId, unlockId: unlock.id }, done);
  };
  const open = (unlock: Unlock360) => { setRefund(false); setTarget(unlock); };

  return (
    <Section title={t('adminUser.unlocks')} empty={data.unlocks.length === 0}>
      {data.unlocks.map((u) => (
        <Row key={u.id}>
          <NameLink to={personLink(u.employer_id)}>{u.employer_name}</NameLink>
          <span aria-hidden="true">{'\u2192'}</span>
          <NameLink to={personLink(u.worker_id)}>{u.worker_name}</NameLink>
          <span>{u.paid ? t('adminUser.creditsSpent', { count: u.credits_spent }) : t('adminPeople.freeUnlock')}</span>
          <span className="text-base text-gray-600">{formatDate(u.created_at, lang)}</span>
          {u.revoked_at ? <span className="rounded-full bg-red-50 px-3 py-1 text-base font-medium text-red-800">{t('adminPeople.revokedOn', { date: formatDate(u.revoked_at, lang) })}</span> : null}
          {canRevoke && (
            u.revoked_at ? (
              <Button variant="outline" size="sm" onClick={() => reinstate(u)} icon={<Undo2 className="h-4 w-4" aria-hidden="true" />}>{t('adminPeople.reinstate')}</Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => open(u)} icon={<Unlink className="h-4 w-4" aria-hidden="true" />}>{t('adminPeople.revoke')}</Button>
            )
          )}
        </Row>
      ))}
      {target && (
        <ReasonDialog
          title={t('adminPeople.revokeTitle', { worker: target.worker_name })}
          description={t('adminPeople.revokeBody', { employer: target.employer_name })}
          confirmLabel={t('adminPeople.revoke')}
          busy={people.revokeUnlock.isPending}
          onClose={() => setTarget(null)}
          onConfirm={(why: Reason) => people.revokeUnlock.mutate({ userId, unlockId: target.id, refund, ...why }, done)}
        >
          {target.paid && target.credits_spent > 0 && canRefund && (
            <label className="flex min-h-[44px] items-center gap-3 text-base text-gray-900">
              <input type="checkbox" className="h-5 w-5" checked={refund} onChange={(e) => setRefund(e.target.checked)} />
              {t('adminPeople.refundTick')}
            </label>
          )}
        </ReasonDialog>
      )}
    </Section>
  );
};

export const ReviewsSection: React.FC<{ data: User360 }> = ({ data }) => {
  const { t, lang } = useI18n();
  const canModerate = useCan('reviews.moderate');
  const visibility = useSetReviewVisible();
  const [target, setTarget] = useState<Review360 | null>(null);
  const done = { onSuccess: () => { toast.success(t('adminPeople.saved')); setTarget(null); }, onError: (e: unknown) => toast.error(apiErrorMessage(e, t)) };
  return (
    <Section title={t('adminPeople.reviews')} empty={data.reviews.length === 0}>
      {data.reviews.map((r) => (
        <Row key={r.id}>
          <span className="font-medium">{t('adminPeople.stars', { count: r.rating })}</span>
          <span>{t(r.reviewer_id === data.account.id ? 'adminPeople.reviewWrittenTo' : 'adminPeople.reviewWrittenBy', { name: (r.reviewer_id === data.account.id ? r.reviewee_name : r.reviewer_name) ?? t('adminReports.unknown') })}</span>
          {r.comment && <span className="basis-full text-gray-700">{r.comment}</span>}
          {r.hidden && <span className="rounded-full bg-gray-100 px-3 py-1 text-base font-medium text-gray-800">{t('adminPeople.reviewHidden')}</span>}
          {r.created_at && <span className="text-base text-gray-600">{formatDate(r.created_at, lang)}</span>}
          {canModerate && (
            r.hidden ? (
              <Button variant="outline" size="sm" loading={visibility.isPending} onClick={() => visibility.mutate({ reviewId: r.id, visible: true }, done)} icon={<Eye className="h-4 w-4" aria-hidden="true" />}>{t('adminPeople.reviewShow')}</Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setTarget(r)} icon={<EyeOff className="h-4 w-4" aria-hidden="true" />}>{t('adminPeople.reviewHide')}</Button>
            )
          )}
        </Row>
      ))}
      {target && (
        <ReasonDialog
          title={t('adminPeople.reviewHideTitle')}
          description={t('adminPeople.reviewHideBody')}
          confirmLabel={t('adminPeople.reviewHide')}
          busy={visibility.isPending}
          onClose={() => setTarget(null)}
          onConfirm={(why) => visibility.mutate({ reviewId: target.id, visible: false, reason: why.note ?? (why.code ? t(`rejectionReasons.${why.code}`) : undefined) }, done)}
        />
      )}
    </Section>
  );
};

export const NotesSection: React.FC<{ data: User360 }> = ({ data }) => {
  const { t, lang } = useI18n();
  const people = usePeopleActions();
  const [text, setText] = useState('');
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    people.addNote.mutate(
      { userId: data.account.id, note: text.trim() },
      { onSuccess: () => { setText(''); toast.success(t('adminPeople.saved')); }, onError: (e) => toast.error(apiErrorMessage(e, t)) },
    );
  };
  return (
    <Section title={t('adminPeople.notes')} empty={false}>
      <li className="py-2">
        <form onSubmit={submit} className="space-y-2" noValidate>
          <Textarea label={t('adminPeople.noteLabel')} helperText={t('adminPeople.noteHint')} value={text} maxLength={2000} rows={2} onChange={(e) => setText(e.target.value)} />
          <Button type="submit" loading={people.addNote.isPending} disabled={!text.trim()}>{t('adminPeople.noteSave')}</Button>
        </form>
      </li>
      {data.notes.map((n) => (
        <Row key={n.id}>
          <span className="basis-full text-gray-900">{n.note}</span>
          <span className="text-base text-gray-600">{n.admin_phone ?? t('adminAudit.system')} · {formatDate(n.created_at, lang)}</span>
        </Row>
      ))}
    </Section>
  );
};

export const TrailSections: React.FC<{ data: User360 }> = ({ data }) => {
  const { t, lang } = useI18n();
  return (
    <>
      <Section title={t('adminUser.reports')} empty={data.reports.length === 0}>
        {data.reports.map((r) => {
          const mine = r.reporter_id === data.account.id;
          return (
            <Row key={r.id}>
              <span className="font-medium">{t(`reportReasons.${r.reason}`)}</span>
              <StatusBadge kind="report" status={r.status} size="sm" />
              <span className="text-base text-gray-600">{t(mine ? 'adminUser.reportFiled' : 'adminUser.reportAbout')}</span>
              {mine && r.reported_name && r.reported_user_id && <NameLink to={personLink(r.reported_user_id)}>{r.reported_name}</NameLink>}
              {!mine && r.reporter_name && r.reporter_id && <NameLink to={personLink(r.reporter_id)}>{r.reporter_name}</NameLink>}
              {r.reported_job_id && <NameLink to={jobLink(r.reported_job_id)}>{r.reported_job_title ?? t('adminPeople.untitled')}</NameLink>}
            </Row>
          );
        })}
      </Section>
      <Section title={t('adminUser.trail')} empty={data.audit.length === 0}>
        {data.audit.map((a) => (
          <Row key={a.id}>
            <span className="font-medium">{t(`adminAudit.actions.${a.action}`)}</span>
            {a.details?.reason ? <span className="text-gray-700">{a.details.reason}</span> : null}
            <span className="text-base text-gray-600">{formatDate(a.created_at, lang)}</span>
          </Row>
        ))}
      </Section>
    </>
  );
};
