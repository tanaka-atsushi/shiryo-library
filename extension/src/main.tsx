import { Panel } from './Panel.tsx';
import './panel.css';
import { start } from './start.tsx';
import { onIconPressed, openLibraryPage, openLink, openPicture, youtubeIn } from './youtubeTab.ts';

const tabId = Number(new URLSearchParams(location.search).get('tab')); // このパネルが付いているタブ
const youtube = youtubeIn(tabId);
start(() => <Panel youtube={youtube} openLibraryPage={() => openLibraryPage(tabId)} openLink={url => openLink(tabId, url)} openPicture={openPicture}
  onIcon={pressed => onIconPressed(tabId, pressed)} />);
