import { describe, expect, it } from 'vitest';
import { cityAliasGroup, cityNames, slugify } from './city-aliases';

describe('slugify', () => {
  it.each([
    ['Navi Mumbai', 'navi-mumbai'],
    ['  Pune  ', 'pune'],
    ["Cooper's Camp", 'coopers-camp'],
    ['L.A.Sagaram', 'l-a-sagaram'],
    ['V.S.K.Valasai (Dindigul-Dist.)', 'v-s-k-valasai-dindigul-dist'],
    ['Mahābalipuram', 'mahabalipuram'],
    ['ड्राइवर', ''],
  ])('%j → %j', (name, slug) => {
    expect(slugify(name)).toBe(slug);
  });
});

describe('city aliases', () => {
  it('gives every name of a city that has aliases, the canonical one first, from any of its names or slugs', () => {
    expect(cityNames('Bangalore')).toEqual(['Bengaluru', 'Bangalore']);
    expect(cityNames('bengaluru')).toEqual(['Bengaluru', 'Bangalore']);
    expect(cityNames('benares')).toEqual(['Varanasi', 'Banaras', 'Benares']);
    expect(cityNames('new-delhi')).toEqual(['Delhi', 'New Delhi']);
    expect(cityAliasGroup('Baroda')?.[0]).toBe('Vadodara');
  });

  it('leaves any other city as typed', () => {
    expect(cityNames('Pune')).toEqual(['Pune']);
    expect(cityAliasGroup('Navi Mumbai')).toBeUndefined();
  });
});
