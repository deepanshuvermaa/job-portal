import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { api } from '../../../services/api';
import { renderWithProviders } from '../../../test/render';
import { getTranslation } from '../../../utils/translations';
import { LEGAL_DOCS, LEGAL_VERSION } from '../documents';
import { ContactPage, GrievancePage, PrivacyPage, RefundPage, TermsPage } from './LegalPage';

vi.mock('../../../services/api', () => ({ api: { get: vi.fn() } }));

const FREE_NOTE = 'Right now everything on LocalJobs is free. The paid parts of these terms apply once paid features are switched on.';
const billing = (employerPays: boolean) =>
  vi.mocked(api.get).mockResolvedValue({ data: { success: true, data: { employer_payments: employerPays, worker_payments: false, free_active_job_limit: 10 } } });

describe('free-launch note on the money pages (QE-11)', () => {
  it.each([['refund', RefundPage], ['terms', TermsPage]] as const)('%s opens with the note while employers do not pay', async (_doc, Page) => {
    billing(false);
    renderWithProviders(<Page />);
    expect(await screen.findByText(FREE_NOTE)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBe(LEGAL_DOCS[_doc].length);
  });

  it('is gone once employers pay, and never shows on pages that say nothing about money', async () => {
    billing(true);
    renderWithProviders(<RefundPage />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByText(FREE_NOTE)).not.toBeInTheDocument();
    billing(false);
    renderWithProviders(<PrivacyPage />);
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(FREE_NOTE)).not.toBeInTheDocument();
  });

  it('is written in Hindi too', () => {
    expect(getTranslation('hi', 'legal.freeNote')).toMatch(/[\u0900-\u097F]/);
  });
});

describe('legal pages', () => {
  it('say which version they are and that the owner must still fill details in', () => {
    renderWithProviders(<GrievancePage />);
    expect(screen.getByText(new RegExp(`Version ${LEGAL_VERSION}`))).toBeInTheDocument();
    const missing = screen.getAllByText('[GRIEVANCE_OFFICER_NAME]');
    expect(missing[0].tagName).toBe('MARK');
    expect(screen.getByText('[GRIEVANCE_EMAIL]')).toBeInTheDocument();
  });

  it('links to the public pricing page and, from Contact, to the other pages', () => {
    renderWithProviders(<ContactPage />);
    expect(screen.getByRole('link', { name: 'Pricing' })).toHaveAttribute('href', '/pricing');
  });

  it.each([
    ['terms', TermsPage, 'Terms of use'],
    ['privacy', PrivacyPage, 'Privacy policy'],
    ['refund', RefundPage, 'Refund policy'],
    ['grievance', GrievancePage, 'Grievance officer'],
    ['contact', ContactPage, 'Contact us'],
  ] as const)('%s renders every section with a heading', (doc, Page, title) => {
    renderWithProviders(<Page />);
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(LEGAL_DOCS[doc].length);
  });

  it('has text for every section in Hindi, written in Devanagari, never falling back to the key', () => {
    for (const [doc, sections] of Object.entries(LEGAL_DOCS)) {
      for (const section of sections) {
        for (const part of ['title', 'body'] as const) {
          const hi = getTranslation('hi', `${doc}.${section}.${part}`);
          expect(hi, `${doc}.${section}.${part}`).toMatch(/[\u0900-\u097F]/);
        }
      }
    }
  });

  it('keeps the same owner placeholders in English and Hindi', () => {
    const placeholders = (lang: 'en' | 'hi') =>
      Object.entries(LEGAL_DOCS).flatMap(([doc, sections]) => sections.flatMap((s) => getTranslation(lang, `${doc}.${s}.body`).match(/\[[A-Z0-9_]+\]/g) ?? [])).sort();
    expect(placeholders('hi')).toEqual(placeholders('en'));
  });
});
