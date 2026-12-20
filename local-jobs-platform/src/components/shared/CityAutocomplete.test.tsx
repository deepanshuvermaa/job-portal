import { Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../services/api';
import { translations } from '../../utils/translations';
import CityAutocomplete from './CityAutocomplete';

const english = translations.en;
afterEach(() => {
  translations.en = english;
});

describe('CityAutocomplete', () => {
  it('renders without the dictionary and shows its status text once the dictionary is in', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { success: true, data: [] } });
    delete translations.en;
    render(
      <Suspense fallback={<p>waiting for dictionary</p>}>
        <CityAutocomplete value="" onChange={() => undefined} placeholder="City" />
      </Suspense>
    );
    expect(screen.queryByText('waiting for dictionary')).not.toBeInTheDocument();
    const input = screen.getByPlaceholderText('City');

    act(() => {
      translations.en = english;
    });
    await userEvent.type(input, 'zz');
    expect(await screen.findByText('No city found')).toBeInTheDocument();
  });
});
