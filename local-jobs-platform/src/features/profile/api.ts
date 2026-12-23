import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { api } from '../../services/api';
import { updateEmployerProfile, updateWorkerProfile } from '../../services/profiles';
import { uploadWorkerDocument } from '../../services/uploads';
import { apiErrorMessage, apiFieldErrors } from '../../shared/lib/apiError';
import { useI18n } from '../../shared/lib/i18n';
import { employerDataKeys } from '../employer/api';
import { workerKeys } from '../worker/api';

/** Computed by the server (GET and PUT of the own profile); the app never works it out itself. */
export interface ProfileCompletion {
  percent: number;
  /** Field keys still empty, in the order to ask for them. */
  missing: string[];
}

export type ProfileKind = 'worker' | 'employer';
export type ProfilePatch = Record<string, unknown>;

const SOURCES = {
  worker: { key: workerKeys.profile, save: updateWorkerProfile },
  employer: { key: employerDataKeys.profile, save: updateEmployerProfile },
} as const;

export const profileKey = (kind: ProfileKind) => SOURCES[kind].key;

export interface ProfileCache {
  completion?: ProfileCompletion;
}

/**
 * Sends one section's changes. `previous` is the cached profile from before the screen applied
 * them (see useAutosave); a failed save puts it back and says so. One toast id, so a burst of
 * saves shows one "Saved".
 */
export function useSaveProfile(kind: ProfileKind) {
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const { key, save } = SOURCES[kind];

  return useMutation({
    mutationFn: ({ patch }: { patch: ProfilePatch; previous: ProfileCache | undefined }) =>
      save(patch) as Promise<{ completion?: ProfileCompletion }>,
    onError: (error, { previous }) => {
      queryClient.setQueryData(key, previous);
      const field = apiFieldErrors(error).map(({ path }) => t(`profile.fields.${path}`)).find((label) => !label.startsWith('profile.fields.'));
      toast.error(field ? t('profile.fieldRejected', { field }) : apiErrorMessage(error, t));
    },
    onSuccess: ({ completion }, { patch }) => {
      queryClient.setQueryData<ProfileCache>(key, (old) => ({ ...old, ...(completion && { completion }) }));
      toast.success(t('profile.saved'), { id: 'profile-saved' });
      // Changing the tax ids of an approved business sends it back to review; the status comes from the server.
      if ('gst_number' in patch || 'pan_number' in patch) void queryClient.invalidateQueries({ queryKey: key });
    },
  });
}

export function useUploadVoiceIntro() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (clip: { blob: Blob; filename: string }) => {
      const form = new FormData();
      form.append('audio', clip.blob, clip.filename);
      return (await api.post('/api/workers/voice-intro', form, { headers: { 'Content-Type': 'multipart/form-data' } })).data.data as { url: string };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: workerKeys.profile }),
  });
}

export function useRemoveVoiceIntro() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.delete('/api/workers/voice-intro')).data.data as { url: null },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: workerKeys.profile }),
  });
}

/** The front of the Aadhaar card. It is stored privately and checked in the background; the profile then carries `id_check`. */
export function useUploadIdPhoto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => uploadWorkerDocument('aadhaar_front', file),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: workerKeys.profile }),
  });
}

/** A rejected profile goes back to the review queue once its owner has fixed what the admin named. */
export function useResubmitVerification(kind: ProfileKind) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.post('/api/verification/resubmit')).data.data as { message: string },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: profileKey(kind) }),
  });
}
