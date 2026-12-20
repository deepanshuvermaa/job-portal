import React from 'react';
import { Link } from 'react-router-dom';
import { Card, StatusBadge } from '../../../shared/ui';
import { Button } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatDate, formatRelativeTime } from '../../../shared/lib/format';
import type { Job360 } from '../job360.api';

const BTN = 'min-h-[44px]';

const Section: React.FC<{ title: string; hint?: string; empty: boolean; children: React.ReactNode }> = ({ title, hint, empty, children }) => {
  const { t } = useI18n();
  return (
    <Card>
      <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
      {hint && <p className="mt-1 text-base text-gray-700">{hint}</p>}
      {empty ? <p className="mt-2 text-base text-gray-600">{t('adminJob360.none')}</p> : <ul className="mt-2 divide-y divide-gray-100">{children}</ul>}
    </Card>
  );
};

const Row: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 text-base text-gray-800">{children}</li>
);

/** A worker's name, linking to their User 360; never a raw id. */
const WorkerLink: React.FC<{ id: string | null; name: string | null }> = ({ id, name }) => {
  const { t } = useI18n();
  const label = name?.trim() || t('adminJob360.unnamed');
  return id ? (
    <Link to={`/admin/users/${id}`} className="inline-flex min-h-[44px] items-center font-medium text-primary-700 underline">{label}</Link>
  ) : (
    <span className="font-medium">{label}</span>
  );
};

interface Handlers {
  canAct: boolean;
  busy: boolean;
  onCloseApplication: (id: string) => void;
  onReopenApplication: (id: string) => void;
  onCancelInterview: (id: string) => void;
  onRevokeInvite: (id: string) => void;
  onHideMatch: (workerId: string) => void;
  onShowMatch: (workerId: string) => void;
}

export const PeopleSections: React.FC<{ data: Job360; jobOpen: boolean } & Handlers> = ({ data, jobOpen, canAct, busy, ...on }) => {
  const { t, lang } = useI18n();
  return (
    <>
      <Section title={t('adminJob360.applications')} empty={data.applications.length === 0}>
        {data.applications.map((a) => (
          <Row key={a.id}>
            <WorkerLink id={a.worker_id} name={a.worker_name} />
            <StatusBadge kind="application" status={a.status} size="sm" />
            {a.closed_reason && <span className="text-base text-gray-700">{t(`adminJob360.closedReason.${a.closed_reason}`)}</span>}
            <span className="text-base text-gray-600">{formatDate(a.created_at, lang)}</span>
            {canAct && (a.status === 'pending' || a.status === 'shortlisted') && (
              <Button size="sm" variant="outline" className={BTN} disabled={busy} onClick={() => on.onCloseApplication(a.id)}>{t('adminJob360.closeApplication')}</Button>
            )}
            {canAct && jobOpen && a.status === 'rejected' && a.closed_reason && (
              <Button size="sm" variant="outline" className={BTN} disabled={busy} onClick={() => on.onReopenApplication(a.id)}>{t('adminJob360.reopenApplication')}</Button>
            )}
          </Row>
        ))}
      </Section>

      <Section title={t('adminJob360.interviews')} empty={data.interviews.length === 0}>
        {data.interviews.map((i) => (
          <Row key={i.id}>
            <WorkerLink id={i.worker_id} name={i.worker_name} />
            <span>{t('adminJob360.interviewAt', { when: `${formatDate(i.scheduled_at, lang)}, ${formatRelativeTime(i.scheduled_at, lang)}` })}</span>
            <StatusBadge kind="interview" status={i.status} size="sm" />
            {canAct && i.status === 'scheduled' && (
              <Button size="sm" variant="outline" className={BTN} disabled={busy} onClick={() => on.onCancelInterview(i.id)}>{t('adminJob360.cancelInterview')}</Button>
            )}
          </Row>
        ))}
      </Section>

      <Section title={t('adminJob360.invites')} empty={data.invites.length === 0}>
        {data.invites.map((v) => (
          <Row key={v.id}>
            <WorkerLink id={v.worker_id} name={v.worker_name} />
            <span className="text-base text-gray-700">{t('adminJob360.score', { score: v.score })}</span>
            <span className="text-base text-gray-600">{t('adminJob360.invitedOn', { date: formatDate(v.created_at, lang) })}</span>
            {canAct && <Button size="sm" variant="outline" className={BTN} disabled={busy} onClick={() => on.onRevokeInvite(v.id)}>{t('adminJob360.revokeInvite')}</Button>}
          </Row>
        ))}
      </Section>

      <Section title={t('adminJob360.suggested')} hint={t('adminJob360.suggestedHint')} empty={data.matches.suggested.length === 0}>
        {data.matches.suggested.map((m) => (
          <Row key={m.worker_id}>
            <WorkerLink id={m.worker_id} name={m.worker_name} />
            <span className="text-base text-gray-700">{t('adminJob360.score', { score: m.score })}</span>
            <span className="text-base text-gray-700">{t(`adminJob360.tier.${m.tier}`)}</span>
            {m.distance_km !== null && <span className="text-base text-gray-600">{t('adminJob360.km', { km: m.distance_km })}</span>}
            {canAct && <Button size="sm" variant="outline" className={BTN} disabled={busy} onClick={() => on.onHideMatch(m.worker_id)}>{t('adminJob360.hideMatch')}</Button>}
          </Row>
        ))}
      </Section>

      {data.matches.hidden.length > 0 && (
        <Section title={t('adminJob360.hidden')} empty={false}>
          {data.matches.hidden.map((h) => (
            <Row key={h.worker_id}>
              <WorkerLink id={h.worker_id} name={h.worker_name} />
              <span className="text-base text-gray-700">{t('adminJob360.hiddenWhy', { reason: [t(`rejectionReasons.${h.reason_code}`), h.note].filter(Boolean).join('. ') })}</span>
              {canAct && <Button size="sm" variant="outline" className={BTN} disabled={busy} onClick={() => on.onShowMatch(h.worker_id)}>{t('adminJob360.showMatch')}</Button>}
            </Row>
          ))}
        </Section>
      )}
    </>
  );
};

/** The audit rows about this job, newest first, in words: what was done, by whom and why. */
export const TrailSections: React.FC<{ data: Job360 }> = ({ data }) => {
  const { t, lang } = useI18n();
  const why = (details: Record<string, unknown> | null) => {
    const code = typeof details?.reason_code === 'string' ? t(`rejectionReasons.${details.reason_code}`) : null;
    const text = [code, typeof details?.note === 'string' ? details.note : null, typeof details?.reason === 'string' ? details.reason : null].filter(Boolean).join('. ');
    return text ? t('adminJob360.log.because', { reason: text }) : null;
  };
  return (
    <>
      <Section title={t('adminJob360.reports')} empty={data.reports.length === 0}>
        {data.reports.map((r) => (
          <Row key={r.id}>
            <span className="font-medium">{t(`reportReasons.${r.reason}`)}</span>
            <StatusBadge kind="report" status={r.status} size="sm" />
            <span className="text-base text-gray-700">{t('adminJob360.reportBy', { name: r.reporter_name ?? t('adminJob360.unknown') })}</span>
            {r.description && <span className="basis-full break-words text-base text-gray-700">{r.description}</span>}
          </Row>
        ))}
      </Section>
      <Section title={t('adminJob360.history')} empty={data.history.length === 0}>
        {data.history.map((h) => (
          <Row key={h.id}>
            <span className="font-medium">{t(`adminJob360.log.${h.action}`)}</span>
            {h.actor_name && <span className="text-base text-gray-700">{t('adminJob360.log.by', { name: h.actor_name })}</span>}
            <span className="text-base text-gray-600">{formatDate(h.created_at, lang)}</span>
            {why(h.details) && <span className="basis-full break-words text-base text-gray-700">{why(h.details)}</span>}
          </Row>
        ))}
      </Section>
    </>
  );
};
