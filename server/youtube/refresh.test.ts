import type { DatabaseSync } from 'node:sqlite';
import type { StopReason } from '../../shared/types.ts';
import { createApp } from '../app.ts';
import { openDb } from '../db.ts';
import { getVideo, insertVideo, markUnavailable, putMeta } from '../repo/videos.ts';
import { NOW, daysAgo, fakeClient, metaAt, vid } from '../testing.ts';
import { everyDay, purgeExpired, refreshDue } from './refresh.ts';

let db: DatabaseSync;
beforeEach(() => { db = openDb(':memory:'); });
afterEach(() => db.close());
/** 日数だけ前に取得した動画を作る。nullは情報なし */
const seed = (...ages: (number | null)[]) => ages.map((age, i) => {
  const { id } = insertVideo(db, { youtubeId: vid(i + 1), sourceUrl: 'u' }, NOW);
  if (age !== null) putMeta(db, id, metaAt(daysAgo(age)));
  return id;
});
const run = (yt = fakeClient()) => refreshDue({ db, yt, now: () => NOW });
const rows = () => (db.prepare('SELECT count(*) n FROM video_meta').get() as { n: number }).n;

test('25日を過ぎたものだけ更新する', async () => {
  const [, b] = seed(24, 26);
  const yt = fakeClient();
  expect(await run(yt)).toEqual({ updated: 1, unavailable: 0, stopped: null });
  expect(yt.asked).toEqual([vid(2)]);
  expect(getVideo(db, b, NOW)!.meta!.fetchedAt).toBe(NOW.toISOString());
});
test('応答にない動画は利用不可にし、メモは残す', async () => {
  const [a] = seed(26);
  db.prepare("INSERT INTO memos (video_id, time_sec, body, created_at, updated_at) VALUES (?, 5, 'メモ', '', '')").run(a);
  expect(await run(fakeClient({ missing: [vid(1)] }))).toMatchObject({ unavailable: 1 });
  expect(getVideo(db, a, NOW)).toMatchObject({ unavailable: true, meta: null, memoCount: 1, memoTimes: [5] });
});
test.each<StopReason>(['network', 'quota', 'temporary', 'key'])('%s では利用不可にしない', async reason => {
  const [a] = seed(26);
  expect(await run(fakeClient({ failVideos: reason }))).toMatchObject({ stopped: reason });
  expect(getVideo(db, a, NOW)).toMatchObject({ unavailable: false, meta: { title: '題名' } });
});
test('30日を過ぎたら更新に失敗しても消し、次の成功時に取り直す', async () => {
  const [a] = seed(31);
  await run(fakeClient({ failVideos: 'network' }));
  expect(rows()).toBe(0);
  await run();
  expect(getVideo(db, a, NOW)!.meta).not.toBeNull();
});
test('期限切れだけを消す', () => {
  seed(29, 31);
  expect(purgeExpired(db, NOW)).toBe(1);
  expect(rows()).toBe(1);
});
test('利用不可の動画は自動では調べず、再確認で戻せる', async () => {
  const [a] = seed(null);
  markUnavailable(db, a);
  const yt = fakeClient();
  await run(yt);
  expect(yt.asked).toEqual([]);
  const res = await createApp({ db, yt, now: () => NOW }).request(`http://localhost:4317/api/videos/${a}/refresh`, {
    method: 'POST', headers: { host: 'localhost:4317' } });
  expect(await res.json()).toMatchObject({ unavailable: false, meta: { title: `題名 ${vid(1)}` } });
});
test('再確認に失敗したら理由を伝え、状態を変えない', async () => {
  const [a] = seed(1);
  const res = await createApp({ db, yt: fakeClient({ failVideos: 'network' }), now: () => NOW }).request(
    `http://localhost:4317/api/videos/${a}/refresh`, { method: 'POST', headers: { host: 'localhost:4317' } });
  expect(res.status).toBe(502);
  expect((await res.json() as any).error.message).toBe('YouTubeに接続できませんでした。ネット接続を確かめてください');
  expect(getVideo(db, a, NOW)!.meta).not.toBeNull();
});
test('スリープから戻ったら、前回から24時間を過ぎた時点で実行する', async () => {
  vi.useFakeTimers({ now: NOW });
  const task = vi.fn(async () => {});
  const stop = everyDay(task);
  await vi.advanceTimersByTimeAsync(0);
  expect(task).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(23 * 3_600_000);
  expect(task).toHaveBeenCalledTimes(1);
  vi.setSystemTime(new Date(NOW.getTime() + 40 * 3_600_000));
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(task).toHaveBeenCalledTimes(2);
  stop();
  vi.useRealTimers();
});
