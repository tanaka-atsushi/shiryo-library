import 'fake-indexeddb/auto';
import type { StopReason } from '../../../shared/types.ts';
import type { LibraryDb } from '../store/db.ts';
import { createMemo } from '../store/memos.ts';
import { getVideo, insertVideo, markUnavailable, putMeta } from '../store/videos.ts';
import { NOW, freshDb, daysAgo, fakeClient, metaAt, vid } from '../testing.ts';
import { purgeExpired, refreshDue } from './refresh.ts';

let db: LibraryDb;
beforeEach(async () => { db = await freshDb(); });
afterEach(() => db.close());
/** 日数だけ前に取得した動画を作る。nullは情報なし */
const seed = async (...ages: (number | null)[]) => {
  const ids: number[] = [];
  for (const [i, age] of ages.entries()) {
    const { id } = await insertVideo(db, { youtubeId: vid(i + 1), sourceUrl: 'u' }, NOW);
    if (age !== null) await putMeta(db, id, metaAt(daysAgo(age)));
    ids.push(id);
  }
  return ids;
};
const run = (yt = fakeClient()) => refreshDue({ db, yt, now: () => NOW });
const rows = () => db.count('meta');

test('25日を過ぎたものだけ更新する', async () => {
  const [, b] = await seed(24, 26);
  const yt = fakeClient();
  expect(await run(yt)).toEqual({ updated: 1, unavailable: 0, stopped: null });
  expect(yt.asked).toEqual([vid(2)]);
  expect((await getVideo(db, b, NOW))!.meta!.fetchedAt).toBe(NOW.toISOString());
});
test('応答にない動画は利用不可にし、メモは残す', async () => {
  const [a] = await seed(26);
  await createMemo(db, a, { timeSec: 5, body: 'メモ' }, NOW);
  expect(await run(fakeClient({ missing: [vid(1)] }))).toMatchObject({ unavailable: 1 });
  expect(await getVideo(db, a, NOW)).toMatchObject({ unavailable: true, meta: null, memoCount: 1, memoTimes: [5] });
});
test.each<StopReason>(['network', 'quota', 'temporary', 'key'])('%s では利用不可にしない', async reason => {
  const [a] = await seed(26);
  expect(await run(fakeClient({ failVideos: reason }))).toMatchObject({ stopped: reason });
  expect(await getVideo(db, a, NOW)).toMatchObject({ unavailable: false, meta: { title: '題名' } });
});
test('30日を過ぎたら更新に失敗しても消し、次の成功時に取り直す', async () => {
  const [a] = await seed(31);
  await run(fakeClient({ failVideos: 'network' }));
  expect(await rows()).toBe(0);
  await run();
  expect((await getVideo(db, a, NOW))!.meta).not.toBeNull();
});
test('期限切れだけを消す', async () => {
  await seed(29, 31);
  expect(await purgeExpired(db, NOW)).toBe(1);
  expect(await rows()).toBe(1);
});
test('利用不可の動画は、自動では調べない', async () => {
  const [a] = await seed(null);
  await markUnavailable(db, a);
  const yt = fakeClient();
  await run(yt);
  expect(yt.asked).toEqual([]);
});
test('更新が重なっても、1回だけ通信する', async () => {
  await seed(26, 26);
  const yt = fakeClient();
  await Promise.all([run(yt), run(yt)]);
  expect(yt.asked).toEqual([vid(1), vid(2)]);
});
