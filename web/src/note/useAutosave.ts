import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../api.ts';

export type SaveState = 'saved' | 'saving' | 'failed' | 'conflict';

/**
 * 書き終えてしばらくすると保存する。valueは、変えるたびに別の値を渡す。
 * 1件ずつ順番に送り、送っている間に変わっていれば、続けて最後の内容を送る。
 * savedは、最初から保存してある内容。省くと、最初のvalueを保存済みとみなす
 */
export function useAutosave<T>({ value, saved = value, save, delayMs = 800 }: {
  value: T; saved?: T; save: (value: T) => Promise<void>; delayMs?: number;
}) {
  const [state, setState] = useState<SaveState>('saved');
  const s = useRef({
    value, save, saved, sent: saved, conflict: false,
    timer: undefined as ReturnType<typeof setTimeout> | undefined, running: null as Promise<void> | null,
  }).current;
  s.value = value;
  s.save = save;

  const dirty = () => s.value !== s.saved;
  const send = (v: T) => { s.sent = v; return s.save(v); };
  async function saveAll() {
    while (dirty() && !s.conflict) {
      const v = s.value;
      setState('saving');
      try {
        await send(v);
        s.saved = v;
      } catch (e) {
        s.conflict = e instanceof ApiError && e.code === 'conflict';
        setState(s.conflict ? 'conflict' : 'failed');
        return;
      }
    }
    if (!s.conflict) setState('saved');
  }
  const run = () => {
    clearTimeout(s.timer);
    return s.running ??= saveAll().finally(() => { s.running = null; });
  };

  useEffect(() => {
    if (!dirty() || s.conflict) return;
    setState('saving');
    clearTimeout(s.timer);
    s.timer = setTimeout(run, delayMs);
  }, [value]);
  useEffect(() => {
    const warn = (e: Event) => { if (dirty()) { e.preventDefault(); run(); } };
    // もう待てないので、送っている途中でも続きを送る
    const leave = () => { if (dirty() && s.sent !== s.value && !s.conflict) send(s.value).catch(() => {}); };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', leave);
    return () => {
      if (dirty() && !s.conflict) run(); else clearTimeout(s.timer); // 部品が消えても、書いた内容は保存する
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('pagehide', leave);
    };
  }, []);

  /** 待たずに保存する。すべて保存できたらtrue */
  const flush = async () => { await run(); return !dirty(); };
  return { state, flush };
}
