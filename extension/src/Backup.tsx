import { useEffect, useState } from 'react';
import { FOLDER } from './backup/files.ts';
import { isEmpty, readAll } from './backup/format.ts';
import { backupsIn, checkBackup, countsOf, restore, type Checked, type Listed } from './backup/restore.ts';
import { backUp, lastBackup, onBackup } from './backup/write.ts';
import { Modal } from './library/dialogs.tsx';
import { dropAllDrafts } from './note/draft.ts';
import type { LibraryDb } from './store/db.ts';

const when = (iso: string) => new Date(iso).toLocaleString('ja-JP', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** 選ぶ控えの名前。同じ分に取ったものが並ぶときだけ、ファイル名の印を添える */
function labels(list: Listed[]): string[] {
  const names = list.map(b => b.at
    ? new Date(b.at).toLocaleString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : `${b.day}（日時を読み取れません）`);
  return names.map((n, i) => names.indexOf(n) === names.lastIndexOf(n) ? n : `${n}（${list[i]!.mark}）`);
}

function useLastBackup(db: LibraryDb): string | undefined {
  const [at, setAt] = useState<string>();
  useEffect(() => {
    const look = () => { lastBackup(db).then(setAt).catch(() => {}); };
    look();
    return onBackup(look);
  }, [db]);
  return at;
}

export function BackupTime({ db }: { db: LibraryDb }) {
  const at = useLastBackup(db);
  return at ? <p className="hint">最後の控え: {when(at)}</p> : null;
}

export function BackupSettings({ db, now, onRestored }: { db: LibraryDb; now: () => Date; onRestored: () => void }) {
  const at = useLastBackup(db);
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState('');
  const [problem, setProblem] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [backups, setBackups] = useState<Listed[]>([]);
  const [picked, setPicked] = useState(0);
  const [checked, setChecked] = useState<Checked>();
  const [asking, setAsking] = useState(false);
  const run = async (label: string, work: () => Promise<string>) => {
    setBusy(label); setDone(''); setProblem('');
    try { setDone(await work()); } catch (e) { setProblem((e as Error).message); } finally { setBusy(''); }
  };
  const save = () => run('控えを取っています', async () =>
    await backUp(db, now()) === 'empty' ? '控える動画がまだありません' : '控えを取りました');
  const look = (all: File[], known: Listed[] | null, index: number) => {
    setPicked(index); setChecked(undefined);
    return run('控えを確かめています', async () => {
      const list = known ?? await backupsIn(all);
      setFiles(all); setBackups(list);
      if (!list[index]) throw new Error(`控えが見つかりません。「${FOLDER}」のフォルダを選んでください`);
      setChecked(await checkBackup(all, list[index].file));
      return '';
    });
  };
  const replace = () => run('戻しています', async () => {
    await restore(db, checked!, now());
    dropAllDrafts();
    onRestored();
    setChecked(undefined); setFiles([]); setBackups([]);
    return '控えから戻しました。題名などは、Googleにログインしていれば自動で取り直します';
  });
  const start = async () => { if (isEmpty(await readAll(db, now()))) await replace(); else setAsking(true); };

  const names = labels(backups);
  const n = checked && countsOf(checked);
  return (
    <section className="backup">
      <h3>控え</h3>
      <p>ボタンを押したときだけ、Chromeのダウンロード先の「{FOLDER}」に写しを残します。{at ? `最後の控え: ${when(at)}` : 'まだ取っていません。'}</p>
      <button type="button" className="second" disabled={!!busy} onClick={save}>今すぐ控えを取る</button>
      <h3>控えから戻す</h3>
      <label>控えのフォルダ（{FOLDER}）を選ぶ
        {/* 前の選択が残っていると、同じフォルダを選んでも、Chromeが知らせてくれない */}
        <input type="file" multiple disabled={!!busy} onClick={e => { e.currentTarget.value = ''; }} ref={el => { el?.setAttribute('webkitdirectory', ''); }}
          onChange={e => { look([...e.target.files ?? []], null, 0); }} />
      </label>
      {backups.length > 1 && (
        <label>どの控えに戻しますか
          <select disabled={!!busy} value={picked} onChange={e => look(files, backups, Number(e.target.value))}>
            {names.map((name, i) => <option key={i} value={i}>{name}</option>)}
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
          <p>今の動画、テーマ、メモ、ノートを、選んだ控えの内容に置き換えます。今の内容は消え、元に戻せません。残したいときは、キャンセルして、先に「今すぐ控えを取る」を押してください。</p>
          <div className="row end">
            <button type="button" className="second" autoFocus onClick={() => setAsking(false)}>キャンセル</button>
            <button type="button" className="danger" onClick={() => { setAsking(false); replace(); }}>置き換える</button>
          </div>
        </Modal>
      )}
    </section>
  );
}
