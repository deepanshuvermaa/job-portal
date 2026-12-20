import { api } from './api';

export const getWorkerProfile = async () => {
  const { data } = await api.get('/api/workers/profile');
  return data.data;
};

export const updateWorkerProfile = async (payload: Record<string, unknown>) => {
  const { data } = await api.put('/api/workers/profile', payload);
  return data.data;
};

export const getEmployerProfile = async () => {
  const { data } = await api.get('/api/employers/profile');
  return data.data;
};

export const updateEmployerProfile = async (payload: Record<string, unknown>) => {
  const { data } = await api.put('/api/employers/profile', payload);
  return data.data;
};
