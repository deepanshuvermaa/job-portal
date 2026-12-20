import { useCallback, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { profileKey, useSaveProfile, type ProfileCache, type ProfileKind, type ProfilePatch } from './api';

const PAUSE_MS = 400;

/**
 * Per-section autosave. A change shows in the cached profile at once; changes made within a short
 * pause go out as one save, so a burst of chip taps is one request and one toast. A failed save
 * restores the profile as it was before the burst. Anything still waiting is sent when the screen closes.
 */
export function useAutosave(kind: ProfileKind) {
  const queryClient = useQueryClient();
  const { mutate } = useSaveProfile(kind);
  const key = profileKey(kind);
  const pending = useRef<ProfilePatch>({});
  const before = useRef<{ profile: ProfileCache | undefined } | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const patch = pending.current;
    const snapshot = before.current;
    pending.current = {};
    before.current = null;
    if (snapshot) mutate({ patch, previous: snapshot.profile });
  }, [mutate]);

  useEffect(() => flush, [flush]);

  return useCallback(
    (patch: ProfilePatch) => {
      before.current ??= { profile: queryClient.getQueryData<ProfileCache>(key) };
      pending.current = { ...pending.current, ...patch };
      void queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<ProfileCache>(key, (old) => ({ ...old, ...patch }));
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, PAUSE_MS);
    },
    [flush, key, queryClient],
  );
}
