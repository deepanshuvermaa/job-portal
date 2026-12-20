import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { useAppStore } from '../store/appStore';
import { loadDictionary } from '../utils/translations';

// Both dictionaries are loaded up front so components and getTranslation() never wait in a test.
await Promise.all([loadDictionary('en'), loadDictionary('hi')]);

// Tests assert English copy unless they switch language explicitly.
useAppStore.setState({ language: 'en' });

afterEach(() => {
  cleanup();
  useAppStore.setState({ language: 'en' });
});
