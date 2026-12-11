import '@pos-med/ui/base.css';
import './pos.css';
import { ToastProvider } from '@pos-med/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ANDROID, installAndroid } from './android.ts';
import { App } from './App.tsx';

if (ANDROID) installAndroid();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
