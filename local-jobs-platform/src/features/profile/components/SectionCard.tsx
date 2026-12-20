import React from 'react';
import { Card } from '../../../shared/ui';

interface SectionCardProps {
  /** The completion key this section fills, so "next step" can scroll here. */
  id: string;
  title?: string;
  hint?: string;
  children: React.ReactNode;
}

export const SectionCard: React.FC<SectionCardProps> = ({ id, title, hint, children }) => (
  <section id={`profile-${id}`} aria-labelledby={title ? `profile-${id}-title` : undefined} className="scroll-mt-4">
    <Card className="space-y-3">
      {title && (
        <h2 id={`profile-${id}-title`} className="text-lg font-semibold text-gray-900">
          {title}
        </h2>
      )}
      {hint && <p className="text-base text-gray-700">{hint}</p>}
      {children}
    </Card>
  </section>
);
