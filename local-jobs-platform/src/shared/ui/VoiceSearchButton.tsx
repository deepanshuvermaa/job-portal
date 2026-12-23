import React, { useEffect, useRef, useState } from 'react';
import { Mic } from 'lucide-react';
import type { Language } from '../../types';
import { cn } from '../lib/cn';

/** The part of the Web Speech API used here; TypeScript's DOM types do not include the recognition class. */
interface Recognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}
type RecognitionClass = new () => Recognition;

/** Chrome (desktop and Android, prefixed) and Safari have it; Firefox does not, so the button is not shown there. */
function recognitionClass(): RecognitionClass | undefined {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export interface VoiceSearchButtonProps {
  lang: Language;
  /** "Search by speaking": the button's accessible name and tooltip. */
  label: string;
  onText: (text: string) => void;
}

/**
 * A mic for a search box: say "driver" or "ड्राइवर" instead of typing it. The browser's own speech service turns it
 * into text; tapping again stops listening.
 */
export const VoiceSearchButton: React.FC<VoiceSearchButtonProps> = ({ lang, label, onText }) => {
  const [listening, setListening] = useState(false);
  const active = useRef<Recognition | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const Recognizer = recognitionClass();
  if (!Recognizer) return null;

  const toggle = () => {
    if (active.current) {
      active.current.abort();
      return;
    }
    const recognition = new Recognizer();
    recognition.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const text = event.results[0]?.[0]?.transcript?.trim();
      if (text) onText(text);
    };
    // Also runs after an error (no speech, mic refused), so the button always returns to rest.
    recognition.onend = () => {
      active.current = null;
      setListening(false);
    };
    try {
      recognition.start();
      active.current = recognition;
      setListening(true);
    } catch {
      active.current = null;
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      aria-pressed={listening}
      title={label}
      className={cn(
        'inline-flex h-11 w-11 items-center justify-center rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500',
        listening ? 'animate-pulse bg-red-50 text-red-600' : 'text-primary-700 hover:bg-gray-100',
      )}
    >
      <Mic className="h-5 w-5" aria-hidden="true" />
    </button>
  );
};
