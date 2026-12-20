import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosHeaders } from 'axios';
import { ProfileEditForm } from '../employer/components/ProfileEditForm';
import { renderWithProviders } from '../../test/render';
import { useWorkerProfile } from '../worker/api';
import { WorkerProfileForm } from '../worker/components/WorkerProfileForm';

const services = vi.hoisted(() => ({
  getWorkerProfile: vi.fn(),
  updateWorkerProfile: vi.fn(),
  getEmployerProfile: vi.fn(),
  updateEmployerProfile: vi.fn(),
}));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('../../services/profiles', () => services);
vi.mock('react-hot-toast', () => ({ default: toasts }));

const PROFILE = { full_name: 'Asha', contact_phone: '9876543210', city: 'Pune', state: 'MH', skills: ['cook'], completion: { percent: 40, missing: ['photo'] } };

const Screen: React.FC = () => {
  const { data } = useWorkerProfile();
  return data ? <WorkerProfileForm profile={data} /> : null;
};

const chip = (name: string) => screen.findByRole('button', { name });

beforeEach(() => {
  services.getWorkerProfile.mockResolvedValue(PROFILE);
  services.updateWorkerProfile.mockResolvedValue({ message: 'ok', completion: { percent: 55, missing: ['joining'] } });
  toasts.success.mockClear();
  toasts.error.mockClear();
});

describe('profile autosave', () => {
  it('names the field the server refused when a save fails validation (E-03)', async () => {
    const rejection = new AxiosError('fail', 'ERR', undefined, undefined, {
      status: 400,
      data: { code: 'VALIDATION_ERROR', errors: [{ path: 'gst_number', message: 'Enter a valid GSTIN' }] },
      statusText: '',
      headers: {},
      config: { headers: new AxiosHeaders() },
    });
    services.updateEmployerProfile.mockRejectedValue(rejection);
    renderWithProviders(<ProfileEditForm profile={{ business_name: 'Sharma Store' } as never} />);
    const gst = await screen.findByLabelText(/GST/);
    fireEvent.change(gst, { target: { value: '29abcde1234f1z5' } });
    fireEvent.blur(gst);
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('Please check the GST number and try again.'));
  });

  it('shows a tapped chip at once, then saves a burst of taps as one request and one toast', async () => {
    renderWithProviders(<Screen />);
    fireEvent.click(await chip('Night'));
    fireEvent.click(await chip('Hindi'));
    fireEvent.click(await chip('Marathi'));

    await waitFor(async () => expect(await chip('Night')).toHaveAttribute('aria-pressed', 'true'));
    expect(services.updateWorkerProfile).not.toHaveBeenCalled();

    await waitFor(() => expect(services.updateWorkerProfile).toHaveBeenCalledTimes(1));
    expect(services.updateWorkerProfile).toHaveBeenCalledWith({ shift: 'night', languages: ['hi', 'mr'] });
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Saved', { id: 'profile-saved' }));
    expect(toasts.success).toHaveBeenCalledTimes(1);
  });

  it('caps the kinds of work at 3 like signup: a 4th tap changes nothing and says how to swap (QW-09)', async () => {
    renderWithProviders(<Screen />);
    expect(await screen.findByText('Choose up to 3')).toBeInTheDocument();
    fireEvent.click(await chip('Driver'));
    fireEvent.click(await chip('Helper'));
    fireEvent.click(await chip('Plumber'));

    expect(await chip('Plumber')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('You can choose only 3. Tap one you picked to remove it first.')).toBeInTheDocument();
    await waitFor(() => expect(services.updateWorkerProfile).toHaveBeenCalledWith({ skills: ['cook', 'driver', 'helper'] }));

    fireEvent.click(await chip('Cook'));
    fireEvent.click(await chip('Plumber'));
    await waitFor(async () => expect(await chip('Plumber')).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByText('You can choose only 3. Tap one you picked to remove it first.')).not.toBeInTheDocument();
  });

  it('puts the chip back and says so when the save fails', async () => {
    services.updateWorkerProfile.mockRejectedValue(new Error('offline'));
    renderWithProviders(<Screen />);
    const day = await chip('Day');
    fireEvent.click(day);
    await waitFor(() => expect(day).toHaveAttribute('aria-pressed', 'true'));

    await waitFor(() => expect(toasts.error).toHaveBeenCalledTimes(1));
    expect(await chip('Day')).toHaveAttribute('aria-pressed', 'false');
    expect(toasts.success).not.toHaveBeenCalled();
  });

  it('saves a text field when it loses focus, and not when nothing changed', async () => {
    renderWithProviders(<Screen />);
    const area = await screen.findByLabelText('Area or locality');
    fireEvent.blur(area);
    fireEvent.change(area, { target: { value: ' Kothrud ' } });
    fireEvent.blur(area);

    await waitFor(() => expect(services.updateWorkerProfile).toHaveBeenCalledTimes(1));
    expect(services.updateWorkerProfile).toHaveBeenCalledWith({ locality: 'Kothrud' });
  });

  it('does not save text that is wrong, and shows what to fix', async () => {
    renderWithProviders(<Screen />);
    const phone = await screen.findByLabelText(/Contact phone/);
    fireEvent.change(phone, { target: { value: '12345' } });
    fireEvent.blur(phone);

    expect(await screen.findByText('Enter a 10-digit mobile number.')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(services.updateWorkerProfile).not.toHaveBeenCalled();
  });

  it('has no Save button and offers no voice recorder where the browser cannot record', async () => {
    renderWithProviders(<Screen />);
    await chip('Day');
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
    expect(screen.queryByText('Say hello in your own voice')).toBeNull();
  });
});
