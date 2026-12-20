import React, { useState } from 'react';
import { Button, Chip, Input } from '../../../shared/ui';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import type { AuthErrorKey } from '../strings';
import { fillText, useAuthStrings } from '../strings';
import { AuthLayout, StickyActions } from './AuthLayout';
import { CityField } from './CityField';
import { NotYouBar } from './NotYouBar';
import { AuthAlert, TEXT_ACTION_CLASS } from './ui';

export interface QuickProfileValues {
  name: string;
  city: string;
  picks: string[];
}

interface QuickProfileFormProps {
  title: string;
  subtitle: string;
  phone: string;
  next?: string | null;
  name: { label: string; placeholder: string; requiredError: string; autoComplete: string; maxLength?: number };
  cityLabel: string;
  chips: { legend: string; options: { value: string; label: string }[]; max: number };
  submit: { label: string; icon: React.ReactNode };
  switchRole: { label: string; icon: React.ReactNode; onClick: () => void };
  submitting: boolean;
  error: AuthErrorKey | null;
  onSubmit: (values: QuickProfileValues) => void;
}

const NAME_ID = 'quick-name';
const CITY_ID = 'quick-city';

/** One-screen quick profile (plan §4 new-user path); everything else moves to profile completion. */
export const QuickProfileForm: React.FC<QuickProfileFormProps> = (props) => {
  const { s } = useAuthStrings();
  const keyboardInset = useKeyboardInset();
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [picks, setPicks] = useState<string[]>([]);
  const [showErrors, setShowErrors] = useState(false);
  const [limitHit, setLimitHit] = useState(false);

  const nameError = showErrors && name.trim().length < 2 ? props.name.requiredError : null;
  const cityError = showErrors && city.trim().length < 2 ? s.cityRequired : null;
  const { maxLength } = props.name;
  const nameCounter = maxLength && maxLength - name.length <= maxLength / 5 ? fillText(s.charsLeft, { count: maxLength - name.length }) : undefined;

  const togglePick = (value: string) => {
    if (props.chips.max === 1) setPicks((p) => (p[0] === value ? [] : [value]));
    else if (picks.includes(value)) {
      setPicks((p) => p.filter((v) => v !== value));
      setLimitHit(false);
    } else if (picks.length < props.chips.max) setPicks((p) => [...p, value]);
    else setLimitHit(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setShowErrors(true);
    if (name.trim().length < 2) {
      document.getElementById(NAME_ID)?.focus();
      return;
    }
    if (city.trim().length < 2) {
      document.getElementById(CITY_ID)?.focus();
      return;
    }
    props.onSubmit({ name: name.trim(), city: city.trim(), picks });
  };

  return (
    <AuthLayout>
      <form noValidate onSubmit={handleSubmit} className="flex flex-1 flex-col">
        <div className="pt-4 lg:pt-0">
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-gray-900 sm:text-3xl">{props.title}</h1>
          <p className="mt-2 text-base text-gray-600">{props.subtitle}</p>
          <NotYouBar phone={props.phone} next={props.next} />
        </div>

        <div className="mt-4 space-y-6">
          <div>
            <label htmlFor={NAME_ID} className="block text-base font-medium text-gray-900">
              {props.name.label}
            </label>
            <div className="mt-2">
              <Input
                id={NAME_ID}
                name="name"
                autoComplete={props.name.autoComplete}
                placeholder={props.name.placeholder}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={props.name.maxLength}
                helperText={nameCounter}
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? `${NAME_ID}-error` : undefined}
                className={
                  nameError
                    ? 'h-14 rounded-xl border-red-500 bg-white text-lg text-gray-900 focus:ring-4 focus:ring-red-100'
                    : 'h-14 rounded-xl border-gray-300 bg-white text-lg text-gray-900 focus:border-primary-600 focus:ring-4 focus:ring-primary-100'
                }
              />
            </div>
            {nameError && <AuthAlert id={`${NAME_ID}-error`}>{nameError}</AuthAlert>}
          </div>

          <CityField id={CITY_ID} label={props.cityLabel} placeholder={s.cityPlaceholder} onChange={setCity} error={cityError} />

          <fieldset>
            <legend className="text-base font-medium text-gray-900">{props.chips.legend}</legend>
            {props.chips.max > 1 && (
              <p
                role={limitHit ? 'alert' : undefined}
                className={limitHit ? 'mt-1 text-base font-semibold text-red-700' : 'mt-1 text-base text-gray-700'}
              >
                {fillText(limitHit ? s.skillsLimitHit : s.skillsLimit, { count: props.chips.max })}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {props.chips.options.map((opt) => {
                const selected = picks.includes(opt.value);
                return (
                  <Chip
                    key={opt.value}
                    selected={selected}
                    onToggle={() => togglePick(opt.value)}
                  >
                    {opt.label}
                  </Chip>
                );
              })}
            </div>
          </fieldset>
        </div>

        {props.error && <AuthAlert>{s.errors[props.error]}</AuthAlert>}

        <Button
          type="button"
          variant="ghost"
          onClick={props.switchRole.onClick}
          className={`-ml-2 mt-6 self-start ${TEXT_ACTION_CLASS}`}
        >
          {props.switchRole.icon}
          {props.switchRole.label}
        </Button>

        <StickyActions keyboardInset={keyboardInset}>
          <Button type="submit" size="xl" fullWidth loading={props.submitting}>
            {!props.submitting && props.submit.icon}
            {props.submitting ? s.creating : props.submit.label}
          </Button>
        </StickyActions>
      </form>
    </AuthLayout>
  );
};
