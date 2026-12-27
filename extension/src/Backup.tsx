import { useEffect, useState } from 'react';
import { FOLDER } from '../../web/src/backup/files.ts';
import { isEmpty, readAll } from '../../web/src/backup/format.ts';
import { backupsIn, checkBackup, countsOf, restore, type Checked } from '../../web/src/backup/restore.ts';
import { backUp, backupState, onBackup, type BackupState } from '../../web/src/backup/write.ts';
import { Modal } from '../../web/src/library/dialogs.tsx';
import { dropAllDrafts } from '../../web/src/note/draft.ts';
import type { LibraryDb } from '../../web/src/store/db.ts';

type Props = { db: LibraryDb; now: () => Date };
const LATE = 3 * 86_400_000;
const when = (iso: string) => new Date(iso).toLocaleString('ja-JP', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function useBackupState(db: LibraryDb): BackupState | undefined {
  const [state, setState] = useState<BackupState>();
  useEffect(() => {
    const look = () => { backupState(db).then(setState).catch(() => {}); };
    look();
    return onBackup(look);
  }, [db]);
  return state;
}

/** 控えが取れていないときだけ出る */
export function BackupAlert({ db, now }: Props) {
  const state = useBackupState(db);
  const [busy, setBusy] = useState(false);
  const late = !!state?.since && now().getTime() - Date.parse(state.since) >= LATE;
  if (!state || (!state.problem && !late)) return null;
  const again = async () => { setBusy(true); await backUp(db, now()).catch(() => {}); setBusy(false); };
  return (
    <p role="alert" className="banner">{state.problem ?? '3日以上、控えを取れていません。'}
      <button className="second" disabled={busy} onClick={again}>もう一度控えを取る</button></p>
  );
}

export function BackupTime({ db }: Props) {
  const at = useBackupState(db)?.at;
  return at ? <p className="hint">最後の控え: {when(at)}</p> : null;
}

export function BackupSettings({ db, now, onRestored }: Props & { onRestored: () => void }) {
  const state = useBackupState(db);
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState('');
  const [problem, setProblem] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [picked, setPicked] = useState<File>();
  const [checked, setChecked] = useState<Checked>();
  const [asking, setAsking] = useState(false);
  const run = async (label: string, work: () => Promise<string>) => {
    setBusy(label); setDone(''); setProblem('');
    try { setDone(await work()); } catch (e) { setProblem((e as Error).message); } finally { setBusy(''); }
  };
  const save = () => run('控えを取っています', async () =>
    await backUp(db, now(), { all: true }) === 'empty' ? '控える動画がまだありません' : '控えを取りました');
  const look = (all: File[], file: File | undefined) => {
    setPicked(file); setChecked(undefined);
    return run('控えを確かめています', async () => {
      if (!file) throw new Error(`控えが見つかりません。「${FOLDER}」のフォルダを選んでください`);
      setChecked(await checkBackup(all, file));
      return '';
    });
  };
  const replace = () => run('戻しています', async () => {
    await restore(db, checked!, now());
    dropAllDrafts();
    onRestored();
    setChecked(undefined); setFiles([]);
    return '控えから戻しました。題名などは、APIキーが設定済みなら自動で取り直します';
  });
  const start = async () => {
    if (isEmpty(await readAll(db, now()))) { await replace(); return; }
    await run('今の内容の控えを取っています', async () => { await backUp(db, now(), { all: true, fresh: true }); setAsking(true); return ''; });
  };

  const backups = backupsIn(files);
  const n = checked && countsOf(checked);
  return (
    <section className="backup">
      <h3>控え</h3>
      <p>変更があると、Chromeのダウンロード先の「{FOLDER}」に自動で写しを残します。{state?.at ? `最後の控え: ${when(state.at)}` : 'まだ取っていません。'}</p>
      <button type="button" className="second" disabled={!!busy} onClick={save}>今すぐ控えを取る</button>
      <h3>控えから戻す</h3>
      <label>控えのフォルダ（{FOLDER}）を選ぶ
        <input type="file" multiple disabled={!!busy} ref={el => { el?.setAttribute('webkitdirectory', ''); }}
          onChange={e => { const all = [...e.target.files ?? []]; setFiles(all); look(all, backupsIn(all)[0]); }} />
      </label>
      {backups.length > 1 && picked && (
        <label>どの控えに戻しますか
          <select disabled={!!busy} value={backups.indexOf(picked)} onChange={e => look(files, backups[Number(e.target.value)])}>
            {backups.map((f, i) => <option key={i} value={i}>{f.name.slice(5, 15)}（{f.name.slice(16, 20)}）</option>)}
          </select>
        </label>
      )}
      {checked && n && (
        <div>
          <p>{when(checked.backup.exportedAt)}の控え: 動画{n.videos}本、テーマ{n.themes}個、メモ{n.memos}件、ノート{n.notes}件、画像{n.images}枚</p>
          {checked.missingImages.length > 0 && <p className="problem">画像が{checked.missingImages.length}枚、見つからないか壊れています。それ以外は戻せます。</p>}
          <button type="button" className="second" disabled={!!busy} onClick={start}>この控えから戻す</button>
        </div>
      )}
      {busy && <p role="status">{busy}…</p>}
      {done && <p role="status">{done}</p>}
      {problem && <p role="alert" className="problem">{problem}</p>}
      {asking && (
        <Modal title="控えから戻す" onClose={() => setAsking(false)}>
          <p>今の動画、テーマ、メモ、ノートを、選んだ控えの内容に置き換えます。今の内容の控えは、たった今取りました。</p>
          <div className="row end">
            <button type="button" className="second" autoFocus onClick={() => setAsking(false)}>キャンセル</button>
            <button type="button" className="danger" onClick={() => { setAsking(false); replace(); }}>置き換える</button>
          </div>
        </Modal>
      )}
    </section>
  );
}
