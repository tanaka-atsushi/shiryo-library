import { createRoot } from 'react-dom/client';
import { connectTo } from '../../web/src/api.ts';
import '../../web/src/styles.css';
import { Panel } from './Panel.tsx';
import './panel.css';
import { youtubeTab } from './youtubeTab.ts';

connectTo(__APP_ORIGIN__);
createRoot(document.getElementById('root')!).render(<Panel youtube={youtubeTab} />);
