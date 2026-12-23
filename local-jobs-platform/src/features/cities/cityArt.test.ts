import { describe, expect, it } from 'vitest';
import { CITY_ART } from './cityArt.generated';
import { cityArtFor, citySlug } from './cityArt';
import { CITY_ART_ALT } from './altText';

describe('cityArtFor', () => {
  it("finds a city's own picture by any common spelling", () => {
    expect(cityArtFor('Lucknow')).toMatchObject({ slug: 'lucknow', own: true });
    expect(cityArtFor('Bangalore')).toMatchObject({ slug: 'bengaluru', own: true });
    expect(cityArtFor(' New Delhi ')).toMatchObject({ slug: 'delhi', own: true });
    expect(citySlug('Navi Mumbai')).toBe('navi-mumbai');
  });

  it('gives a city without art the same all-India picture every time', () => {
    const first = cityArtFor('Ahmedabad');
    expect(first.own).toBe(false);
    expect(CITY_ART[first.slug].fallback).toBe(true);
    expect(cityArtFor('ahmedabad').slug).toBe(first.slug);
    expect(cityArtFor(null).own).toBe(false);
  });

  it('has alt text in both languages for every picture', () => {
    for (const slug of Object.keys(CITY_ART)) {
      expect(CITY_ART_ALT.en[slug], slug).toBeTruthy();
      expect(CITY_ART_ALT.hi[slug], slug).toBeTruthy();
    }
  });
});
