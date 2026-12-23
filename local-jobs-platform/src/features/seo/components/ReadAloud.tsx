import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { useI18n } from '../../../shared/lib/i18n';
import { Button } from '../../../shared/ui';
import type { Language } from '../../../types';

const speech = () => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null);

/** A voice of the device for the language (the browser's list fills in late, hence the subscription). */
function voiceFor(lang: Language): SpeechSynthesisVoice | undefined {
  return speech()
    ?.getVoices()
    .find((voice) => voice.lang.toLowerCase().replace('_', '-').startsWith(lang));
}

function subscribe(onChange: () => void) {
  const synth = speech();
  synth?.addEventListener('voiceschanged', onChange);
  return () => synth?.removeEventListener('voiceschanged', onChange);
}

/**
 * Reads the job out loud with the phone's own voice, for people who find reading hard. Shown only when the device
 * has a voice for the page's language, so a Hindi page is never read by an English voice.
 */
export const ReadAloud: React.FC<{ text: string; lang: Language }> = ({ text, lang }) => {
  const { t } = useI18n();
  const voiceId = useSyncExternalStore(subscribe, () => voiceFor(lang)?.voiceURI ?? '', () => '');
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => () => speech()?.cancel(), []);

  if (!voiceId) return null;

  const toggle = () => {
    const synth = speech();
    const voice = voiceFor(lang);
    if (!synth || !voice) return;
    synth.cancel();
    if (speaking) {
      setSpeaking(false);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = 0.95;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    synth.speak(utterance);
    setSpeaking(true);
  };

  return (
    <Button type="button" variant="outline" size="lg" onClick={toggle} aria-pressed={speaking}>
      {speaking ? <Square className="h-5 w-5" aria-hidden="true" /> : <Volume2 className="h-5 w-5" aria-hidden="true" />}
      {speaking ? t('seoPages.stopReading') : t('seoPages.readAloud')}
    </Button>
  );
};
