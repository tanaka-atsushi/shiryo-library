import 'fake-indexeddb/auto';
import { NOW, fakeDownloads, freshDb, vid } from '../testing.ts';
import type { LibraryDb } from '../store/db.ts';
import { insertVideo } from '../store/videos.ts';
import { keepBackedUp } from './keep.ts';

let db: LibraryDb, down: ReturnType<typeof fakeDownloads>, stop = () => {};
beforeEach(async () => {
  db = await freshDb(); down = fakeDownloads(); vi.stubGlobal('chrome', { downloads: down.downloads });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], shouldAdvanceTime: true });
});
afterEach(() => { stop(); vi.useRealTimers(); db.close(); vi.unstubAllGlobals(); });
const add = (n: number) => insertVideo(db, { youtubeId: vid(n), sourceUrl: '' }, NOW);

test('控えていない変更が残っていれば、開いたときに取る', async () => {
  await add(1);
  stop = keepBackedUp(db, () => NOW);
  await vi.waitFor(() => expect(down.files).toHaveLength(1));
});
test('この画面での変更の1分後に取る', async () => {
  stop = keepBackedUp(db, () => NOW);
  await vi.waitFor(() => expect(down.ui).toEqual([{ enabled: true }])); // 前に途中で閉じていても、表示の設定を戻す
  await add(1);
  await vi.advanceTimersByTimeAsync(50_000);
  expect(down.files).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(11_000);
  await vi.waitFor(() => expect(down.files).toHaveLength(1));
});
