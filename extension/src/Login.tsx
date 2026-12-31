import { useState } from 'react';
import { login } from './youtube/account.ts';

/** Googleのログインの窓を出すボタン。ログインし終えたらonDoneを呼ぶ。できなければ、理由を横に出す */
export function LoginButton({ onDone, className = 'second' }: { onDone: () => void; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function press() {
    setBusy(true); setProblem('');
    try { await login(); onDone(); } catch (e) { setProblem((e as Error).message); } finally { setBusy(false); }
  }
  return <>
    <button type="button" className={className} disabled={busy} onClick={press}>{busy ? 'ログインしています…' : 'Googleでログイン'}</button>
    {problem && <span role="alert" className="problem"> {problem}</span>}
  </>;
}
