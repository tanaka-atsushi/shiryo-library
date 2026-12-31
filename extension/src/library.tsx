import { App } from './App.tsx';
import { draftImages } from './note/draft.ts';
import { announceToAll } from './store/changes.ts';
import type { LibraryDb } from './store/db.ts';
import { cleanOrphans } from './store/images.ts';
import { refreshDue } from './youtube/refresh.ts';
import { BackupSettings, BackupTime } from './Backup.tsx';
import { Modal } from './library/dialogs.tsx';
import { now, start, youtube } from './start.tsx';
import { openLink, openVideo } from './youtubeTab.ts';

const db = await start(db => {
  const Settings = ({ onClose }: { onClose: () => void }) => (
    <Modal title="設定" onClose={onClose}>
      <BackupSettings db={db} now={now} onRestored={() => { announceToAll(); refresh(db); }} />
      <div className="row end"><button type="button" className="second" onClick={onClose}>閉じる</button></div>
    </Modal>
  );
  return <App Settings={Settings} onLogin={() => { refresh(db); }} openVideo={openVideo} 
    openLink={async url => { await openLink((await chrome.tabs.getCurrent()).id!, url); }} footer={<BackupTime db={db} />} />;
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
