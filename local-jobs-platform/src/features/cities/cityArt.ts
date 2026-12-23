import { CITY_ART } from './cityArt.generated';

/** One illustration: AVIF at CITY_ART_WIDTHS, a WebP for browsers without AVIF, and where its subject sits. */
export interface CityArtEntry {
  avif: readonly string[];
  webp: string;
  /** CSS object-position that keeps the landmark in view when a wide banner crops the 16:9 picture. */
  focus: string;
  /** An all-India picture, used for cities that have none of their own. */
  fallback: boolean;
}

/** Old or alternative names people and employers type, mapped to the name the art is filed under. */
const ALIASES: Record<string, string> = {
  bangalore: 'bengaluru',
  bombay: 'mumbai',
  calcutta: 'kolkata',
  madras: 'chennai',
  trivandrum: 'thiruvananthapuram',
  cochin: 'kochi',
  ernakulam: 'kochi',
  alleppey: 'alappuzha',
  quilon: 'kollam',
  'new-delhi': 'delhi',
};

/** "Navi Mumbai" → "navi-mumbai": the server's slug rule (domain/city-aliases.ts `slugify`), used by every page path. */
export function citySlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const FALLBACKS = Object.keys(CITY_ART).filter((slug) => CITY_ART[slug].fallback);

/** A small, stable number for a string, so a city without art always gets the same all-India picture. */
function stableIndex(text: string, size: number): number {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % size;
}

/** The city's own picture, or an all-India one when it has none. `slug` is the key of the picture used. */
export function cityArtFor(city: string | null | undefined): { slug: string; entry: CityArtEntry; own: boolean } {
  const raw = citySlug(city ?? '');
  const key = ALIASES[raw] ?? raw;
  const own = CITY_ART[key];
  if (own && !own.fallback) return { slug: key, entry: own, own: true };
  const slug = FALLBACKS[stableIndex(key, FALLBACKS.length)];
  return { slug, entry: CITY_ART[slug], own: false };
}

/** Whether a city has a picture of its own (the landing page shows only those). */
export const hasOwnCityArt = (city: string) => cityArtFor(city).own;

export const cityArtUrl = (file: string) => `${import.meta.env.BASE_URL}city-art/${file}`;
