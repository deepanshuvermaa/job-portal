import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { AlertTriangle, Camera, CheckCircle2, Clock, Send, Upload, XCircle } from 'lucide-react';
import { Button } from '../../../shared/ui';
import { apiErrorMessage } from '../../../shared/lib/apiError';
import { cn } from '../../../shared/lib/cn';
import { useI18n } from '../../../shared/lib/i18n';
import { workerKeys } from '../../worker/api';
import { useResubmitVerification, useUploadIdPhoto } from '../api';
import { rejectionCopy } from '../rejection';
import { SectionCard } from './SectionCard';
import type { VerificationFields } from './VerificationStatusNotice';

/** What the own profile says about the ID. The number itself is never sent, only its last 4 digits. */
export interface IdFields extends VerificationFields {
  aadhaar_front_url?: string | null;
  aadhaar_last4?: string | null;
  id_check?: string | null;
}

/** The server also takes PDF, but the automatic check reads photos only. */
const PHOTO_TYPES = ['image/jpeg', 'image/png'];
const MAX_BYTES = 5 * 1024 * 1024;
/** Check results that leave the ID for our team (aadhaar-ocr.task); `passed` approves a waiting worker by itself. */
const PROBLEMS = ['name_mismatch', 'duplicate', 'unreadable'];
/** Background tasks run every 30 s (run-background-tasks.job), so after an upload look again for a minute. */
const RECHECK_MS = 5_000;
const RECHECK_TRIES = 12;

type Status = 'none' | 'checking' | 'verified' | 'rejected' | 'name_mismatch' | 'duplicate' | 'unreadable';

function statusOf(profile: IdFields): Status {
  if (profile.verification_status === 'approved') return 'verified';
  if (profile.verification_status === 'rejected') return 'rejected';
  if (!profile.aadhaar_front_url) return 'none';
  // `passed` while still waiting means our team has it (sent again after a rejection, or reset).
  return profile.id_check && PROBLEMS.includes(profile.id_check) ? (profile.id_check as Status) : 'checking';
}

const AMBER = { Icon: AlertTriangle, tone: 'border-amber-200 bg-amber-50 text-amber-900' };
const LOOK = {
  checking: { Icon: Clock, tone: 'border-gray-200 bg-gray-50 text-gray-900' },
  verified: { Icon: CheckCircle2, tone: 'border-green-200 bg-green-50 text-green-900' },
  rejected: { Icon: XCircle, tone: 'border-red-200 bg-red-50 text-red-900' },
  name_mismatch: AMBER,
  duplicate: AMBER,
  unreadable: AMBER,
};

/**
 * The worker's own ID check: why we ask, a photo of the Aadhaar front (camera or gallery), then where the check
 * stands in plain words. Problems found by the automatic check also go to our team, which decides by hand.
 */
export const VerifyId: React.FC<{ profile: IdFields }> = ({ profile }) => {
  const { t } = useI18n();
  const upload = useUploadIdPhoto();
  const resubmit = useResubmitVerification('worker');
  const [problem, setProblem] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const [sent, setSent] = useState(false);
  const status = statusOf(profile);
  // A problem sends no notification, so show it while the worker is still here; a pass approves and notifies.
  const awaitingCheck = sent && status === 'checking' && !profile.id_check;
  useEffect(() => {
    if (!awaitingCheck) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      void queryClient.invalidateQueries({ queryKey: workerKeys.profile });
      if (++tries >= RECHECK_TRIES) window.clearInterval(timer);
    }, RECHECK_MS);
    return () => window.clearInterval(timer);
  }, [awaitingCheck, queryClient]);
  // Verified with a photo on file: nothing to send, and a new photo would start the check again.
  const canSend = !(status === 'verified' && profile.aadhaar_front_url);

  const lines = (): (string | null | undefined)[] => {
    switch (status) {
      case 'none':
        return [];
      case 'checking':
        return [t('profile.verifyId.checking')];
      case 'verified':
        return [t('profile.verifyId.verified'), profile.aadhaar_last4 ? t('profile.verifyId.last4', { digits: profile.aadhaar_last4 }) : null];
      case 'rejected': {
        const { reason, step } = rejectionCopy(profile, t);
        return [t('verificationNotice.title.worker'), reason ? t('verificationNotice.why', { reason }) : null, step];
      }
      default:
        return [t(`profile.verifyId.${status}`, { section: t('profile.basics.title') }), t('profile.verifyId.byHand')];
    }
  };
  const look = status === 'none' ? null : LOOK[status];

  const send = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // so the same photo can be picked again after a failure
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type) || file.size > MAX_BYTES) return setProblem(t('profile.verifyId.badFile'));
    setProblem(null);
    upload.mutate(file, {
      onSuccess: () => {
        setSent(true);
        toast.success(t('profile.saved'), { id: 'profile-saved' });
      },
      onError: (error) => setProblem(apiErrorMessage(error, t)),
      // The buttons were disabled while sending, so put keyboard and screen-reader users on the result.
      onSettled: () => resultRef.current?.focus(),
    });
  };

  const sendForReview = () =>
    resubmit.mutate(undefined, {
      onSuccess: () => toast.success(t('verificationNotice.sent')),
      onError: (error) => toast.error(apiErrorMessage(error, t)),
    });

  return (
    <SectionCard id="id_document" title={t('profile.verifyId.title')} hint={t('profile.verifyId.hint')}>
      <div ref={resultRef} tabIndex={-1} aria-live="polite" className="space-y-3 focus:outline-none">
        {look && (
          <div className={cn('flex gap-2 rounded-lg border p-3 text-base', look.tone)}>
            <look.Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              {lines()
                .filter(Boolean)
                .map((line, i) => (
                  <p key={i} className={i === 0 ? 'font-semibold' : undefined}>
                    {line}
                  </p>
                ))}
              {status === 'duplicate' && (
                <Link to="/contact" className="inline-flex min-h-[44px] items-center font-semibold underline">
                  {t('profile.verifyId.contact')}
                </Link>
              )}
            </div>
          </div>
        )}
        {problem && (
          <p role="alert" className="text-base font-medium text-red-700">
            {problem}
          </p>
        )}
      </div>
      {canSend && (
        <>
          <p className="text-base text-gray-700">{t('profile.verifyId.private')}</p>
          {status === 'verified' && <p className="text-base font-medium text-amber-900">{t('profile.verifyId.recheck')}</p>}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={() => cameraRef.current?.click()} disabled={upload.isPending} icon={<Camera className="h-5 w-5" aria-hidden="true" />}>
              {t('profile.verifyId.camera')}
            </Button>
            <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} loading={upload.isPending} icon={<Upload className="h-5 w-5" aria-hidden="true" />}>
              {t('profile.verifyId.choose')}
            </Button>
          </div>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={send} className="hidden" aria-label={t('profile.verifyId.camera')} />
          <input ref={fileRef} type="file" accept={PHOTO_TYPES.join(',')} onChange={send} className="hidden" aria-label={t('profile.verifyId.choose')} />
          {upload.isPending && (
            <p role="status" className="text-base text-gray-700">
              {t('mediaUpload.uploading')}
            </p>
          )}
        </>
      )}
      {status === 'rejected' && (
        <Button type="button" loading={resubmit.isPending} onClick={sendForReview} icon={<Send className="h-5 w-5" aria-hidden="true" />}>
          {t('verificationNotice.send')}
        </Button>
      )}
    </SectionCard>
  );
};
