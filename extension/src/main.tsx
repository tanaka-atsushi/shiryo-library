import { Panel } from './Panel.tsx';
import './panel.css';
import { start } from './start.tsx';
import { openLibraryPage, youtubeTab } from './youtubeTab.ts';

start(<Panel youtube={youtubeTab} openLibraryPage={openLibraryPage} />);
