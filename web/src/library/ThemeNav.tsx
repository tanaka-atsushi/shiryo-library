import { useDroppable } from '@dnd-kit/core';
import type { ReactNode } from 'react';
import type { Theme } from '../../../shared/types.ts';

export type View = 'all' | 'none' | number;
type ItemProps = { name: string; count: number; current: boolean; child?: boolean; onClick: () => void };

function NavItem({ dropId, ...p }: ItemProps & { dropId?: number }) {
  const { setNodeRef, isOver } = useDroppable({ id: `theme-${dropId ?? p.name}`, data: { themeId: dropId }, disabled: dropId === undefined });
  return (
    <li ref={setNodeRef} className={p.child ? 'child' : ''}>
      <button className={isOver ? 'over' : ''} aria-current={p.current} onClick={p.onClick}>
        <span>{p.name}</span><span className="n">{p.count}</span>
      </button>
    </li>
  );
}

/** 親の直後に子を並べる */
export const inTree = (themes: Theme[]) =>
  themes.filter(t => t.parentId === null).flatMap(t => [t, ...themes.filter(c => c.parentId === t.id)]);

export function ThemeNav(p: {
  themes: Theme[]; view: View; allCount: number; noneCount: number;
  onView: (v: View) => void; onAddUrl: () => void; onAddTheme: () => void; onSettings?: () => void; footer?: ReactNode;
}) {
  return (
    <nav className="nav" aria-label="テーマ">
      <h1>資料ライブラリ</h1>
      <button className="primary" onClick={p.onAddUrl}>URLを追加</button>
      <ul>
        <NavItem name="すべての動画" count={p.allCount} current={p.view === 'all'} onClick={() => p.onView('all')} />
        <NavItem name="未整理" count={p.noneCount} current={p.view === 'none'} onClick={() => p.onView('none')} />
      </ul>
      <ul className="gap">
        {inTree(p.themes).map(t => (
          <NavItem key={t.id} dropId={t.id} name={t.name} count={t.videoCount} child={t.parentId !== null}
            current={p.view === t.id} onClick={() => p.onView(t.id)} />
        ))}
      </ul>
      <button className="quiet add" onClick={p.onAddTheme}>テーマを追加</button>
      {p.onSettings && <button className="quiet add settings" onClick={p.onSettings}>設定</button>}
      {p.footer}
    </nav>
  );
}
