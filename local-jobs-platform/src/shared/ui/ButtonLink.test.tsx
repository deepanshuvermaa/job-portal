import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/render';
import { ButtonLink } from './ButtonLink';
import { EmptyState } from './EmptyState';

describe('ButtonLink', () => {
  it('renders a real link with the button look and a 44px minimum target', () => {
    renderWithProviders(<ButtonLink to="/worker/jobs/7" size="sm">View job</ButtonLink>);
    const link = screen.getByRole('link', { name: 'View job' });
    expect(link).toHaveAttribute('href', '/worker/jobs/7');
    expect(link.className).toContain('min-h-[44px]');
    expect(link.className).toContain('bg-primary-600');
  });

  it('lets className override the variant classes', () => {
    renderWithProviders(<ButtonLink to="/" variant="outline" className="text-red-700">Home</ButtonLink>);
    const link = screen.getByRole('link', { name: 'Home' });
    expect(link.className).toContain('text-red-700');
    expect(link.className).not.toContain('text-gray-800');
  });
});

describe('EmptyState action', () => {
  it('renders `to` as a link', () => {
    renderWithProviders(<EmptyState title="No jobs" action={{ label: 'Browse jobs', to: '/worker/jobs' }} />);
    expect(screen.getByRole('link', { name: 'Browse jobs' })).toHaveAttribute('href', '/worker/jobs');
  });

  it('renders `onClick` as a button', () => {
    const onClick = vi.fn();
    renderWithProviders(<EmptyState title="No jobs" action={{ label: 'Retry', onClick }} />);
    screen.getByRole('button', { name: 'Retry' }).click();
    expect(onClick).toHaveBeenCalledOnce();
  });
});
