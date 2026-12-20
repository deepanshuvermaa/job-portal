import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { VoiceRecorder } from '../../../components/shared/VoiceRecorder';
import { useI18n } from '../../../shared/lib/i18n';
import { useRemoveVoiceIntro, useUploadVoiceIntro } from '../api';
import { SectionCard } from './SectionCard';

export const VOICE_MAX_SECONDS = 30;

const EXTENSIONS: Record<string, string> = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a' };

const canRecord = () => typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

/**
 * An optional 30-second intro. The microphone is asked for only when the user taps record, and the
 * whole card is left out on browsers that cannot record, so nothing looks broken.
 */
export const VoiceIntro: React.FC<{ url?: string | null }> = ({ url }) => {
  const { t } = useI18n();
  const upload = useUploadVoiceIntro();
  const remove = useRemoveVoiceIntro();
  // A failed upload remounts the recorder so it does not keep a clip that was never saved.
  const [attempt, setAttempt] = useState(0);
  if (!canRecord()) return null;

  const onRecorded = (blob: Blob) => {
    const type = blob.type.split(';')[0] ?? '';
    upload.mutate(
      { blob, filename: `voice-intro.${EXTENSIONS[type] ?? 'webm'}` },
      {
        onSuccess: () => toast.success(t('profile.voice.uploaded'), { id: 'profile-saved' }),
        onError: () => {
          toast.error(t('profile.voice.failed'));
          setAttempt((n) => n + 1);
        },
      },
    );
  };

  return (
    <SectionCard id="voice_intro" title={t('profile.voice.title')} hint={t('profile.voice.hint')}>
      <VoiceRecorder
        key={attempt}
        maxDuration={VOICE_MAX_SECONDS}
        existingAudioUrl={url ?? undefined}
        savedLabel={t('profile.voice.saved')}
        onRecordingComplete={onRecorded}
        onRecordingDelete={() => remove.mutate(undefined, { onSuccess: () => toast.success(t('profile.voice.removed'), { id: 'profile-saved' }) })}
      />
      {upload.isPending && (
        <p role="status" className="text-base text-gray-700">
          {t('profile.voice.busy')}
        </p>
      )}
    </SectionCard>
  );
};
