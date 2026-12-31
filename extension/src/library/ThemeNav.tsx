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

const EDGE = .3; // 親の行の、上下のこの割合までを「間」とみなす
/**
 * テーマを運ぶ間の行き先を、マウスの高さで選ぶ。もとの場所や、一覧の外では何も選ばない。
 * 親の行の上下の端なら親どうしの間に入り、真ん中ならその親の子になる。子の行の上下なら、その並びに入る。
 * 子のいる親は、3階層になるので子にはならず、子ごとほかの親との間だけを動く
 */
export const themeGap: CollisionDetection = ({ active, pointerCoordinates: at, droppableContainers, droppableRects }) => {
  const moving = themeOf(active);
  if (!moving || !at) return [];
  const rows = droppableContainers.flatMap(c => {
    const rect = droppableRects.get(c.id), theme = themeOf(c);
    return rect && theme ? [{ id: c.id, rect, theme }] : [];
  }).sort((a, b) => a.rect.top - b.rect.top);
  if (!rows.length || at.x < rows[0]!.rect.left || at.x > rows[0]!.rect.right) return [];
  const inside = (parentId: number | null) => rows.filter(r => r.theme.parentId === parentId);
  const put = (row: typeof rows[number], line: Gap['line'], parentId: number | null) => {
    const now = inside(parentId), next = now.filter(r => r.theme.id !== moving.id);
    next.splice(line === 'into' ? 0 : next.indexOf(row) + (line === 'after' ? 1 : 0), 0, rows.find(r => r.theme.id === moving.id)!);
    const same = row.theme.id === moving.id || now.length === next.length && now.every((r, i) => r === next[i]);
    return same ? [] : [{ id: row.id, data: { line, parentId } satisfies Gap }];
  };
  const canNest = !inside(moving.id).length, parents = inside(null), last = parents.at(-1)!;
  if (at.y >= last.rect.bottom) return put(last, 'after', null);
  const row = (canNest ? rows : parents).findLast(r => at.y >= r.rect.top) ?? rows[0]!;
  const children = inside(row.theme.id);
  // 親の枠は子の行も囲むので、親だけの高さを使う。子のいる親を運ぶときは、囲みごと1つとみなす
  const height = (canNest && children.length ? children[0]!.rect.top : row.rect.bottom) - row.rect.top;
  const part = (at.y - row.rect.top) / height;
  if (row.theme.parentId !== null || !canNest) return put(row, part < .5 ? 'before' : 'after', row.theme.parentId);
  if (part < EDGE) return put(row, 'before', null);
  if (children.length) return put(children[0]!, 'before', row.theme.id);
  return part > 1 - EDGE ? put(row, 'after', null) : put(row, 'into', row.theme.id);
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
