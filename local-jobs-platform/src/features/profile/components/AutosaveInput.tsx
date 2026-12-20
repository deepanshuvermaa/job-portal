import React, { useEffect, useRef, useState } from 'react';
import { Input, Textarea } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';

interface AutosaveInputProps {
  /** The completion key or field name; the control's id is `profile-<field>`. */
  field: string;
  label: string;
  /** The saved value. While the field is being edited the typed text shows instead. */
  value: string;
  placeholder?: string;
  type?: 'text' | 'tel';
  inputMode?: 'text' | 'numeric' | 'tel';
  autoComplete?: string;
  maxLength?: number;
  required?: boolean;
  multiline?: boolean;
  /** Translation key of the error for this text, or undefined when it is fine to save. */
  validate?: (text: string) => string | undefined;
  /** Keeps only the characters that may be typed (digits for a pincode). */
  filter?: (text: string) => string;
  onCommit: (text: string) => void;
}

const IDLE_MS = 1000;

/**
 * Saves after a second without typing, when the field loses focus, and when the screen closes, so
 * text typed just before Back is not lost (Android hides the keyboard without a blur). Only valid
 * text is saved. An error shows when the user leaves the field, never while they are typing, so
 * a half-typed GSTIN is not flagged. A save that fails drops back to the saved value.
 */
export const AutosaveInput: React.FC<AutosaveInputProps> = ({ field, value, validate, filter, multiline, onCommit, ...props }) => {
  const { t } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();
  // The last text sent, so idle then blur (or unmount) is one save, not two.
  const sent = useRef(value);
  const latest = useRef({ draft, value, validate, onCommit });
  useEffect(() => {
    latest.current = { draft, value, validate, onCommit };
  });

  /** Sends the draft if it is valid and new; returns the problem key, if any. */
  const send = () => {
    const { draft: typed, value: saved, validate: check, onCommit: save } = latest.current;
    if (typed === null) return undefined;
    const text = typed.trim();
    const problem = check?.(text);
    if (!problem && text !== saved && text !== sent.current) {
      sent.current = text;
      save(text);
    }
    return problem;
  };

  useEffect(() => {
    sent.current = value;
  }, [value]);

  useEffect(() => {
    if (draft === null) return undefined;
    const timer = window.setTimeout(send, IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [draft]);

  useEffect(() => () => void send(), []);

  const commit = () => {
    const problem = send();
    setError(problem ? t(problem) : undefined);
    if (!problem) setDraft(null);
  };

  const shared = {
    id: `profile-${field}`,
    label: props.label,
    placeholder: props.placeholder,
    maxLength: props.maxLength,
    value: draft ?? value,
    error,
    onChange: (event: { target: { value: string } }) => setDraft(filter ? filter(event.target.value) : event.target.value),
    onBlur: commit,
  };
  return multiline ? <Textarea {...shared} /> : <Input {...shared} type={props.type} inputMode={props.inputMode} autoComplete={props.autoComplete} required={props.required} />;
};
