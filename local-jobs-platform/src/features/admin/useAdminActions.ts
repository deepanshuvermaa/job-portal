import toast from 'react-hot-toast';
import { useConfirm } from '../../shared/ui';
import { useI18n } from '../../shared/lib/i18n';
import { apiErrorMessage } from '../../shared/lib/apiError';
import { useJobDecision, useSetBanned, type RejectionReason } from './api';

/** Every admin decision asks first (the reject dialog asks for the reason; ban and approve confirm), then reports the outcome. */
export function useAdminActions() {
  const { t } = useI18n();
  const confirmAction = useConfirm();
  const job = useJobDecision();
  const ban = useSetBanned();

  const notify = {
    onSuccess: () => toast.success(t('adminDashboard.saved')),
    onError: (error: unknown) => toast.error(apiErrorMessage(error, t)),
  };

  return {
    busyId: (job.isPending && job.variables?.jobId) || (ban.isPending && ban.variables?.userId) || null,

    async approveJob(jobId: string) {
      const ok = await confirmAction({
        title: t('adminJobs.confirmApproveTitle'),
        message: t('adminJobs.confirmApproveBody'),
        confirmLabel: t('adminJobs.approve'),
      });
      if (ok) job.mutate({ jobId, decision: 'approve' }, notify);
    },

    /** The reason was chosen in the reject dialog, which is the confirmation. */
    rejectJob(jobId: string, why: { code: RejectionReason; note?: string }, onDone: () => void) {
      job.mutate(
        { jobId, decision: 'reject', reasonCode: why.code, note: why.note },
        { ...notify, onSuccess: () => { notify.onSuccess(); onDone(); } },
      );
    },

    /** Banning is confirmed in BanUserDialog, which collects the optional reason; lifting a ban asks here. */
    async setBanned(userId: string, banned: boolean, reason?: string, onDone?: () => void) {
      const ok = banned || await confirmAction({
        title: t('adminUser.confirmUnbanTitle'),
        message: t('adminUser.confirmUnbanBody'),
        confirmLabel: t('adminUser.unban'),
      });
      if (ok) ban.mutate({ userId, banned, reason }, { ...notify, onSuccess: () => { notify.onSuccess(); onDone?.(); } });
    },
  };
}

export type AdminActions = ReturnType<typeof useAdminActions>;
