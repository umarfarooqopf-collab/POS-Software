import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { initDevice } from './lib/device';
import { unlockAudioOnFirstTap } from './lib/sound';
import { installErrorLogging } from './lib/errors';
import { registerServiceWorker } from './lib/swUpdate';

async function boot() {
  await initDevice();
  unlockAudioOnFirstTap();
  installErrorLogging();
  registerServiceWorker();
  // Ask the browser not to clear the offline data when storage gets low.
  navigator.storage?.persist?.().catch(() => {});
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </ErrorBoundary>
    </StrictMode>,
  );
}
boot();
