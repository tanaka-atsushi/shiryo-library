import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { VideoDetail } from './player/VideoDetail.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App Detail={VideoDetail} />);
