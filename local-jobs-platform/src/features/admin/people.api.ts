import { api } from '../../services/api';
import { useAdminMutation, type RejectionReason } from './api';

/** What the person is told, as a preset in their language plus the admin's own words. */
export interface Reason {
  code?: RejectionReason;
  note?: string;
}

const body = ({ code, note }: Reason) => ({ ...(code ? { reason_code: code } : {}), ...(note ? { note } : {}) });
const user = (id: string) => `/api/admin/users/${id}`;

export type MediaKind =
  | 'photo' | 'logo' | 'voice_intro' | 'resume' | 'aadhaar_front' | 'aadhaar_back'
  | 'gst_certificate' | 'business_license' | 'pan_card' | 'visiting_card';

export function usePeopleActions() {
  return {
    restore: useAdminMutation(({ userId }: { userId: string }) => api.post(`${user(userId)}/restore`, {})),
    verify: useAdminMutation(({ userId, role, ...why }: { userId: string; role: 'worker' | 'employer' } & Reason & { approve: boolean }) =>
      api.put(`/api/admin/${role}s/${userId}/verify`, why.approve ? { status: 'approved' } : { status: 'rejected', ...(why.code ? { reason_code: why.code } : {}), ...(why.note ? { rejection_reason: why.note } : {}) })),
    resetVerification: useAdminMutation(({ userId, ...why }: { userId: string } & Reason) => api.put(`${user(userId)}/verification/reset`, body(why))),
    removeMedia: useAdminMutation(({ userId, kind, ...why }: { userId: string; kind: MediaKind } & Reason) => api.delete(`${user(userId)}/media/${kind}`, { data: body(why) })),
    suspendPosting: useAdminMutation(({ userId, ...why }: { userId: string } & Reason) => api.put(`${user(userId)}/posting/suspend`, body(why))),
    restorePosting: useAdminMutation(({ userId }: { userId: string }) => api.put(`${user(userId)}/posting/restore`, {})),
    revokeUnlock: useAdminMutation(({ userId, unlockId, refund, ...why }: { userId: string; unlockId: string; refund: boolean } & Reason) =>
      api.put(`${user(userId)}/unlocks/${unlockId}/revoke`, { ...body(why), refund_credit: refund })),
    reinstateUnlock: useAdminMutation(({ userId, unlockId }: { userId: string; unlockId: string }) => api.put(`${user(userId)}/unlocks/${unlockId}/reinstate`, {})),
    addNote: useAdminMutation(({ userId, note }: { userId: string; note: string }) => api.post(`${user(userId)}/notes`, { note })),
    setPassword: useAdminMutation(({ userId, password }: { userId: string; password: string }) => api.put(`${user(userId)}/password`, { password })),
    signOutEverywhere: useAdminMutation(({ userId }: { userId: string }) => api.post(`${user(userId)}/sessions/revoke`, {})),
  };
}
