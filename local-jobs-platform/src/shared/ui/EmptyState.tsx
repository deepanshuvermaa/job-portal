import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { Button } from './Button';
import { ButtonLink } from './ButtonLink';

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  /** The next step (UX_PRINCIPLES rule 6): every empty state should offer one. `to` renders a link, `onClick` a button. */
  action?: { label: string; to?: string; onClick?: () => void; icon?: React.ReactNode };
}

export const EmptyState: React.FC<EmptyStateProps> = ({ icon: Icon, title, description, action }) => (
  <div className="text-center py-12 px-4">
    {Icon && (
      <div className="mx-auto mb-4 h-14 w-14 rounded-full bg-gray-100 flex items-center justify-center">
        <Icon className="h-7 w-7 text-gray-500" aria-hidden="true" />
      </div>
    )}
    <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
    {description && <p className="mt-1 text-base text-gray-600 max-w-md mx-auto">{description}</p>}
    {action?.to && !action.onClick ? (
      <ButtonLink to={action.to} className="mt-5" icon={action.icon}>
        {action.label}
      </ButtonLink>
    ) : action ? (
      <Button className="mt-5" icon={action.icon} onClick={action.onClick}>
        {action.label}
      </Button>
    ) : null}
  </div>
);
