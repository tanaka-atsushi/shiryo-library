import { App } from '../../web/src/App.tsx';
import type { DetailProps } from '../../web/src/library/detail.tsx';
import { VideoInfo } from '../../web/src/library/VideoInfo.tsx';
import { draftImages } from '../../web/src/note/draft.ts';
import { announceToAll } from '../../web/src/store/changes.ts';
import type { LibraryDb } from '../../web/src/store/db.ts';
import { cleanOrphans } from '../../web/src/store/images.ts';
import { refreshDue } from '../../web/src/youtube/refresh.ts';
import { BackupSettings, BackupTime } from './Backup.tsx';
import { Settings } from './Settings.tsx';
import { now, start, youtube } from './start.tsx';
import { openVideo } from './youtubeTab.ts';

const Detail = (p: DetailProps) => <VideoInfo {...p} openVideo={openVideo} />;

const db = await start(db => {
  const AllSettings = ({ onClose }: { onClose: () => void }) =>
    <Settings onClose={onClose} onKey={() => { refresh(db); }}><BackupSettings db={db} now={now} onRestored={() => { announceToAll(); refresh(db); }} /></Settings>;
  return <App Detail={Detail} Settings={AllSettings} openVideo={openVideo} keepPlace footer={<BackupTime db={db} now={now} />} />;
});
// 片付けと取り直しは、画面を出した後に裏で行う
if (db) {
  await cleanOrphans(db, now(), draftImages()).catch(e => console.error('使っていない画像を片付けられませんでした', e));
  await refresh(db);
}

async function refresh(db: LibraryDb) {
  try {
    const { updated, unavailable } = await refreshDue({ db, yt: await youtube(), now });
    if (updated + unavailable) announceToAll();
  } catch (e) {
    console.error('YouTubeの情報の更新ができませんでした', e);
  }
}
