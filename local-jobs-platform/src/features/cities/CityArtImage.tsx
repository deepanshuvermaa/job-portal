import React from 'react';
import { usePageLanguage } from '../../shared/lib/i18n';
import { cn } from '../../shared/lib/cn';
import { CITY_ART_ALT } from './altText';
import { cityArtFor, cityArtUrl } from './cityArt';
import { CITY_ART_WIDTHS } from './cityArt.generated';

interface CityArtProps {
  city?: string | null;
  /** The `sizes` attribute: how wide the picture is drawn, so the browser fetches the smallest file that is sharp. */
  sizes: string;
  className?: string;
  /** The page's main picture: fetched first instead of lazily. */
  priority?: boolean;
  /** Purely decorative here (the text next to it already names the city): hidden from screen readers. */
  decorative?: boolean;
}

/** A city's illustration, cropped to fill its box around the landmark. The box sets the size and shape. */
export const CityArt: React.FC<CityArtProps> = ({ city, sizes, className, priority = false, decorative = false }) => {
  const lang = usePageLanguage();
  const { slug, entry } = cityArtFor(city);
  return (
    <picture className="contents">
      <source type="image/avif" srcSet={entry.avif.map((file, i) => `${cityArtUrl(file)} ${CITY_ART_WIDTHS[i]}w`).join(', ')} sizes={sizes} />
      <img
        src={cityArtUrl(entry.webp)}
        alt={decorative ? '' : CITY_ART_ALT[lang][slug]}
        width={1200}
        height={675}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : 'auto'}
        className={cn('h-full w-full object-cover', className)}
        style={{ objectPosition: entry.focus }}
      />
    </picture>
  );
};
