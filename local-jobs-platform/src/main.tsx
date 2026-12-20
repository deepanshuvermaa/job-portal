import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import './index.css';
import App from './App';
import { createQueryClient } from './shared/lib/queryClient';
import { ConfirmProvider } from './shared/ui';
import { registerServiceWorker } from './app/serviceWorker';
import { installSessionCleanup } from './app/sessionCleanup';
import { AppErrorBoundary } from './app/AppErrorBoundary';
import { initErrorReporting, reloadOnce } from './app/errorReporting';
import { useAppStore } from './store/appStore';
import { loadDictionary } from './utils/translations';

void initErrorReporting();

// Vite fires this when a lazy route's file is gone after a deploy. Reload onto the new build; if
// that was just tried, let the error through to the boundary's recovery screen.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnce()) event.preventDefault();
});

const queryClient = createQueryClient();
// Logging out (or being logged out) drops cached data, switches push off and ends the server session.
installSessionCleanup(queryClient);

// Start fetching the saved language now, in parallel with the route chunk; screens wait for it (useTranslation).
void loadDictionary(useAppStore.getState().language).catch(() => undefined);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <ConfirmProvider>
            <App />
          </ConfirmProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </AppErrorBoundary>
  </StrictMode>
);

registerServiceWorker();
