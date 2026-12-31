import type { Theme } from '../shared/types.ts';
import { gapOf, themeGap } from './ThemeNav.tsx';

// 1行を40の高さで上から並べる。親の枠は、子の行も囲む
//   1 数学 0〜40 ／ 2 代数 40〜80 ／ 3 幾何 80〜120 ／ 4 音楽 120〜160 ／ 5 趣味 160〜200
const themes = [[1, null], [2, 1], [3, 1], [4, null], [5, null]].map(([id, parentId], position) => ({ id, parentId, position, name: `${id}`, videoCount: 0 }) as Theme);
/** idを高さyまで運ぶと、どの行の、どこに入るか */
function at(id: number, y: number, x = 50) {
  const data = (theme: Theme) => ({ current: { theme } });
  const droppableContainers = themes.map(t => ({ id: `theme-${t.id}`, data: data(t) }));
  const droppableRects = new Map(themes.map((t, i) => {
    const height = t.id === 1 ? 120 : 40;
    return [`theme-${t.id}`, { top: i * 40, left: 0, right: 200, bottom: i * 40 + height, width: 200, height }];
  }));
  const hits = themeGap({ active: { id: `theme-${id}`, data: data(themes[id - 1]!) }, pointerCoordinates: { x, y }, droppableContainers, droppableRects } as never);
  const gap = gapOf(hits);
  return gap ? [Number(String(hits[0]!.id).slice(6)), gap.line, gap.parentId] : null;
}

test('子のない親は、ほかの親の真ん中に重ねると子になり、上下の端では親のまま間に入る', () => {
  expect([at(5, 125), at(5, 140), at(5, 155)]).toEqual([[4, 'before', null], [4, 'into', 4], null]); // 4の下は、もとの場所
  expect([at(4, 5), at(4, 20), at(4, 35)]).toEqual([[1, 'before', null], [2, 'before', 1], [2, 'before', 1]]); // 子のいる親では、その先頭
  expect([at(4, 85), at(4, 115), at(4, 195)]).toEqual([[3, 'before', 1], [3, 'after', 1], [5, 'after', null]]);
});
test('子は、親の端か、一覧の一番下へ運ぶと親になる。ほかの親の子にもなれる', () => {
  expect([at(2, 5), at(2, 125), at(2, 195), at(2, 260)]).toEqual([[1, 'before', null], [4, 'before', null], [5, 'after', null], [5, 'after', null]]);
  expect([at(2, 140), at(2, 115)]).toEqual([[4, 'into', 4], [3, 'after', 1]]);
});
test('子のいる親は、子にはならず、ほかの親との間だけを動く', () => {
  expect([at(1, 125), at(1, 145), at(1, 175), at(1, 185)]).toEqual([null, [4, 'after', null], [5, 'before', null], [5, 'after', null]]);
});
test('自分の上、もとの場所、一覧の外では何も選ばない', () => {
  expect([at(2, 60), at(2, 30), at(3, 75), at(4, 140), at(1, 60), at(4, 20, 300)]).toEqual([null, null, null, null, null, null]);
});
