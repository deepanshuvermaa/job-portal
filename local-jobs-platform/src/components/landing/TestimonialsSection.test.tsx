import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { api } from '../../services/api';
import { renderWithProviders } from '../../test/render';
import { initialsOf } from '../../shared/lib/initials';
import { TestimonialsSection } from './TestimonialsSection';

vi.mock('../../services/api', () => ({ api: { get: vi.fn() } }));

const ENTRY = { id: 't1', quote: 'Found a cook in two days.', quote_hindi: 'दो दिन में रसोइया मिल गया।', author_name: 'Test Person', author_role: 'Shop owner', author_company: 'Indore', photo_url: null };

describe('TestimonialsSection', () => {
  it('shows nothing until the team has added a real testimonial', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: [] } });
    const { container } = renderWithProviders(<TestimonialsSection title="What people say" lang="en" />);
    await vi.waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/public/testimonials'));
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the quote in the page language with initials where there is no photo', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: [ENTRY] } });
    renderWithProviders(<TestimonialsSection title="लोग क्या कहते हैं" lang="hi" />);
    expect(await screen.findByText('दो दिन में रसोइया मिल गया।')).toHaveAttribute('lang', 'hi');
    expect(screen.getByText('TP')).toBeInTheDocument();
    expect(screen.getByText('Shop owner · Indore')).toBeInTheDocument();
  });

  it('makes initials that read right in both scripts', () => {
    expect(initialsOf('ravi kumar verma')).toBe('RV');
    expect(initialsOf('Sunita')).toBe('S');
    expect(initialsOf('राजेश कुमार')).toBe('र');
    expect(initialsOf('  ')).toBe('');
  });
});
