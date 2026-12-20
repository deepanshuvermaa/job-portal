import { formatDistance } from '../../shared/lib/format';
import type { Language } from '../../types';
import type { MatchReasons } from './api';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/**
 * The reasons as short phrases in the user's language: "3 of 4 skills", "2.4 km away", "Pay fits".
 * Only what is good news is said; a mismatch is simply left out, so a card never lists reasons not to apply.
 */
export function describeMatch(reasons: MatchReasons, t: Translate, lang: Language): string[] {
  const parts: string[] = [];
  const { skills } = reasons;
  if (skills && skills.matched + skills.near > 0) {
    const values = { matched: skills.matched, of: skills.of, near: skills.near };
    // "0 of 2 skills" beside "Good match" reads as a contradiction, so near matches stand alone.
    if (skills.matched === 0) parts.push(t(skills.near === 1 ? 'matching.skillsNearOnlyOne' : 'matching.skillsNearOnly', values));
    else parts.push(skills.near > 0 ? t('matching.skillsNear', values) : t('matching.skills', values));
  }
  if (typeof reasons.distance_km === 'number') parts.push(formatDistance(reasons.distance_km, lang));
  else if (reasons.preferred_location) parts.push(t('matching.preferredPlace'));
  else if (reasons.same_city) parts.push(t('matching.sameCity'));
  if (reasons.pay === 'fits') parts.push(t('matching.payFits'));
  else if (reasons.pay === 'close') parts.push(t('matching.payClose'));
  if (reasons.experience === 'meets') parts.push(t('matching.experienceMeets'));
  else if (reasons.experience === 'close') parts.push(t('matching.experienceClose'));
  if (reasons.job_type === 'same') parts.push(t('matching.typeSame'));
  else if (reasons.job_type === 'similar') parts.push(t('matching.typeSimilar'));
  return parts;
}
