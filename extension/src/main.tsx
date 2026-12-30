import { Panel } from './Panel.tsx';
import './panel.css';
import { start } from './start.tsx';
import { onIconPressed, openLibraryPage, openLink, openPicture, youtubeTab } from './youtubeTab.ts';

chrome.runtime.onConnect.addListener(() => {}); // 受け取る相手がいないと、ループのためのつながりがすぐ切れる
start(() => <Panel youtube={youtubeTab} openLibraryPage={openLibraryPage} openLink={openLink} openPicture={openPicture} onIcon={onIconPressed} />);
