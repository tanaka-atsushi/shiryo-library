import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Theme } from '../shared/types.ts';
import { NameDialog } from './dialogs.tsx';
import { inTree } from './ThemeNav.tsx';

const NEW = 'new';

/** 動画をテーマに入れるメニュー。一番下から、新しいテーマを作って入れることもできる */
export function JoinTheme({ label, themes, joined = [], onJoin, onNew }: {
  label: string; themes: Theme[];
  /** すでに入っているテーマ。候補に出さない */
  joined?: number[];
  onJoin: (id: number) => void; onNew: (name: string) => void;
}) {
  const others = inTree(themes).filter(t => !joined.includes(t.id));
  const [naming, setNaming] = useState(false);
  return (
    <>
      <select aria-label={label} value="" onChange={e => e.target.value === NEW ? setNaming(true) : onJoin(Number(e.target.value))}>
        <option value="" disabled>テーマに入れる</option>
        {others.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        {others.length > 0 && <hr />}
        <option value={NEW}>テーマを追加</option>
      </select>
      {/* 置いた場所の欄の見た目が混ざらないよう、外に出す */}
      {naming && createPortal(<NameDialog title="テーマを追加" onClose={() => setNaming(false)} onOk={onNew} />, document.body)}
    </>
  );
}
