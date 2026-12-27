/** 「3:12」「1:02:03」や秒数を秒に直す。空や読めないものはnull */
export function parseTime(text: string): number | null {
  const m = /^(?:(?:(\d{1,3}):)?(\d{1,3}):)?(\d{1,5})$/.exec(text.normalize('NFKC').trim());
  if (!m) return null;
  const [h, min, sec] = [m[1], m[2], m[3]].map(x => Number(x ?? 0));
  if ((m[2] !== undefined && (sec > 59 || m[3].length !== 2)) || (m[1] !== undefined && min > 59)) return null;
  return h * 3600 + min * 60 + sec;
}
