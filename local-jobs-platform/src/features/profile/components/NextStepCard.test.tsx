import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../../../test/render';
import { NextStepCard } from './NextStepCard';
import { ProfileCompletionCard } from './ProfileCompletionCard';

const completion = { percent: 70, missing: ['voice_intro', 'locality'] };

describe('NextStepCard', () => {
  it('shows the server percentage and asks for the first missing field', () => {
    renderWithProviders(<NextStepCard kind="worker" completion={completion} onGo={() => undefined} />);
    expect(screen.getByRole('progressbar', { name: 'Profile 70% complete' })).toHaveAttribute('aria-valuenow', '70');
    expect(screen.getByText('Record a short voice message')).toBeInTheDocument();
  });

  it('hands the key to the screen when it is on the profile screen', () => {
    const onGo = vi.fn();
    renderWithProviders(<NextStepCard kind="worker" completion={completion} onGo={onGo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Do it now' }));
    expect(onGo).toHaveBeenCalledWith('voice_intro');
  });

  it('links to the profile screen at that field from a dashboard', () => {
    renderWithProviders(<NextStepCard kind="employer" completion={{ percent: 40, missing: ['gst_number'] }} />);
    expect(screen.getByRole('link', { name: 'Do it now' })).toHaveAttribute('href', '/employer/profile/edit?field=gst_number');
  });

  it('says the profile is complete when nothing is missing', () => {
    renderWithProviders(<NextStepCard kind="worker" completion={{ percent: 100, missing: [] }} />);
    expect(screen.getByText('Your profile is complete.')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('ProfileCompletionCard (dashboard mount)', () => {
  it('renders nothing while loading or once complete', () => {
    const { container, rerender } = renderWithProviders(<ProfileCompletionCard kind="worker" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ProfileCompletionCard kind="worker" completion={{ percent: 100, missing: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
