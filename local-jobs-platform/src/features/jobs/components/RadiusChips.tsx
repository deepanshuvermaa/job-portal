import React from 'react';
import { Chip } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { RADIUS_OPTIONS_KM, type RadiusKm } from '../api';

interface RadiusChipsProps {
  value: RadiusKm | undefined;
  onChange: (radius: RadiusKm | undefined) => void;
}

/** "How far?" as chips, not a slider: pick 5, 10, 20 or 50 km, or the whole city. */
export const RadiusChips: React.FC<RadiusChipsProps> = ({ value, onChange }) => {
  const { t } = useI18n();
  return (
    <fieldset>
      <legend className="mb-2 text-base font-semibold text-gray-800">{t('jobSearch.radius')}</legend>
      <div className="flex flex-wrap gap-2">
        <Chip selected={value === undefined} onToggle={() => onChange(undefined)}>
          {t('jobSearch.radiusAny')}
        </Chip>
        {RADIUS_OPTIONS_KM.map((km) => (
          <Chip key={km} selected={value === km} onToggle={() => onChange(km)}>
            {t('jobSearch.radiusKm', { count: km })}
          </Chip>
        ))}
      </div>
    </fieldset>
  );
};
