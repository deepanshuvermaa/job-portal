import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useI18n } from '../../../shared/lib/i18n';
import type { SeoLink } from '../api';

/** Home › Jobs in Lucknow › Driver jobs in Lucknow; the last crumb is the page itself and is not a link. */
export const Breadcrumbs: React.FC<{ links: SeoLink[] }> = ({ links }) => {
  const { t } = useI18n();
  if (links.length < 2) return null;
  return (
    <nav aria-label={t('seoPages.breadcrumb')}>
      <ol className="flex flex-wrap items-center gap-x-1 text-base text-gray-600">
        {links.map((link, i) => {
          const last = i === links.length - 1;
          return (
            <li key={link.path} className="flex min-w-0 items-center gap-1">
              {last ? (
                <span aria-current="page" className="truncate font-semibold text-gray-800">{link.label}</span>
              ) : (
                <>
                  <Link to={link.path} className="inline-flex min-h-[44px] min-w-[44px] items-center underline-offset-4 hover:text-primary-700 hover:underline">
                    {link.label}
                  </Link>
                  <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
                </>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
