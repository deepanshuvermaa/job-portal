import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { FileText, Image, Mic, Trash2 } from 'lucide-react';
import { Button, Card, StatusBadge, useConfirm } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { formatDate } from '../../../shared/lib/format';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { useCan, type DocumentKind } from '../api';
import type { User360, UserProfile360 } from '../insight.api';
import { usePeopleActions, type MediaKind, type Reason } from '../people.api';
import { DocumentLink } from './DocumentLink';
import { Fact } from './User360Account';
import { ReasonDialog } from './ReasonDialog';

const LINK_CLASS =
  'inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-base font-medium text-gray-800 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500';

const PRIVATE: Partial<Record<MediaKind, DocumentKind>> = {
  aadhaar_front: 'aadhaar_front', aadhaar_back: 'aadhaar_back', resume: 'resume', gst_certificate: 'gst_certificate', business_license: 'business_license', pan_card: 'pan_card',
};

/** Every media slot a profile can hold, with the field that stores it. */
function mediaOf(profile: UserProfile360, role: string): [MediaKind, string | null | undefined][] {
  return role === 'worker'
    ? [['photo', profile.photo_url], ['voice_intro', profile.voice_intro_url], ['aadhaar_front', profile.aadhaar_front_url], ['aadhaar_back', profile.aadhaar_back_url], ['resume', profile.resume_url]]
    : [['logo', profile.company_logo_url], ['photo', profile.profile_photo_url], ['gst_certificate', profile.gst_certificate_url], ['business_license', profile.business_license_url], ['pan_card', profile.pan_card_url], ['visiting_card', profile.visiting_card_url]];
}

const MediaItem: React.FC<{ userId: string; kind: MediaKind; stored: string; canRemove: boolean; onRemove: () => void }> = ({ userId, kind, stored, canRemove, onRemove }) => {
  const { t } = useI18n();
  const label = t(`adminPeople.media.${kind}`);
  const privateKind = PRIVATE[kind];
  return (
    <li className="flex flex-wrap items-center gap-2">
      {privateKind ? (
        <DocumentLink userId={userId} kind={privateKind} stored={stored} label={label} />
      ) : kind === 'voice_intro' ? (
        <span className="inline-flex flex-wrap items-center gap-2">
          <Mic className="h-4 w-4 text-gray-600" aria-hidden="true" />
          <span className="text-base font-medium text-gray-800">{label}</span>
          <audio controls preload="none" src={stored} className="h-11 max-w-full" />
        </span>
      ) : (
        <a href={stored} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
          {kind === 'photo' || kind === 'logo' ? <Image className="h-4 w-4" aria-hidden="true" /> : <FileText className="h-4 w-4" aria-hidden="true" />}
          {label}
        </a>
      )}
      {canRemove && (
        <Button variant="outline" size="sm" onClick={onRemove} icon={<Trash2 className="h-4 w-4" aria-hidden="true" />} aria-label={t('adminPeople.removeMedia', { name: label })}>
          {t('adminPeople.remove')}
        </Button>
      )}
    </li>
  );
};

const FIELDS: [labelKey: string, value: (p: UserProfile360) => React.ReactNode][] = [
  ['contactPerson', (p) => p.contact_person],
  ['contactPhone', (p) => p.contact_phone],
  ['businessType', (p) => p.business_type],
  ['gender', (p) => p.gender],
  ['birth', (p) => p.date_of_birth],
  ['address', (p) => [p.address, p.locality, p.city, p.state, p.pincode].filter(Boolean).join(', ')],
  ['skills', (p) => p.skills?.join(', ')],
  ['languages', (p) => p.languages?.join(', ')],
  ['experience', (p) => (p.experience_years == null ? null : String(p.experience_years))],
  ['shift', (p) => p.shift],
  ['minimumSalary', (p) => (p.minimum_salary == null ? null : String(p.minimum_salary))],
  ['joiningDays', (p) => p.joining_days],
  ['gst', (p) => p.gst_number],
  ['pan', (p) => p.pan_number],
  ['aadhaarName', (p) => p.aadhaar_name],
  ['aadhaarLast4', (p) => p.aadhaar_last4],
  ['bio', (p) => p.bio ?? p.description],
  ['rating', (p) => (p.total_ratings ? `${p.average_rating ?? '-'} (${p.total_ratings})` : null)],
  ['hires', (p) => (p.total_hires ? String(p.total_hires) : null)],
];

type Dialog = { kind: 'media'; media: MediaKind } | { kind: 'reset' } | { kind: 'reject' } | null;

/** Every profile field, the media with view and remove, and the verification state with its history and decisions. */
export const ProfileSection: React.FC<{ data: User360 }> = ({ data }) => {
  const { t, lang } = useI18n();
  const confirmAction = useConfirm();
  const people = usePeopleActions();
  const canDecide = useCan('verification.decide');
  const canBan = useCan('users.ban');
  const [dialog, setDialog] = useState<Dialog>(null);
  const { profile, account } = data;
  if (!profile || (account.role !== 'worker' && account.role !== 'employer')) return null;
  const role = account.role;
  const live = account.deleted_at === null;
  const media = mediaOf(profile, role).filter((m): m is [MediaKind, string] => Boolean(m[1]));
  const done = { onSuccess: () => { toast.success(t('adminPeople.saved')); setDialog(null); }, onError: (e: unknown) => toast.error(apiErrorMessage(e, t)) };

  const approve = async () => {
    const ok = await confirmAction({ title: t('adminPeople.approveTitle'), message: t('adminPeople.approveBody'), confirmLabel: t('adminPeople.approve') });
    if (ok) people.verify.mutate({ userId: account.id, role, approve: true }, done);
  };
  const submitReason = (why: Reason) => {
    if (dialog?.kind === 'media') people.removeMedia.mutate({ userId: account.id, kind: dialog.media, ...why }, done);
    else if (dialog?.kind === 'reset') people.resetVerification.mutate({ userId: account.id, ...why }, done);
    else if (dialog?.kind === 'reject') people.verify.mutate({ userId: account.id, role, approve: false, ...why }, done);
  };
  const busy = people.removeMedia.isPending || people.resetVerification.isPending || people.verify.isPending;

  return (
    <Card>
      <h2 className="text-lg font-semibold text-gray-900">{t('adminUser.profile')}</h2>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {FIELDS.map(([key, value]) => {
          const shown = value(profile);
          return shown ? <Fact key={key} label={t(`adminPeople.field.${key}`)} value={shown} /> : null;
        })}
      </dl>

      <div className="mt-4 border-t border-gray-100 pt-3">
        <p className="text-base font-semibold text-gray-800">{t('adminPeople.mediaTitle')}</p>
        {media.length === 0 ? (
          <p className="mt-1 text-base text-gray-600">{t('adminDocs.none')}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {media.map(([kind, stored]) => (
              <MediaItem key={kind} userId={account.id} kind={kind} stored={stored} canRemove={canBan && live} onRemove={() => setDialog({ kind: 'media', media: kind })} />
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4 border-t border-gray-100 pt-3">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-base font-semibold text-gray-800">{t('adminUser.verification')}</p>
          <StatusBadge kind="verification" status={profile.verification_status} size="sm" />
        </div>
        {profile.rejection_code || profile.rejection_reason ? (
          <p className="mt-1 text-base text-gray-800">
            {[profile.rejection_code ? t(`rejectionReasons.${profile.rejection_code}`) : null, profile.rejection_reason].filter(Boolean).join('. ')}
          </p>
        ) : null}
        {canDecide && live && (
          <div className="mt-3 flex flex-wrap gap-2">
            {profile.verification_status !== 'approved' && <Button onClick={approve} loading={people.verify.isPending}>{t('adminPeople.approve')}</Button>}
            {profile.verification_status !== 'rejected' && <Button variant="outline" onClick={() => setDialog({ kind: 'reject' })}>{t('adminPeople.reject')}</Button>}
            {profile.verification_status !== 'pending' && <Button variant="outline" onClick={() => setDialog({ kind: 'reset' })}>{t('adminPeople.reset')}</Button>}
          </div>
        )}
        <ul className="mt-3 divide-y divide-gray-100">
          {data.verification_history.length === 0 && <li className="py-1 text-base text-gray-600">{t('adminPeople.historyNone')}</li>}
          {data.verification_history.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-x-3 py-2 text-base text-gray-800">
              <span className="font-medium">{t(`adminAudit.actions.${h.action}`)}</span>
              {h.details?.to != null && <span>{String(h.details.to)}</span>}
              {(h.details?.reason_code || h.details?.reason) && (
                <span className="text-gray-700">{[h.details.reason_code ? t(`rejectionReasons.${h.details.reason_code}`) : null, h.details.reason].filter(Boolean).join('. ')}</span>
              )}
              <span className="text-gray-600">{formatDate(h.created_at, lang)}</span>
            </li>
          ))}
        </ul>
      </div>

      {dialog && (
        <ReasonDialog
          title={t(dialog.kind === 'media' ? 'adminPeople.removeTitle' : dialog.kind === 'reset' ? 'adminPeople.resetTitle' : 'adminPeople.rejectTitle')}
          description={t(dialog.kind === 'media' ? 'adminPeople.removeBody' : dialog.kind === 'reset' ? 'adminPeople.resetBody' : 'adminPeople.rejectBody')}
          confirmLabel={t(dialog.kind === 'media' ? 'adminPeople.remove' : dialog.kind === 'reset' ? 'adminPeople.reset' : 'adminPeople.reject')}
          busy={busy}
          onClose={() => setDialog(null)}
          onConfirm={submitReason}
        />
      )}
    </Card>
  );
};
