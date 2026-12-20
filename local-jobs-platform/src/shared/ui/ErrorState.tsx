import React from 'react';
import { AlertCircle, RotateCw } from 'lucide-react';
import { Button } from './Button';
import { useI18n } from '../lib/i18n';
import { apiErrorMessage, isConnectionError } from '../lib/apiError';

export interface ErrorStateProps {
  /** The failure; turned into a translated, user-safe message. */
  error?: unknown;
  title?: string;
  message?: string;
  onRetry?: () => void;
  retrying?: boolean;
  compact?: boolean;
}

export const ErrorState: React.FC<ErrorStateProps> = ({ error, title, message, onRetry, retrying, compact }) => {
  const { t } = useI18n();
  const text = message ?? (error !== undefined ? apiErrorMessage(error, t) : t('apiErrors.INTERNAL'));

  return (
    <div role="alert" className={compact ? 'rounded-lg border border-red-200 bg-red-50 p-4' : 'text-center py-12 px-4'}>
      <div className={compact ? 'flex items-start gap-3' : ''}>
        <AlertCircle
          className={compact ? 'h-5 w-5 text-red-700 shrink-0 mt-0.5' : 'mx-auto mb-3 h-10 w-10 text-red-600'}
          aria-hidden="true"
        />
        <div className={compact ? 'flex-1' : ''}>
          <p className="text-base font-semibold text-gray-900">{title ?? t(isConnectionError(error) ? 'ui.offlineTitle' : 'ui.errorTitle')}</p>
          <p className="mt-1 text-base text-gray-700">{text}</p>
          {onRetry && (
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={onRetry}
              loading={retrying}
              icon={<RotateCw className="h-4 w-4" aria-hidden="true" />}
            >
              {t('ui.retry')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
