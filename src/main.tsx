import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { requestAppFullscreen, shouldAttemptAutoFullscreen } from './utils/fullscreen';

if (shouldAttemptAutoFullscreen()) {
  void requestAppFullscreen();
}

createRoot(document.getElementById('root')!).render(<App />);
