import React from 'react';
import CityAutocomplete from '../../../components/shared/CityAutocomplete';
import { cn } from '../../../shared/lib/cn';
import { AuthAlert } from './ui';

interface CityFieldProps {
  id: string;
  label: string;
  placeholder: string;
  onChange: (city: string) => void;
  error?: string | null;
}

/**
 * City input on top of the shared CityAutocomplete. A picked suggestion and plain typed
 * text both count, so signup still works when suggestions don't load on a weak network.
 */
export const CityField: React.FC<CityFieldProps> = ({ id, label, placeholder, onChange, error }) => {
  const errorId = `${id}-error`;

  return (
    <div>
      <label htmlFor={id} className="block text-base font-medium text-gray-900">
        {label}
      </label>
      <div
        className="mt-2"
        onChange={(e: React.FormEvent<HTMLDivElement>) => {
          const typed = (e.target as HTMLInputElement).value ?? '';
          onChange(typed.split(',')[0].trim());
        }}
      >
        <CityAutocomplete
          value=""
          onChange={(city) => onChange(city)}
          placeholder={placeholder}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={cn(
            'h-14 rounded-xl border bg-white text-lg text-gray-900 focus:ring-4',
            error ? 'border-red-500 focus:ring-red-100' : 'border-gray-300 focus:border-primary-600 focus:ring-primary-100'
          )}
        />
      </div>
      {error && <AuthAlert id={errorId}>{error}</AuthAlert>}
    </div>
  );
};
