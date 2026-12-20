import React, { useState, useRef, useEffect } from 'react';
import { Mic, Square, Play, Pause, Trash2, Download } from 'lucide-react';
import { Button } from '../../shared/ui';
import { cn } from '../../shared/lib/cn';
import { useI18n } from '../../shared/lib/i18n';

interface VoiceRecorderProps {
  label?: string;
  maxDuration?: number; // in seconds
  onRecordingComplete: (audioBlob: Blob, audioUrl: string) => void;
  onRecordingDelete?: () => void;
  existingAudioUrl?: string;
  /** Shown instead of the length for a clip that was saved earlier, since its length is not known here. */
  savedLabel?: string;
  helperText?: string;
}

const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export const VoiceRecorder: React.FC<VoiceRecorderProps> = ({
  label,
  maxDuration = 30,
  onRecordingComplete,
  onRecordingDelete,
  existingAudioUrl,
  savedLabel,
  helperText,
}) => {
  const { t } = useI18n();
  const [isRecording, setIsRecording] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string>(existingAudioUrl || '');
  const [micError, setMicError] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (audioUrl && !existingAudioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl, existingAudioUrl]);

  // Reads the recorder itself rather than state, so the max-duration timer can stop it.
  const stopRecording = () => {
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
    setIsRecording(false);
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const startRecording = async () => {
    setMicError(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        audioChunksRef.current.push(event.data);
      };
      mediaRecorder.onstop = () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: mediaRecorder.mimeType || 'audio/webm' });
        const url = URL.createObjectURL(audioBlob);
        setAudioUrl(url);
        onRecordingComplete(audioBlob, url);
        stream.getTracks().forEach((track) => track.stop());
      };

      mediaRecorder.start();
      setIsRecording(true);
      setRecordingTime(0);
      timerRef.current = setInterval(() => {
        setRecordingTime((prev) => {
          const next = prev + 1;
          if (next >= maxDuration) stopRecording();
          return next;
        });
      }, 1000);
    } catch {
      setMicError(true);
    }
  };

  const togglePlayPause = () => {
    if (!audioRef.current) {
      audioRef.current = new Audio(audioUrl);
      audioRef.current.onended = () => setIsPlaying(false);
    }
    if (isPlaying) audioRef.current.pause();
    else audioRef.current.play();
    setIsPlaying(!isPlaying);
  };

  const deleteRecording = () => {
    if (audioUrl && !existingAudioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl('');
    setRecordingTime(0);
    audioRef.current?.pause();
    audioRef.current = null;
    setIsPlaying(false);
    onRecordingDelete?.();
  };

  const downloadRecording = () => {
    if (!audioUrl) return;
    const a = document.createElement('a');
    a.href = audioUrl;
    a.download = `voice-intro-${Date.now()}.webm`;
    a.click();
  };

  return (
    <div className="w-full">
      {label && <p className="mb-2 text-base font-semibold text-gray-800">{label}</p>}

      <div className="card">
        {!audioUrl ? (
          <div className="py-6 text-center">
            {!isRecording ? (
              <div>
                <div className="mb-4 inline-flex h-16 w-16 items-center justify-center rounded-full bg-red-50" aria-hidden="true">
                  <Mic className="h-8 w-8 text-red-600" />
                </div>
                <div>
                  <Button type="button" variant="danger" onClick={startRecording} icon={<Mic className="h-5 w-5" aria-hidden="true" />}>
                    {t('mediaUpload.startRecording')}
                  </Button>
                </div>
                <p className="mt-2 text-base text-gray-600">{t('mediaUpload.maxDuration', { seconds: maxDuration })}</p>
                {micError && (
                  <p role="alert" className="mt-3 text-base text-red-700">
                    {t('mediaUpload.micDenied')}
                  </p>
                )}
              </div>
            ) : (
              <div>
                <div className="relative mb-4 inline-flex h-20 w-20 items-center justify-center rounded-full bg-red-50" aria-hidden="true">
                  <Mic className={cn('h-10 w-10 text-red-600', 'animate-pulse motion-reduce:animate-none')} />
                </div>
                <p className="mb-4 text-3xl font-semibold text-gray-900" aria-live="polite">
                  {formatTime(recordingTime)}
                </p>
                <Button type="button" variant="danger" onClick={stopRecording} icon={<Square className="h-5 w-5" aria-hidden="true" />}>
                  {t('mediaUpload.stopRecording')}
                </Button>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-gray-100" aria-hidden="true">
                  <div className="h-full bg-red-600" style={{ width: `${(recordingTime / maxDuration) * 100}%` }} />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="py-4">
            <div className="mb-4 flex items-center gap-4">
              <button
                type="button"
                onClick={togglePlayPause}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary-600 hover:bg-primary-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2"
                aria-label={isPlaying ? t('mediaUpload.pause') : t('mediaUpload.play')}
              >
                {isPlaying ? <Pause className="h-6 w-6 text-white" aria-hidden="true" /> : <Play className="ml-1 h-6 w-6 text-white" aria-hidden="true" />}
              </button>
              <p className="flex-1 text-base font-medium text-gray-900">{recordingTime === 0 && savedLabel ? savedLabel : t('mediaUpload.recording', { time: formatTime(recordingTime) })}</p>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="md" onClick={downloadRecording} icon={<Download className="h-4 w-4" aria-hidden="true" />}>
                {t('mediaUpload.download')}
              </Button>
              <Button type="button" variant="ghost" size="md" onClick={deleteRecording} icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}>
                {t('mediaUpload.deleteRecording')}
              </Button>
            </div>
          </div>
        )}
      </div>

      {helperText && <p className="mt-2 text-base text-gray-600">{helperText}</p>}
    </div>
  );
};
