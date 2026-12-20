import { describe, expect, it } from 'vitest';
import { getTranslation } from '../../utils/translations';
import type { Language } from '../../types';
import { describeMatch } from './describeMatch';

const say = (lang: Language) => (key: string, params?: Record<string, string | number>) => getTranslation(lang, key, params);

describe('describeMatch', () => {
  const reasons = { skills: { matched: 3, near: 0, of: 4 }, distance_km: 2.4, pay: 'fits', experience: 'meets', job_type: 'same' } as const;

  it('puts the reasons in the order a worker weighs them, in English', () => {
    expect(describeMatch(reasons, say('en'), 'en')).toEqual(['3 of 4 skills', '2.4 km away', 'Pay fits', 'Experience fits', 'Your kind of work']);
  });

  it('says them in plain Hindi', () => {
    expect(describeMatch(reasons, say('hi'), 'hi')).toEqual(['4 में से 3 हुनर', '2.4 किमी दूर', 'सैलरी ठीक', 'अनुभव पूरा', 'आपके काम जैसा']);
  });

  it('never shows "0 of N skills" alone: near matches are named', () => {
    const near = (n: number) => describeMatch({ skills: { matched: 0, near: n, of: 2 } }, say('en'), 'en');
    expect(near(2)).toEqual(['2 similar skills']);
    expect(near(1)).toEqual(['1 similar skill']);
    expect(describeMatch({ skills: { matched: 0, near: 2, of: 2 } }, say('hi'), 'hi')).toEqual(['2 मिलते-जुलते हुनर']);
  });

  it('counts similar skills and the near rules', () => {
    const parts = describeMatch({ skills: { matched: 2, near: 1, of: 4 }, pay: 'close', experience: 'close', job_type: 'similar' }, say('en'), 'en');
    expect(parts).toEqual(['2 of 4 skills, 1 similar', 'Pay is close', 'Almost enough experience', 'Similar work']);
  });

  it('says where when there is no distance, and never lists a mismatch', () => {
    expect(describeMatch({ same_city: true, pay: 'low', experience: 'low', job_type: 'different', skills: { matched: 0, near: 0, of: 2 } }, say('en'), 'en')).toEqual(['Same city']);
    expect(describeMatch({ preferred_location: true }, say('hi'), 'hi')).toEqual(['आपकी पसंद की जगह']);
    expect(describeMatch({ pay: 'unknown', job_type: 'unknown' }, say('en'), 'en')).toEqual([]);
  });
});
