import React from 'react';
import { ChevronDown } from 'lucide-react';
import { JsonLd } from '../../features/seo/JsonLd';

export interface FaqItem {
  q: string;
  a: string;
}

interface FAQSectionProps {
  title: string;
  items: FaqItem[];
  /** Adds FAQPage structured data. Off where the page's own structured data already carries the questions. */
  structuredData?: boolean;
}

/** Questions and answers as native disclosure widgets: keyboard and screen-reader ready, and readable without JS. */
export const FAQSection: React.FC<FAQSectionProps> = ({ title, items, structuredData = true }) => {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="faq-title" className="bg-white px-4 py-14 sm:px-6 sm:py-20">
      <div className="mx-auto max-w-3xl">
        <h2 id="faq-title" className="text-center text-3xl font-semibold tracking-tight text-gray-900 sm:text-4xl">
          {title}
        </h2>
        <div className="mt-8 divide-y divide-gray-200 overflow-hidden rounded-2xl border border-gray-200 bg-white">
          {items.map((item) => (
            <details key={item.q} className="group">
              <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-left text-lg font-semibold text-gray-900 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 sm:px-6 [&::-webkit-details-marker]:hidden">
                {item.q}
                <ChevronDown className="h-5 w-5 shrink-0 text-gray-500 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="px-5 pb-5 text-base leading-relaxed text-gray-700 sm:px-6">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
      {structuredData && (
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: items.map((item) => ({
              '@type': 'Question',
              name: item.q,
              acceptedAnswer: { '@type': 'Answer', text: item.a },
            })),
          }}
        />
      )}
    </section>
  );
};
