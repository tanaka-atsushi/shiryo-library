import { App } from '../../web/src/App.tsx';
import type { DetailProps } from '../../web/src/library/detail.tsx';
import { VideoInfo } from '../../web/src/library/VideoInfo.tsx';
import { announceToAll } from '../../web/src/store/changes.ts';
import { cleanOrphans } from '../../web/src/store/images.ts';
import { refreshDue } from '../../web/src/youtube/refresh.ts';
import { Settings } from './Settings.tsx';
import { now, start, youtube } from './start.tsx';
import { openVideo } from './youtubeTab.ts';

const Detail = (p: DetailProps) => <VideoInfo {...p} openVideo={openVideo} />;

const db = await start(<App Detail={Detail} Settings={Settings} keepPlace />);
if (db) {
  // 片付けと取り直しは、画面を出した後に裏で行う
  try {
    await cleanOrphans(db, now());
    const { updated, unavailable } = await refreshDue({ db, yt: await youtube(), now });
    if (updated + unavailable) announceToAll();
  } catch (e) {
    console.error('片付けか、YouTubeの情報の更新ができませんでした', e);
  }
}
