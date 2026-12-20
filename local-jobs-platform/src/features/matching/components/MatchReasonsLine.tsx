import React from 'react';
import { useI18n } from '../../../shared/lib/i18n';
import { describeMatch } from '../describeMatch';
import type { MatchReasons } from '../api';

/** "3 of 4 skills · 2.4 km away · Pay fits": why this pairing was suggested. */
export const MatchReasonsLine: React.FC<{ reasons: MatchReasons }> = ({ reasons }) => {
  const { t, lang } = useI18n();
  const parts = describeMatch(reasons, t, lang);
  if (parts.length === 0) return null;
  return <p className="text-base text-gray-800">{parts.join(' · ')}</p>;
};
