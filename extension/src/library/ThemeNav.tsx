import { useDndContext, useDraggable, useDroppable, type Collision, type CollisionDetection, type Modifier } from '@dnd-kit/core';
import type { PointerEventHandler, ReactNode } from 'react';
import type { Theme } from '../shared/types.ts';

export type View = 'all' | 'none' | number;
type ItemProps = { name: string; count: number; current: boolean; onClick: () => void };

const NavButton = ({ name, count, current, ...p }: ItemProps & { className?: string; onPointerDown?: PointerEventHandler }) => (
  <button aria-current={current} {...p}><span>{name}</span><span className="n">{count}</span></button>
);

/** 運んでいるもの、置ける所が、どのテーマか。動画ならundefined */
export const themeOf = (at: { data: { current?: unknown } } | null | undefined) => (at?.data.current as { theme?: Theme } | undefined)?.theme;

/** 離すと入る所。lineは、overのどこにラインを出すか。intoは、まだ子のいない親の下 */
type Gap = { line: 'before' | 'after' | 'into'; parentId: number | null };
export const gapOf = (collisions: Collision[] | null) => collisions?.[0]?.data as Gap | undefined;

/**
 * テーマを運ぶ間の行き先を、マウスの高さで選ぶ。動かない所や、一覧の外では何も選ばない。
 * 親は、子ごとほかの親との間へ動く。子は、どの親の下へも動き、親に重ねるとその先頭に入る
 */
export const themeGap: CollisionDetection = ({ active, pointerCoordinates: at, droppableContainers, droppableRects }) => {
  const moving = themeOf(active);
  if (!moving || !at) return [];
  const isChild = moving.parentId !== null;
  const rows = droppableContainers.flatMap(c => {
    const rect = droppableRects.get(c.id), theme = themeOf(c);
    return rect && theme && (isChild || theme.parentId === null) ? [{ id: c.id, rect, theme }] : [];
  }).sort((a, b) => a.rect.top - b.rect.top);
  if (!rows.length || at.x < rows[0]!.rect.left || at.x > rows[0]!.rect.right) return [];
  const passed = rows.filter(({ rect, theme }) => at.y > (isChild && theme.parentId === null ? rect.top : rect.top + rect.height / 2)).length;
  const gap = isChild ? Math.max(1, passed) : passed; // 子は、最初の親より上へは行けない
  const from = rows.findIndex(r => r.id === active.id);
  if (gap === from || gap === from + 1) return [];
  const prev = rows[gap - 1], next = rows[gap];
  const put = (row: typeof prev, line: Gap['line'], parentId: number | null) => [{ id: row!.id, data: { line, parentId } satisfies Gap }];
  if (!isChild) return next ? put(next, 'before', null) : put(prev, 'after', null);
  if (prev!.theme.parentId !== null) return put(prev, 'after', prev!.theme.parentId);
  return next && next.theme.parentId !== null ? put(next, 'before', prev!.theme.id) : put(prev, 'into', prev!.theme.id);
};

/** 運んでいるテーマの名札を、マウスの右下に置く。挿入位置のラインを隠さない */
export const besidePointer: Modifier = ({ active, activatorEvent, activeNodeRect, transform }) => {
  if (!themeOf(active) || !activeNodeRect) return transform;
  const { clientX, clientY } = activatorEvent as PointerEvent;
  return { ...transform, x: transform.x + clientX - activeNodeRect.left + 14, y: transform.y + clientY - activeNodeRect.top + 14 };
};

function ThemeItem({ theme, children, ...p }: Omit<ItemProps, 'name' | 'count'> & { theme: Theme; children?: ReactNode }) {
  const at = { id: `theme-${theme.id}`, data: { theme } };
  const drag = useDraggable(at), drop = useDroppable(at);
  const { active, collisions } = useDndContext();
  const line = drop.isOver && themeOf(active) && gapOf(collisions)?.line || '';
  return (
    <li ref={node => { drag.setNodeRef(node); drop.setNodeRef(node); }} className={`${line}${drag.isDragging ? ' dragging' : ''}`}>
      <NavButton {...p} name={theme.name} count={theme.videoCount} className={drop.isOver && !line ? 'over' : ''}
        onPointerDown={drag.listeners?.onPointerDown as PointerEventHandler | undefined} />
      {children}
    </li>
  );
}

/** 親の直後に子を並べる */
export const inTree = (themes: Theme[]) =>
  themes.filter(t => t.parentId === null).flatMap(t => [t, ...themes.filter(c => c.parentId === t.id)]);

export function ThemeNav(p: {
  themes: Theme[]; view: View; allCount: number; noneCount: number;
  onView: (v: View) => void; onAddUrl: () => void; onPlaylists: () => void; onAddTheme: () => void; onSettings: () => void; footer?: ReactNode;
}) {
  const items = (parentId: number | null): ReactNode => p.themes.filter(t => t.parentId === parentId).map(t => (
    <ThemeItem key={t.id} theme={t} current={p.view === t.id} onClick={() => p.onView(t.id)}>
      {p.themes.some(c => c.parentId === t.id) && <ul>{items(t.id)}</ul>}
    </ThemeItem>
  ));
  return (
    <nav className="nav" aria-label="テーマ">
      <h1>資料ライブラリ</h1>
      <button className="primary" onClick={p.onAddUrl}>URLを追加</button>
      <button className="second" onClick={p.onPlaylists}>自分のプレイリスト</button>
      <ul>
        <li><NavButton name="すべての動画" count={p.allCount} current={p.view === 'all'} onClick={() => p.onView('all')} /></li>
        <li><NavButton name="未整理" count={p.noneCount} current={p.view === 'none'} onClick={() => p.onView('none')} /></li>
      </ul>
      <ul className="gap">{items(null)}</ul>
      <button className="quiet add" onClick={p.onAddTheme}>テーマを追加</button>
      <button className="quiet add settings" onClick={p.onSettings}>設定</button>
      {p.footer}
    </nav>
  );
}
