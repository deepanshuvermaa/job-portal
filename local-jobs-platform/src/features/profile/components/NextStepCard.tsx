import React from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { Button, ButtonLink, Card } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import type { ProfileCompletion, ProfileKind } from '../api';
import { profileEditPath } from '../fields';
import { CompletionProgress } from './CompletionProgress';

interface NextStepCardProps {
  kind: ProfileKind;
  completion: ProfileCompletion;
  /** On the profile screen: scroll to the field. Without it the card links to the screen instead. */
  onGo?: (key: string) => void;
  /** `secondary` where the screen already has its own primary action (the dashboards). */
  actionVariant?: 'primary' | 'secondary';
}

/** The progress bar and the first missing field, with one tap to fill it. Nothing to ask means a done message. */
export const NextStepCard: React.FC<NextStepCardProps> = ({ kind, completion, onGo, actionVariant = 'primary' }) => {
  const { t } = useI18n();
  const next = completion.missing[0];
  const icon = <ArrowRight className="h-5 w-5" aria-hidden="true" />;
  return (
    <Card className="space-y-3">
      <CompletionProgress completion={completion} />
      {next ? (
        <>
          <div>
            <p className="text-base text-gray-700">{t('profile.nextTitle')}</p>
            <p className="text-lg font-semibold text-gray-900">{t(`profile.step.${next}`)}</p>
          </div>
          {onGo ? (
            <Button variant={actionVariant} size="md" fullWidth icon={icon} onClick={() => onGo(next)}>
              {t('profile.go')}
            </Button>
          ) : (
            <ButtonLink to={profileEditPath(kind, next)} variant={actionVariant} size="md" fullWidth icon={icon}>
              {t('profile.go')}
            </ButtonLink>
          )}
        </>
      ) : (
        <p className="flex items-center gap-2 text-base font-medium text-green-800">
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          {t('profile.complete')}
        </p>
      )}
    </Card>
  );
};
