import { Panel } from './Panel.tsx';
import './panel.css';
import { start } from './start.tsx';
import { onIconPressed, openLibraryPage, youtubeTab } from './youtubeTab.ts';

start(() => <Panel youtube={youtubeTab} openLibraryPage={openLibraryPage} onIcon={onIconPressed} />);
