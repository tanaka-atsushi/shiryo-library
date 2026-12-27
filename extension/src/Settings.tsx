import { useEffect, useState, type ReactNode } from 'react';
import { Modal } from '../../web/src/library/dialogs.tsx';
import { hasKey, removeKey, saveKey } from '../../web/src/youtube/key.ts';

export function Settings({ onClose, onKey, children }: { onClose: () => void; onKey: () => void; children?: ReactNode }) {
  return (
    <Modal title="設定" onClose={onClose}>
      <ApiKey onKey={onKey} />
      {children}
      <div className="row end"><button type="button" className="second" onClick={onClose}>閉じる</button></div>
    </Modal>
  );
}

/** 保存したキーは画面へ戻さず、設定済みかどうかだけを出す */
function ApiKey({ onKey }: { onKey: () => void }) {
  const [ready, setReady] = useState<boolean>();
  const [key, setKey] = useState('');
  const [problem, setProblem] = useState('');
  const run = async (work: () => Promise<unknown>) => {
    setProblem('');
    try { await work(); setKey(''); setReady(await hasKey()); } catch (e) { setProblem((e as Error).message); }
  };
  useEffect(() => { run(async () => {}); }, []);
  return (
    <form onSubmit={e => { e.preventDefault(); run(async () => { await saveKey(key); onKey(); }); }}>
      <p>動画の題名などを読み取るために、無料のAPIキーを使います。今の状態: <strong>{ready === undefined ? '' : ready ? '設定済み' : '未設定'}</strong></p>
      <label>APIキー{ready && '（入れ替えるとき）'}
        <input type="password" autoComplete="off" spellCheck={false} required value={key} onChange={e => setKey(e.target.value)} />
      </label>
      {problem && <p role="alert" className="problem">{problem}</p>}
      <details>
        <summary>キーの作り方</summary>
        <ol>
          <li><a href="https://console.cloud.google.com/" target="_blank" rel="noopener">Google Cloud</a>で、新しいプロジェクトを作る</li>
          <li>「APIとサービス」の「ライブラリ」で「YouTube Data API v3」を有効にする</li>
          <li>「認証情報」の「認証情報を作成」から「APIキー」を選ぶ</li>
          <li>キーの設定で「APIの制限」を「YouTube Data API v3」だけにする</li>
        </ol>
        <p>前にアプリ用のキーを作っていれば、同じキーを使えます。</p>
      </details>
      <p className="hint">キーはこのChromeの中だけに保存し、YouTubeへの問い合わせだけに使います。</p>
      <div className="row end">
        {ready && <button type="button" className="second" onClick={() => run(removeKey)}>キーを消す</button>}
        <button className="primary">保存</button>
      </div>
    </form>
  );
}
