import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../../test/render';
import { IdCheckCard } from '../components/DashboardSections';

describe('IdCheckCard', () => {
  it('asks a worker who never sent an ID for one, instead of saying it is being checked', async () => {
    renderWithProviders(<IdCheckCard profile={{ verification_status: 'pending', aadhaar_front_url: null }} />);
    expect(await screen.findByRole('link', { name: 'Add your ID' })).toHaveAttribute('href', '/worker/profile/edit?field=id_document');
    expect(screen.queryByText(/We are checking your ID/)).toBeNull();
  });

  it('says the ID is being checked once a photo was sent', async () => {
    renderWithProviders(<IdCheckCard profile={{ verification_status: 'pending', aadhaar_front_url: 'cld:job-platform/workers/w-1/aadhaar_front-1' }} />);
    expect(await screen.findByText('We are checking your ID. You can look at jobs meanwhile.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add your ID' })).toBeNull();
  });
});
