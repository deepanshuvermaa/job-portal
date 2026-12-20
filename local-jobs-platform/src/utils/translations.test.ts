import { describe, expect, it } from 'vitest';
import { getTranslation, translations } from './translations';
import type { Language, Translation } from '../types';

const keys = (node: Translation, prefix = ''): string[] =>
  Object.entries(node).flatMap(([k, v]) => (typeof v === 'string' ? [`${prefix}${k}`] : keys(v, `${prefix}${k}.`)));

/** One entry per strings.<lang>.ts file, keyed by path, exactly as dictionaries/<lang>.ts collects them. */
const fragments = (lang: Language): Record<string, Translation> =>
  lang === 'en'
    ? import.meta.glob<Translation>('../**/strings*.en.ts', { eager: true, import: 'default' })
    : import.meta.glob<Translation>('../**/strings*.hi.ts', { eager: true, import: 'default' });

const stem = (path: string) => path.replace(/\.(en|hi)\.ts$/, '');

describe('i18n registry', () => {
  it('has every key in both English and Hindi', () => {
    const en = keys(translations.en!).sort();
    const hi = keys(translations.hi!).sort();
    expect(en.filter((k) => !hi.includes(k))).toEqual([]);
    expect(hi.filter((k) => !en.includes(k))).toEqual([]);
  });

  it('has an English file for every Hindi file and the other way round', () => {
    expect(Object.keys(fragments('hi')).map(stem).sort()).toEqual(Object.keys(fragments('en')).map(stem).sort());
  });

  it('never lets two strings files claim the same namespace', () => {
    const namespaces = Object.values(fragments('en')).flatMap((m) => Object.keys(m));
    expect(namespaces.filter((ns, i) => namespaces.indexOf(ns) !== i)).toEqual([]);
  });

  it('keeps every placeholder in both languages', () => {
    const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const key of keys(translations.en!)) {
      expect(placeholders(getTranslation('hi', key)), key).toBe(placeholders(getTranslation('en', key)));
    }
  });

  it('has no empty string in either language', () => {
    for (const lang of ['en', 'hi'] as const) {
      expect(keys(translations[lang]!).filter((k) => getTranslation(lang, k) === ''), lang).toEqual([]);
    }
  });

  it('interpolates variables', () => {
    expect(getTranslation('en', 'payments.added', { count: 15 })).toBe('15 credits added to your account.');
    expect(getTranslation('hi', 'payments.added', { count: 15 })).toBe('आपके अकाउंट में 15 क्रेडिट जुड़ गए।');
  });

  it('returns the key itself for a missing key', () => {
    expect(getTranslation('en', 'nope.missing')).toBe('nope.missing');
  });
});
