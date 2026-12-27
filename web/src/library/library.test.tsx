// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { displayName, formatTime } from '../format.ts';
import { sampleVideo as v } from '../sample.ts';
import { TimeRail } from './TimeRail.tsx';

test('表示名は、自分用の名前、題名、URLの順に選ぶ', () => {
  expect(displayName({ ...v, customName: '自分用' })).toBe('自分用');
  expect(displayName(v)).toBe(v.meta!.title);
  expect(displayName({ ...v, meta: null })).toBe(v.sourceUrl);
});
test.each([[0, '00:00'], [192, '03:12'], [192.9, '03:12'], [3723, '1:02:03']])('時刻 %d', (a, b) => expect(formatTime(a)).toBe(b));
test('帯に視聴位置とメモの印を置く', () => {
  render(<TimeRail durationSec={200} positionSec={50} marks={[20, 100]} />);
  expect(screen.getByTestId('progress')).toHaveStyle({ width: '25%' });
  expect(screen.getAllByTestId('mark').map(m => m.style.left)).toEqual(['10%', '50%']);
});
test('長さ不明なら帯に印を置かない', () => {
  render(<TimeRail durationSec={null} positionSec={10} marks={[5]} />);
  expect(screen.queryAllByTestId('mark')).toHaveLength(0);
  expect(screen.getByTestId('progress')).toHaveStyle({ width: '0%' });
});
