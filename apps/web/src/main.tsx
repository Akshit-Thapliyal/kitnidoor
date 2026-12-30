import '@fontsource/mukta/400.css';
import '@fontsource/mukta/600.css';
import '@fontsource/mukta/800.css';
import './styles.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { ApiRequestError } from './api.ts';
import { App } from './App.tsx';
import { I18nProvider } from './i18n/index.tsx';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // "Not found" will not change by asking again. Network trouble might.
      retry: (failures, error) => !(error instanceof ApiRequestError) && failures < 3,
    },
  },
});

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element');
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
);
