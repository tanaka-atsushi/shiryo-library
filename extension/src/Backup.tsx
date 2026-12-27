import { useEffect, useState } from 'react';
import { FOLDER } from '../../web/src/backup/files.ts';
import { isEmpty, readAll } from '../../web/src/backup/format.ts';
import { backupsIn, checkBackup, countsOf, restore, type Checked, type Listed } from '../../web/src/backup/restore.ts';
import { backUp, backupState, onBackup, type BackupState } from '../../web/src/backup/write.ts';
import { Modal } from '../../web/src/library/dialogs.tsx';
import { dropAllDrafts } from '../../web/src/note/draft.ts';
import type { LibraryDb } from '../../web/src/store/db.ts';

type Props = { db: LibraryDb; now: () => Date };
const LATE = 3 * 86_400_000;
const when = (iso: string) => new Date(iso).toLocaleString('ja-JP', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** 選ぶ控えの名前。同じ分に取ったものが並ぶときだけ、ファイル名の印を添える */
function labels(list: Listed[]): string[] {
  const names = list.map(b => b.at
    ? new Date(b.at).toLocaleString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : `${b.day}（日時を読み取れません）`);
  return names.map((n, i) => names.indexOf(n) === names.lastIndexOf(n) ? n : `${n}（${list[i]!.mark}）`);
}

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
  const [backups, setBackups] = useState<Listed[]>([]);
  const [picked, setPicked] = useState(0);
  const [checked, setChecked] = useState<Checked>();
  const [asking, setAsking] = useState(false);
  const run = async (label: string, work: () => Promise<string>) => {
    setBusy(label); setDone(''); setProblem('');
    try { setDone(await work()); } catch (e) { setProblem((e as Error).message); } finally { setBusy(''); }
  };
  const save = () => run('控えを取っています', async () =>
    await backUp(db, now(), { all: true }) === 'empty' ? '控える動画がまだありません' : '控えを取りました');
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
    return '控えから戻しました。題名などは、APIキーが設定済みなら自動で取り直します';
  });
  const start = async () => {
    if (isEmpty(await readAll(db, now()))) { await replace(); return; }
    await run('今の内容の控えを取っています', async () => { await backUp(db, now(), { all: true, fresh: true }); setAsking(true); return ''; });
  };

  const names = labels(backups);
  const n = checked && countsOf(checked);
  return (
    <section className="backup">
      <h3>控え</h3>
      <p>変更があると、Chromeのダウンロード先の「{FOLDER}」に自動で写しを残します。{state?.at ? `最後の控え: ${when(state.at)}` : 'まだ取っていません。'}</p>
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
