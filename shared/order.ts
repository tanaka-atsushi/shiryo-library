/** idsに含まれるものだけを、その並びに入れ替える。ほかのものの位置は変えない */
export function reorderWithin(current: number[], ids: number[]): number[] {
  const has = new Set(current);
  const moving = [...new Set(ids)].filter(id => has.has(id));
  const set = new Set(moving);
  let i = 0;
  return current.map(id => set.has(id) ? moving[i++] : id);
}
