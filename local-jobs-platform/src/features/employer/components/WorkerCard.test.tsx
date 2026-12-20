import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../../test/render';
import { api } from '../../../services/api';
import { WorkerCard } from './WorkerCard';

describe('WorkerCard photo', () => {
  it('loads a Cloudinary photo at twice its 56 px display size, not the original upload', () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { success: true, data: { worker_id: 'w1', unlocked: false } } });
    const { container } = renderWithProviders(
      <WorkerCard worker={{ user_id: 'w1', full_name: 'Ramesh', photo_url: 'https://res.cloudinary.com/lj/image/upload/v1/workers/r.jpg' }} />
    );
    expect(screen.getByText('Ramesh')).toBeInTheDocument();
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://res.cloudinary.com/lj/image/upload/f_auto,q_auto,c_limit,w_112/v1/workers/r.jpg');
  });
});
