import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../../test/render';
import { JobRejectionNote } from './JobRejectionNote';

describe('JobRejectionNote', () => {
  it('tells the employer the reason and the note, not just "Cancelled"', () => {
    renderWithProviders(<JobRejectionNote job={{ status: 'cancelled', rejection_reason: 'asks_for_money', rejection_note: 'Remove the fee' }} />);
    expect(screen.getByText('Rejected: It asks candidates for money')).toBeInTheDocument();
    expect(screen.getByText('Note from our team: Remove the fee')).toBeInTheDocument();
  });

  it('says nothing for a job the employer cancelled themselves', () => {
    const { container } = renderWithProviders(<JobRejectionNote job={{ status: 'cancelled' }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
