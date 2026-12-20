import React from 'react';
import { Link } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { PageHeader } from '../../../shared/ui';
import { useI18n } from '../../../shared/lib/i18n';
import { useBillingStatus } from '../../payments/billingStatus';
import { LEGAL_DOCS, LEGAL_PATH, LEGAL_TITLE as TITLE, LEGAL_VERSION, type LegalDoc } from '../documents';



const isPlaceholder = (part: string) => /^\[[A-Z][A-Z0-9_]+\]$/.test(part);

/** Owner-only details stay visible as `[LIKE_THIS]`, highlighted, so a draft can never pass for final. */
export const WithPlaceholders: React.FC<{ text: string }> = ({ text }) => {
  const parts = text.split(/(\[[A-Z][A-Z0-9_]+\])/g);
  return (
    <>
      {parts.map((part, i) =>
        isPlaceholder(part) ? (
          <mark key={i} className="rounded bg-amber-100 px-1 font-medium text-amber-900">{part}</mark>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </>
  );
};

/** The documents that describe paying and refunds; the rest say nothing about money. */
const MONEY_DOCS: readonly LegalDoc[] = ['refund', 'terms'];

const LegalPage: React.FC<{ doc: LegalDoc }> = ({ doc }) => {
  const { t } = useI18n();
  const { employerFree } = useBillingStatus();
  return (
    <div className="min-h-screen bg-gray-50">
      <PageHeader title={t(TITLE[doc])} backTo="/" />
      <main className="mx-auto max-w-2xl space-y-6 px-4 py-6">
        {employerFree && MONEY_DOCS.includes(doc) && (
          <p role="note" className="rounded-xl border border-green-200 bg-green-50 p-4 text-base text-gray-900">{t('legal.freeNote')}</p>
        )}
        <div className="space-y-1">
          <p className="inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1 text-base font-medium text-amber-900">
            <FileText className="h-4 w-4" aria-hidden="true" />
            {t('legal.draft')} · {t('legal.version', { version: LEGAL_VERSION })}
          </p>
          <p className="text-base text-gray-700">{t('legal.placeholderNote')}</p>
        </div>
        {LEGAL_DOCS[doc].map((section) => (
          <section key={section} aria-labelledby={`${doc}-${section}`} className="space-y-2">
            <h2 id={`${doc}-${section}`} className="text-lg font-semibold text-gray-900">{t(`${doc}.${section}.title`)}</h2>
            {t(`${doc}.${section}.body`).split('\n\n').map((paragraph, i) => (
              <p key={i} className="whitespace-pre-line text-base leading-relaxed text-gray-800">
                <WithPlaceholders text={paragraph} />
              </p>
            ))}
          </section>
        ))}
        <nav aria-label={t('legal.moreTitle')} className="border-t border-gray-200 pt-4">
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {(Object.keys(LEGAL_PATH) as LegalDoc[]).filter((d) => d !== doc).map((d) => (
              <li key={d}>
                <Link to={LEGAL_PATH[d]} className="inline-flex min-h-[44px] items-center font-semibold text-primary-700 underline">{t(TITLE[d])}</Link>
              </li>
            ))}
            <li>
              <Link to="/pricing" className="inline-flex min-h-[44px] items-center font-semibold text-primary-700 underline">{t('legal.pricingLink')}</Link>
            </li>
            <li>
              <Link to="/account" className="inline-flex min-h-[44px] items-center font-semibold text-primary-700 underline">{t('legal.accountLink')}</Link>
            </li>
          </ul>
        </nav>
      </main>
    </div>
  );
};

export const TermsPage: React.FC = () => <LegalPage doc="terms" />;
export const PrivacyPage: React.FC = () => <LegalPage doc="privacy" />;
export const RefundPage: React.FC = () => <LegalPage doc="refund" />;
export const GrievancePage: React.FC = () => <LegalPage doc="grievance" />;
export const ContactPage: React.FC = () => <LegalPage doc="contact" />;
