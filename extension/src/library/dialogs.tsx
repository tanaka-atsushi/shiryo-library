import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ImportResult, Theme } from '../shared/types.ts';
import { api, type Choose } from '../api.ts';
import { importSummary, stopMessage } from '../format.ts';

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current!.open) ref.current!.showModal(); }, []);
  return <dialog ref={ref} aria-label={title} onClose={onClose}><h2>{title}</h2>{children}</dialog>;
}

export function ConfirmDialog(p: { title: string; message: string; onOk: () => void; onClose: () => void }) {
  return (
    <Modal title={p.title} onClose={p.onClose}>
      <p>{p.message}</p>
      <div className="row end">
        <button className="second" autoFocus onClick={p.onClose}>キャンセル</button>
        <button className="danger" onClick={() => { p.onClose(); p.onOk(); }}>削除する</button>
      </div>
    </Modal>
  );
}

export function NameDialog(p: { title: string; initial?: string; onOk: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(p.initial ?? '');
  return (
    <Modal title={p.title} onClose={p.onClose}>
      <form onSubmit={e => { e.preventDefault(); if (name.trim()) { p.onClose(); p.onOk(name.trim()); } }}>
        <label>テーマの名前<input autoFocus required maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label>
        <div className="row end">
          <button type="button" className="second" onClick={p.onClose}>キャンセル</button>
          <button className="primary">保存</button>
        </div>
      </form>
    </Modal>
  );
}

export function AddUrlDialog(p: {
  themes: Theme[]; themeId: number | null; onClose: () => void; onImported: (r: ImportResult) => void; onSettings: () => void;
}) {
  const [url, setUrl] = useState('');
  const [themeId, setThemeId] = useState(p.themeId);
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [problem, setProblem] = useState('');
  const [badKey, setBadKey] = useState(false);

  async function submit(choose?: Choose) {
    setBusy(true); setProblem(''); setBadKey(false);
    try {
      const r = await api.importUrl(url.trim(), themeId, choose);
      if ('needsChoice' in r) { setChoosing(true); return; }
      p.onImported(r);
      setBadKey(r.stopped?.reason === 'key');
      if (r.stopped) setProblem(`${stopMessage(r.stopped)}${r.videoIds.length ? `（${importSummary(r)}まで取り込みました）` : ''}`);
      else p.onClose();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="URLを追加" onClose={p.onClose}>
      <form onSubmit={e => { e.preventDefault(); if (!choosing) submit(); }}>
        <label>動画またはプレイリストのURL
          <input autoFocus required value={url} placeholder="https://www.youtube.com/watch?v=…"
            onChange={e => { setUrl(e.target.value); setChoosing(false); }} />
        </label>
        <label>追加先
          <select value={themeId ?? ''} onChange={e => setThemeId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">未整理</option>
            {p.themes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        {problem && <p role="alert" className="problem">{problem} {badKey &&
          <button type="button" className="second" onClick={() => { setProblem(''); p.onSettings(); }}>APIキーを設定する</button>}</p>}
        {choosing && <p>このURLには、動画とプレイリストの両方が含まれています。どちらを取り込みますか？</p>}
        <div className="row end">
          <button type="button" className="second" onClick={p.onClose}>{busy ? '閉じる' : 'キャンセル'}</button>
          {choosing ? <>
            <button type="button" className="second" disabled={busy} onClick={() => submit('playlist')}>プレイリスト全体</button>
            <button type="button" className="primary" disabled={busy} onClick={() => submit('video')}>この動画だけ</button>
          </> : <button className="primary" disabled={busy}>{busy ? '取り込んでいます…' : '追加'}</button>}
        </div>
      </form>
    </Modal>
  );
}
