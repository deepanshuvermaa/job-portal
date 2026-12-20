import React from 'react';
import { Star } from 'lucide-react';
import { cn } from '../../shared/lib/cn';
import { useI18n } from '../../shared/lib/i18n';

interface RatingStarsProps {
  rating: number;
  maxRating?: number;
  size?: 'sm' | 'md' | 'lg';
  showNumber?: boolean;
  onChange?: (rating: number) => void;
  readonly?: boolean;
}

const ICON = { sm: 'h-4 w-4', md: 'h-5 w-5', lg: 'h-6 w-6' };

/** Read-only stars are one labelled image; editable stars are buttons with 44px targets. */
export const RatingStars: React.FC<RatingStarsProps> = ({
  rating,
  maxRating = 5,
  size = 'md',
  showNumber = false,
  onChange,
  readonly = false,
}) => {
  const { t } = useI18n();
  const filled = Math.round(rating);
  const editable = !readonly && Boolean(onChange);
  const star = (value: number) => (
    <Star
      className={cn(ICON[size], value <= filled ? 'fill-amber-400 text-amber-500' : 'text-gray-300')}
      aria-hidden="true"
    />
  );

  return (
    <div className="inline-flex items-center gap-0.5">
      {editable ? (
        Array.from({ length: maxRating }, (_, i) => i + 1).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => onChange?.(value)}
            aria-label={t('rating.choose', { value })}
            aria-pressed={value <= filled}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
          >
            {star(value)}
          </button>
        ))
      ) : (
        <span role="img" aria-label={t('rating.label', { rating: rating.toFixed(1), max: maxRating })} className="inline-flex gap-0.5">
          {Array.from({ length: maxRating }, (_, i) => i + 1).map((value) => (
            <React.Fragment key={value}>{star(value)}</React.Fragment>
          ))}
        </span>
      )}
      {showNumber && <span className="ml-2 text-base font-medium text-gray-700" aria-hidden="true">{rating.toFixed(1)}</span>}
    </div>
  );
};
