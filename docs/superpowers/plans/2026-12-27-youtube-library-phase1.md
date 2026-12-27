# YouTube資料ライブラリ 第1段階 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** YouTube動画をURLから集め、テーマで整理し、アプリ内で見ながらメモと画像入りノートを残し、後から探せるPC用アプリを作る。

**Architecture:** PC内のHonoサーバーがYouTube APIとSQLiteを扱い、Reactの画面を `http://127.0.0.1:4317` から配信する。自分のデータとYouTubeのデータは別の表に置く。再生は画面側でYouTube公式の埋め込みプレイヤーを使う。

**Tech Stack:** Node.js 24 / TypeScript 7 / Hono 5 + @hono/node-server 2 / `node:sqlite` / React 19 / Vite 8 / @dnd-kit / fflate / Vitest 5 / Playwright

**Spec:** [設計書](../specs/2026-12-27-youtube-library-design.md)
> 2026-12-28、アドオン版に切り替えたため、この計画で作ったアプリのコードと画面見本は外した。Gitの履歴に残る。

**見た目の基準:** 画面見本（`mockups/library.html`）。配色、配置、文言、書き込み画面はこれに合わせる。

## 進み方の全体像

| 節目 | タスク | 終わると試せること | 利用者に確認してもらうこと |
|---|---|---|---|
| A 集めて整理 | 1〜6 | URLを貼って登録し、テーマとタグで整理 | 手持ちのプレイリストを1つ取り込み、分類する |
| B 見てメモ | 7〜8 | アプリ内再生、続きから再生、時刻メモ | 動画を1本見て、メモの時刻から戻る |
| C 学びノート | 9〜10 | 画像の貼り付けと書き込み | 切り取った画像を貼り、ペンとマーカーで書く |
| D 仕上げ | 11〜12 | 検索、書き出し、ダブルクリックで起動 | 設計書8章の10項目を通しで確認する |

各節目で止まり、確認を受けてから次へ進む。実物のYouTubeでの確認には、節目Aまでに利用者自身が作ったAPIキーが要る。それまでの自動テストは模擬の応答で動く。

## Global Constraints

- サーバーは `127.0.0.1` だけで待ち受ける。ポートは4317。想定外のHostやOriginは403で拒む。
- 応答の `Referrer-Policy` は `strict-origin-when-cross-origin`。Honoの `secureHeaders` を使う場合、既定の `no-referrer` のままでは埋め込みがエラー153になるので必ず上書きする。
- APIキーは `.env` の `YOUTUBE_API_KEY` からだけ読む。画面、ログ、エラー文、書き出しに出さない。
- `.env`、`data/`、`node_modules/`、`dist/` はGitに含めない。
- YouTubeのデータは取得から25日で更新対象、30日で表示も保存も不可。自分のデータへ自動でコピーしない。
- プレイヤーの上に部品を重ねない。動画の映像を自動で撮影・保存しない。
- SQLは `server/db.ts` と `server/repo/` だけに書く。
- 画面の文は日本語。見本と同じ動作には見本と同じ言葉を使う。
- TypeScriptはNode.jsが直接実行できる書き方に限る（`enum` とパラメータープロパティは不可、importは `.ts` を付ける）。
- 自動テストは本物のYouTubeへ接続しない。

## Review Focus

設計書が直接触れていないが、使う人が困りやすい点。右端のタスクにテストを置く。

1. 日本語変換の確定でEnterを押す → メモは送信されず、変換だけが確定する（タスク8）
2. 書いた直後にタブを閉じる → 最後の入力まで保存される。できないときは閉じる前に警告する（タスク9）
3. 同じノートを2つのタブで開く → 後から保存した側が黙って上書きせず、知らせる（タスク9）
4. アプリを開いたまま30日を超える → 期限切れのタイトルを表示も検索もしない（タスク2・11）
5. 配信予定など長さが0または不明の動画 → 時間の帯が崩れず、登録とメモができる（タスク3・6）

## ファイル構成

| 場所 | 役割 |
|---|---|
| `shared/types.ts` | サーバーと画面で共有する型 |
| `server/index.ts` / `app.ts` | 起動と定期更新 / 経路と安全確認 |
| `server/db.ts` | 接続、表の作成と変更、変更前の控え |
| `server/repo/{videos,themes,memos,notes}.ts` | 種類ごとの読み書き。タグは `videos.ts` |
| `server/youtube/{parseUrl,client,refresh}.ts` | URL判別 / API通信 / 期限管理 |
| `server/{importUrl,images,search,exportZip}.ts` | 取り込み / 画像保存 / 検索 / 書き出し |
| `web/src/api.ts`、`App.tsx`、`styles.css` | 通信、全体の状態、見た目 |
| `web/src/{library,player,memo,note,ink}/` | 一覧と整理 / 再生 / 時刻メモ / ノート / 書き込み |
| `e2e/` | 通しのテストと、YouTubeの模擬 |

単体テストは対象の隣に `名前.test.ts(x)` として置く。

## 共有する型（`shared/types.ts`、タスク1で作成）

```ts
export type VideoStatus = 'unwatched' | 'watching' | 'watched';
export type VideoMeta = { title: string; thumbnailUrl: string; durationSec: number | null;
  publishedAt: string; channelTitle: string; embeddable: boolean; fetchedAt: string };
export type Video = { id: number; youtubeId: string; sourceUrl: string; customName: string | null;
  status: VideoStatus; positionSec: number; unavailable: boolean; createdAt: string;
  meta: VideoMeta | null; themeIds: number[]; tags: string[]; memoTimes: number[]; memoCount: number; hasNote: boolean };
export type Theme = { id: number; name: string; parentId: number | null; position: number; videoCount: number };
export type Memo = { id: number; videoId: number; timeSec: number | null; body: string; createdAt: string; updatedAt: string };
export type Stroke = { tool: 'pen' | 'marker'; color: string; width: number; points: [number, number][] };
export type NoteBlock =
  | { id: string; kind: 'text'; text: string }
  | { id: string; kind: 'image'; file: string; ratio: number; timeSec: number | null; caption: string; ink: Stroke[] };
export type Note = { videoId: number; rev: number; blocks: NoteBlock[]; updatedAt: string };
export type StopReason = 'quota' | 'key' | 'network' | 'temporary' | 'notFound';
export type ImportResult = { added: number; existing: number; unavailable: number; videoIds: number[];
  stopped: null | { reason: StopReason; resetAt?: string } };
export type SearchHit = { video: Video; hit: null | { kind: 'memo' | 'note'; text: string; timeSec: number | null } };
```

日時はUTCのISO 8601文字列。画面の表示名は「自分用の名前 → タイトル → URL」の順で選ぶ。

---

### Task 1: 土台と安全な起動

**Files:** Create `package.json`、`tsconfig.json`、`vite.config.ts`、`vitest.config.ts`、`.gitignore`、`.env.example`、`shared/types.ts`、`server/app.ts`、`server/index.ts`、`web/index.html`、`web/src/main.tsx` / Test `server/app.test.ts`

**Interfaces — Produces:** `createApp(deps: AppDeps): Hono`。`AppDeps = { db: DatabaseSync; yt: YouTubeClient | null; dataDir: string; now: () => Date }`（`db` と `yt` は後のタスクで使うため、ここでは省略可能にする）

- [ ] **Step 1:** `git init` し、上記の技術を導入する。`npm` の命令は `dev`（サーバーとViteを同時起動、Viteから `/api` を4317へ中継）、`build`、`start`、`test`、`typecheck`、`e2e` とする。
- [ ] **Step 2: 失敗するテストを書く**

```ts
const get = (h: Record<string, string>) => createApp({}).request('http://localhost:4317/api/health', { headers: h });
test('localhostは通す', async () => expect((await get({ host: 'localhost:4317' })).status).toBe(200));
test('127.0.0.1は通す', async () => expect((await get({ host: '127.0.0.1:4317' })).status).toBe(200));
test('別のHostは拒む', async () => expect((await get({ host: 'evil.example' })).status).toBe(403));
test('別のOriginは拒む', async () =>
  expect((await get({ host: 'localhost:4317', origin: 'https://evil.example' })).status).toBe(403));
test('Refererを消さない', async () =>
  expect((await get({ host: 'localhost:4317' })).headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin'));
```

- [ ] **Step 3:** `npm test -- server/app.test.ts` を実行し、`createApp` がないため失敗することを確認する。
- [ ] **Step 4:** `createApp` と `server/index.ts` を実装する。開発時だけVite（5173）のHostとOriginも許す。本番は `dist/` を配信する。ポートが使用中なら「アプリはすでに起動しているか、4317番が使われています」と出して終了する。
- [ ] **Step 5:** `npm test` と `npm run typecheck` が成功することを確認し、コミットする。

### Task 2: 保存の仕組み（動画・テーマ・タグ）

**Files:** Create `server/db.ts`、`server/repo/videos.ts`、`server/repo/themes.ts` / Test 各 `.test.ts`

**Interfaces — Produces:**
- `openDb(path: string): DatabaseSync`（外部キーを有効化。`user_version` で版を管理し、既存データの版を上げる前に `VACUUM INTO` で `data/backups/` へ控えを作る）
- `insertVideo(db, { youtubeId, sourceUrl }, now): { id: number; created: boolean }`
- `putMeta(db, id, meta: VideoMeta)`、`markUnavailable(db, id)`（メタ情報を消し、印を付ける）
- `listVideos(db, now, filter?: { themeId?: number | 'none'; status?: VideoStatus; tag?: string }): Video[]`、`getVideo(db, id, now): Video | null`
- `updateVideo(db, id, patch: Partial<Pick<Video, 'customName' | 'status' | 'positionSec'>>)`、`deleteVideo(db, id)`
- `addToTheme(db, themeId, ids)`、`removeFromTheme(db, themeId, ids)`、`reorderTheme(db, themeId, ids)`、`setTags(db, id, tags)`、`addTags(db, ids, tags)`
- `listThemes(db)`、`createTheme(db, name, parentId)`、`updateTheme(db, id, patch)`、`deleteTheme(db, id)`

**決めたこと:** 表は `videos`、`video_meta`、`themes`、`theme_videos(theme_id, video_id, position)`、`tags`、`video_tags`、`memos`、`notes`。最初から8表とも作る。動画に属する行は動画の削除で消える。テーマ内は `theme_videos.position` 順、それ以外は `videos.position` 順で、新しい動画を先頭に置く。親テーマを消すと、子テーマは最上位へ移る。

- [ ] **Step 1: 失敗するテストを書く**（`:memory:` を使用。1〜3は動画、t1とt2はテーマ）

```ts
test('同じ動画は増えない', () => { expect(insertVideo(db, v, now).created).toBe(true); expect(insertVideo(db, v, now).created).toBe(false); });
test('テーマごとに別の順番を持つ', () => {
  addToTheme(db, t1, [1, 2, 3]); addToTheme(db, t2, [1, 2, 3]); reorderTheme(db, t2, [3, 1, 2]);
  expect(ids({ themeId: t1 })).toEqual([1, 2, 3]); expect(ids({ themeId: t2 })).toEqual([3, 1, 2]); });
test('未整理はどのテーマにもない動画', () => { addToTheme(db, t1, [1]); expect(ids({ themeId: 'none' }).sort()).toEqual([2, 3]); });
test('テーマを消しても動画は残る', () => { addToTheme(db, t1, [1]); deleteTheme(db, t1); expect(getVideo(db, 1, now)).not.toBeNull(); });
test('3階層目は作れない', () => expect(() => createTheme(db, '孫', child)).toThrow('テーマは2階層までです'));
test('利用不可でも自分のデータは残る', () => { updateVideo(db, 1, { customName: '自分の名前' }); markUnavailable(db, 1);
  expect(getVideo(db, 1, now)).toMatchObject({ meta: null, unavailable: true, customName: '自分の名前' }); });
test('30日を過ぎた情報は返さない', () => { putMeta(db, 1, metaAt(daysAgo(31))); expect(getVideo(db, 1, now)!.meta).toBeNull(); });
test('版を上げる前に控えを作る', () => { makeOldDb(path); openDb(path); expect(readdirSync(backupDir)).toHaveLength(1); });
```

- [ ] **Step 2:** `npm test -- server` で、関数がないため失敗することを確認する。
- [ ] **Step 3:** 上の関数を実装する。複数行の変更は1つのトランザクションにまとめる。
- [ ] **Step 4:** 同じ命令が成功することを確認し、コミットする。

### Task 3: URLの判別とYouTubeとの通信

**Files:** Create `server/youtube/parseUrl.ts`、`server/youtube/client.ts` / Test 各 `.test.ts`

**Interfaces — Produces:**
- `parseYouTubeUrl(input: string): ParsedUrl`。`ParsedUrl = { kind: 'video'; videoId } | { kind: 'playlist'; playlistId } | { kind: 'both'; videoId; playlistId } | { kind: 'unsupported'; reason: 'channel' | 'private' | 'invalid' }`
- `createYouTubeClient({ apiKey, baseUrl?, fetch? }): YouTubeClient`。`YouTubeClient = { videos(ids: string[]): Promise<Map<string, Omit<VideoMeta, 'fetchedAt'>>>; playlistPage(id: string, pageToken?: string): Promise<{ videoIds: string[]; next?: string }> }`
- `class YouTubeError extends Error { reason: StopReason }`、`parseDuration(iso?: string): number | null`、`nextQuotaReset(now: Date): Date`

- [ ] **Step 1: 失敗するテストを書く**（`V` は11文字のID、`P` は `PL` で始まるID）

```ts
test.each([
  [`https://www.youtube.com/watch?v=${V}`, { kind: 'video', videoId: V }],
  [`https://youtu.be/${V}?t=30`, { kind: 'video', videoId: V }],
  [`https://m.youtube.com/shorts/${V}`, { kind: 'video', videoId: V }],
  [`https://www.youtube.com/live/${V}`, { kind: 'video', videoId: V }],
  [`youtube.com/watch?v=${V}`, { kind: 'video', videoId: V }],
  [`https://www.youtube.com/playlist?list=${P}`, { kind: 'playlist', playlistId: P }],
  [`https://www.youtube.com/watch?v=${V}&list=${P}`, { kind: 'both', videoId: V, playlistId: P }],
  [`https://www.youtube.com/watch?v=${V}&list=RD${V}`, { kind: 'video', videoId: V }],   // 自動ミックス
  ['https://www.youtube.com/playlist?list=WL', { kind: 'unsupported', reason: 'private' }], // 後で見る
  ['https://www.youtube.com/@example', { kind: 'unsupported', reason: 'channel' }],
  [`https://youtube.com.evil.example/watch?v=${V}`, { kind: 'unsupported', reason: 'invalid' }],
])('%s', (url, want) => expect(parseYouTubeUrl(url)).toEqual(want));
test.each([['PT1H2M3S', 3723], ['PT15S', 15], ['P1DT1S', 86401], ['P0D', null], [undefined, null]])('長さ %s', (a, b) => expect(parseDuration(a)).toBe(b));
test('枠が戻るのは太平洋時間の0時', () => {
  expect(nextQuotaReset(new Date('2026-12-27T10:00:00Z')).toISOString()).toBe('2026-12-28T08:00:00.000Z');
  expect(nextQuotaReset(new Date('2026-07-01T10:00:00Z')).toISOString()).toBe('2026-07-02T07:00:00.000Z'); });
test.each([[403, 'quotaExceeded', 'quota'], [403, 'accessNotConfigured', 'key'], [400, 'keyInvalid', 'key'],
  [403, 'rateLimitExceeded', 'temporary'], [500, 'backendError', 'temporary'], [404, 'playlistNotFound', 'notFound']])(
  '%i %s は %s', async (status, reason, want) => await expect(clientReturning(status, reason).videos([V])).rejects.toMatchObject({ reason: want }));
test('エラー文にキーを含めない', async () => expect(String(await failingFetch('SECRET'))).not.toContain('SECRET'));
```

- [ ] **Step 2:** `npm test -- server/youtube` が失敗することを確認する。
- [ ] **Step 3:** 実装する。`videos` は `part=snippet,contentDetails,status` で50件ずつ、`playlistPage` は `part=contentDetails&maxResults=50` で取得する。無効なキーは `reason` 名が異なる場合があるため、400で文面に `API key` を含むものも `key` とする。通信できないとき、または15秒で応答がないときは `network`。
- [ ] **Step 4:** 同じ命令が成功することを確認し、コミットする。

### Task 4: 取り込みとAPIの経路

**Files:** Create `server/importUrl.ts` / Modify `server/app.ts` / Test `server/importUrl.test.ts`、`server/app.test.ts`

**Interfaces**
- Consumes: タスク2の保存関数、タスク3の `parseYouTubeUrl`、`YouTubeClient`、`YouTubeError`、`nextQuotaReset`
- Produces: `importUrl(deps, { url, themeId: number | null, choose?: 'video' | 'playlist' }): Promise<ImportResult | { needsChoice: true }>`

| 経路 | 内容 |
|---|---|
| `GET /api/status` | `{ hasKey: boolean }` |
| `POST /api/import` | 上記。選択が必要なら409で `{ needsChoice: true }` |
| `GET /api/videos`、`PATCH/DELETE /api/videos/:id` | 一覧（絞り込みは `theme`、`status`、`tag`）、変更、削除 |
| `POST /api/videos/bulk` | `{ ids, addThemeId?, removeThemeId?, addTags? }` |
| `PUT /api/videos/:id/tags` | `{ tags }` |
| `GET/POST /api/themes`、`PATCH/DELETE /api/themes/:id` | テーマの操作 |
| `PUT /api/themes/:id/order` | `{ ids }` |

失敗時は `{ error: { code, message } }` を返す。`message` はそのまま画面に出せる日本語にする。

- [ ] **Step 1: 失敗するテストを書く**（模擬の `YouTubeClient` を使用）

```ts
test('120本を全件取り込み、再実行で増えない', async () => {
  expect(await run(P120)).toMatchObject({ added: 120, existing: 0, stopped: null });
  expect(await run(P120)).toMatchObject({ added: 0, existing: 120 }); });
test('同じ動画が2回入ったプレイリストは1本にする', async () => expect((await run(PDup)).added).toBe(1));
test('非公開の動画は取得不可として数え、登録しない', async () => expect(await run(PPrivate)).toMatchObject({ added: 2, unavailable: 1 }));
test('登録済みならテーマへの所属だけを足す', async () => { await run(url, t1); await run(url, t2);
  expect(listVideos(db, now)).toHaveLength(1); expect(listVideos(db, now)[0].themeIds).toEqual([t1, t2]); });
test('途中の枠切れでは取り込めた分を残す', async () => {
  expect(await run(quotaOnPage2)).toMatchObject({ added: 50, stopped: { reason: 'quota', resetAt: expect.any(String) } }); });
test('両方を含むURLは選択を求める', async () => expect(await run(bothUrl)).toEqual({ needsChoice: true }));
test('キーがなくても一覧は見られる', async () => expect((await appWithoutKey.request('/api/videos', local)).status).toBe(200));
```

- [ ] **Step 2:** `npm test -- server` が失敗することを確認する。
- [ ] **Step 3:** 実装する。1ページ取得するたびに詳細を取り、そのページ分を1つのトランザクションで保存する。対応外のURLの文言は次のとおり。
  - `channel`: 「チャンネルの登録は次の段階で対応します。動画かプレイリストのURLを入れてください」
  - `private`: 「「後で見る」や高評価の一覧は読み取れません。通常のプレイリストへ移してから、そのURLを入れてください」
  - `invalid`: 「YouTubeの動画かプレイリストのURLを入れてください」
- [ ] **Step 4:** 同じ命令が成功することを確認し、コミットする。

### Task 5: YouTubeデータの期限管理

**Files:** Create `server/youtube/refresh.ts` / Modify `server/index.ts`、`server/app.ts` / Test `server/youtube/refresh.test.ts`

**Interfaces — Produces:** `purgeExpired(db, now): number`、`refreshDue(deps): Promise<{ updated: number; unavailable: number; stopped: StopReason | null }>`、経路 `POST /api/videos/:id/refresh`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('25日を過ぎたものだけ更新する', async () => { seed({ a: 24, b: 26 }); await refreshDue(deps); expect(requested).toEqual(['b']); });
test('応答にない動画は利用不可にし、メモは残す', async () => { await refreshDue(depsWithout('b')); expect(get('b')).toMatchObject({ unavailable: true, meta: null, memoCount: 1 }); });
test.each(['network', 'quota', 'temporary', 'key'])('%s では利用不可にしない', async r => { await refreshDue(depsFailing(r)); expect(get('b').unavailable).toBe(false); });
test('30日を過ぎたら更新に失敗しても消す', async () => { seed({ c: 31 }); await refreshDue(depsFailing('network')); expect(metaRow('c')).toBeUndefined(); });
test('消えた情報は次の成功時に取り直す', async () => { await refreshDue(depsOk); expect(get('c').meta).not.toBeNull(); });
```

- [ ] **Step 2:** `npm test -- server/youtube/refresh.test.ts` が失敗することを確認する。
- [ ] **Step 3:** 実装する。`purgeExpired` は待ち受け開始より前に行い、更新は起動後に裏で行う。起動中は1時間ごとに時計を見て、前回から24時間を過ぎていれば実行する（スリープ復帰に対応するため）。利用不可の動画は自動で再確認せず、「再確認」ボタンから1本ずつ行う。
- [ ] **Step 4:** 同じ命令が成功することを確認し、コミットする。

### Task 6: 一覧と整理の画面

**Files:** Create `web/src/api.ts`、`web/src/App.tsx`、`web/src/styles.css`、`web/src/library/{ThemeNav,VideoList,VideoItem,AddUrlDialog,TagEditor,BulkBar,TimeRail}.tsx`、`e2e/{fakeYoutube.ts,organize.spec.ts}`、`playwright.config.ts` / Test `web/src/library/*.test.tsx`

**Interfaces**
- Consumes: タスク4・5の経路
- Produces: `api`（経路ごとの関数。失敗時は `ApiError { code, message }`）、`displayName(v: Video): string`、`formatTime(sec: number): string`、`<TimeRail durationSec positionSec marks onSeek? />`

- [ ] **Step 1: 失敗するテストを書く**

```tsx
test('表示名の順番', () => { expect(displayName({ ...v, customName: '自分用' })).toBe('自分用'); expect(displayName({ ...v, meta: null })).toBe(v.sourceUrl); });
test.each([[0, '00:00'], [192, '03:12'], [3723, '1:02:03']])('時刻 %i', (a, b) => expect(formatTime(a)).toBe(b));
test('長さ不明なら帯に印を置かない', () => { render(<TimeRail durationSec={null} positionSec={10} marks={[5]} />); expect(screen.queryAllByTestId('mark')).toHaveLength(0); });
test('動画とプレイリストの両方なら選択肢を出す', async () => { /* 409を返す */ await submit(bothUrl);
  expect(screen.getByRole('button', { name: 'この動画だけ' })).toBeVisible(); expect(screen.getByRole('button', { name: 'プレイリスト全体' })).toBeVisible(); });
test('結果の件数を示す', async () => { await submit(url); expect(screen.getByRole('status')).toHaveTextContent('追加3件、登録済み1件、取得不可1件'); });
```

`organize.spec.ts`: ①URLを貼って登録、②テーマへドラッグ、③テーマ内で並べ替え、④2本を選んでまとめてタグ付け、⑤再読み込み後も②〜④が残る、の順に操作して確かめる。

- [ ] **Step 2:** `npm test -- web` と `npm run e2e -- organize` が失敗することを確認する。
- [ ] **Step 3:** 見本の左と中央を部品に分けて実装する。加えて、見本にない次の動作を入れる。
  - 複数選択は各行のチェック欄。並べ替えはどの一覧でも、絞り込み中でも有効（節目Aの確認で変更）。キーボードでも並べ替えられる。
  - 自分用の名前とタグの編集、テーマの追加・改名・削除。
  - 動画の削除確認は「この動画と、メモ{n}件、学びノートを削除します。元に戻せません」。テーマの削除確認は「テーマだけを削除します。中の動画は残ります」。
  - キー未設定なら、手順（READMEの該当箇所）を示す帯を上部に出す。枠切れは「本日の取得上限に達しました。{日本時間}以降にもう一度取り込んでください」。
- [ ] **Step 4:** 同じ命令が成功することを確認し、コミットする。
- [ ] **Step 5: 節目Aの確認。** 実際のAPIキーで、50本を超えるプレイリストを取り込む。利用者の確認を待つ。

### Task 7: アプリ内再生

**Files:** Create `web/src/player/{loadApi.ts,Player.tsx,usePlayback.ts,VideoDetail.tsx}` / Modify `web/src/App.tsx` / Test `web/src/player/*.test.tsx`、`e2e/playback.spec.ts`

**Interfaces — Produces:** `<Player youtubeId startSec onPlay onPause onEnded onError ref />`、`PlayerHandle = { getTime(): number; seek(sec: number): void; pause(): void }`、`PlayerProblem = 'blocked' | 'gone' | 'offline' | 'other'`、`goTo(sec: number)`（再生可能なら `seek`、不可なら `https://www.youtube.com/watch?v={id}&t={sec}s` を新しいタブで開く）

- [ ] **Step 1: 失敗するテストを書く**（`YT.Player` の模擬と偽の時計を使用）

```tsx
test.each([[101, 'blocked'], [150, 'blocked'], [100, 'gone'], [5, 'other'], [153, 'other']])('エラー%iは%s', (code, want) => expect(problemOf(code)).toBe(want));
test('5秒ごとと停止時に位置を保存', () => { play(); advance(5000); expect(patch).toHaveBeenCalledTimes(2); /* 視聴中+位置 */ pause(); expect(patch).toHaveBeenLastCalledWith(1, { positionSec: 5 }); });
test('再生で視聴中、最後まで見たら視聴済み', () => { play(); expect(status()).toBe('watching'); end(); expect(status()).toBe('watched'); });
test('視聴済みを見直しても視聴中へ戻さない', () => { given('watched'); play(); expect(status()).toBe('watched'); });
test('埋め込み不可なら読み込まず、YouTubeで開くを出す', () => { show({ embeddable: false }); expect(YT.Player).not.toHaveBeenCalled(); expect(screen.getByRole('link', { name: 'YouTubeで開く' })).toBeVisible(); });
test('動画を切り替えたら前の動画へ位置を保存しない', () => { play(); switchTo(2); advance(5000); expect(patchedIds()).not.toContain(1); });
```

- [ ] **Step 2:** `npm test -- web/src/player` が失敗することを確認する。
- [ ] **Step 3:** 実装する。`https://www.youtube.com/iframe_api` は一度だけ読み込み、10秒で使えなければ `offline` とする。終了時は位置を0に戻し、次回は最初から始める。タブを閉じるときは `keepalive` 付きの通信で位置を保存する。代わりの案内はプレイヤーの上に重ねず、プレイヤーを外した場所に出す。
- [ ] **Step 4:** 同じ命令と `npm run e2e -- playback`（再生、別動画へ移動、戻ると続きから始まる）が成功することを確認し、コミットする。
- [ ] **Step 5:** 実物の動画で、再生、字幕、全画面、続きから再生、埋め込み禁止の動画を手で確かめ、結果を記録する。

### Task 8: 時刻メモ

**Files:** Create `server/repo/memos.ts`、`web/src/memo/MemoPanel.tsx` / Modify `server/app.ts`、`VideoDetail.tsx` / Test `memos.test.ts`、`MemoPanel.test.tsx`

**Interfaces**
- Consumes: `PlayerHandle.getTime()`、`goTo(sec)`
- Produces: `listMemos`、`createMemo(db, videoId, { timeSec, body }, now): Memo`、`updateMemo`、`deleteMemo`。経路 `GET/POST /api/videos/:id/memos`、`PATCH/DELETE /api/memos/:id`。`parseTime(text: string): number | null`

- [ ] **Step 1: 失敗するテストを書く**

```tsx
test('時刻順、時刻なしは先頭', () => expect(listMemos(db, 1).map(m => m.timeSec)).toEqual([null, 10, 90]));
test.each([['3:12', 192], ['1:02:03', 3723], ['', null], ['3:72', null]])('時刻入力 %s', (a, b) => expect(parseTime(a)).toBe(b));
test('追加した時点の再生時刻が入る', async () => { player.time = 192.7; await addMemo('定義'); expect(post).toHaveBeenCalledWith(1, { timeSec: 192, body: '定義' }); });
test('変換確定のEnterでは送信しない', () => { fireEvent.keyDown(input, { key: 'Enter', isComposing: true }); expect(post).not.toHaveBeenCalled(); });
test('保存に失敗したら入力を残す', async () => { post.mockRejectedValue(new Error()); await addMemo('消えない'); expect(input).toHaveValue('消えない'); });
```

- [ ] **Step 2:** `npm test -- memo` が失敗することを確認する。
- [ ] **Step 3:** 見本の時刻メモを実装する。時刻欄は通常は再生に合わせて進み、手で直すとその値に固定される。「時刻を付けない」も選べる。これにより、アプリ内で再生できない動画にも時刻付きのメモを残せる。本文は後から直せる。
- [ ] **Step 4:** 同じ命令が成功することを確認し、コミットする。
- [ ] **Step 5: 節目Bの確認。** 利用者の確認を待つ。

### Task 9: 学びノートと画像

**Files:** Create `server/images.ts`、`server/repo/notes.ts`、`web/src/note/{NoteEditor.tsx,ImageBlock.tsx,useAutosave.ts}` / Modify `server/app.ts`、`server/index.ts`、`VideoDetail.tsx` / Test 各 `.test.ts(x)`、`e2e/note.spec.ts`

**Interfaces — Produces:**
- `detectImage(bytes: Uint8Array): 'png' | 'jpg' | 'webp' | 'gif' | null`、`saveImage(dataDir, bytes): { file: string }`（名前は無作為なUUID）、`cleanOrphans(db, dataDir, now): number`
- `getNote(db, videoId): Note`（未作成なら `rev: 0`、空の文章1つ）、`saveNote(db, videoId, baseRev, blocks, now): Note`（`rev` が違えば `RevConflict`）
- 経路 `GET/PUT /api/videos/:id/note`（競合は409）、`POST /api/images`、`GET /api/images/:file`
- `useAutosave({ value, save, delayMs: 800 }): { state: 'saved' | 'saving' | 'failed' | 'conflict'; flush(): Promise<void> }`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('拡張子ではなく中身で判定する', () => { expect(detectImage(png)).toBe('png'); expect(detectImage(htmlNamedPng)).toBeNull(); });
test('10MBを超える画像は413', async () => expect((await upload(10 * 1024 * 1024 + 1)).status).toBe(413));
test('data/images の外は読めない', async () => expect((await req('/api/images/..%2F..%2F.env')).status).toBe(404));
test('古い版からの保存は上書きしない', () => { saveNote(db, 1, 0, a, now); expect(() => saveNote(db, 1, 0, b, now)).toThrow(RevConflict); expect(getNote(db, 1).blocks).toEqual(a); });
test('使われていない画像は24時間後に消す', () => { expect(cleanOrphans(db, dir, hoursLater(23))).toBe(0); expect(cleanOrphans(db, dir, hoursLater(25))).toBe(1); });
test('貼った画像は書いている文章の直後に入り、時刻が付く', async () => { player.time = 388; await pasteAt(0); expect(kinds()).toEqual(['text', 'image', 'text']); expect(blocks()[1].timeSec).toBe(388); });
test('再生できない動画では画像の時刻を空にする', async () => { given('blocked'); await pasteAt(0); expect(blocks()[1].timeSec).toBeNull(); });
test('保存に失敗しても入力は残り、再試行できる', async () => { save.mockRejectedValueOnce(new Error()); type('学び'); await advance(800); expect(state()).toBe('failed'); expect(textbox).toHaveValue('学び'); await retry(); expect(state()).toBe('saved'); });
test('保存中に続けて書いた内容も失わない', async () => { type('A'); await startSave(); type('AB'); await settle(); expect(lastSaved()).toBe('AB'); });
```

`note.spec.ts`: 画像をクリップボードから貼る → 説明を書く → すぐタブを閉じる → 開き直すと両方残る。2つのタブで同じノートを編集すると、後の側に競合の案内が出る。

- [ ] **Step 2:** `npm test -- note images` が失敗することを確認する。
- [ ] **Step 3:** 見本の学びノートと「広げて書く」を実装する。
  - 保存は1件ずつ順番に行う。動画の切り替え前に `flush` を待つ。未保存の間だけ `beforeunload` で警告し、同時に `keepalive` 付きの保存を試みる（64KBを超える場合は警告だけになる）。
  - 競合時は「別のタブでこのノートが更新されました」と示し、「自分の内容をコピー」「最新を読み込む」を出す。
  - 画像の応答には `X-Content-Type-Options: nosniff` を付ける。画像ブロックの削除は直後に「元に戻す」で取り消せる。`cleanOrphans` は起動時に行う。
- [ ] **Step 4:** 同じ命令と `npm run e2e -- note` が成功することを確認し、コミットする。

### Task 10: 画像への書き込み

**Files:** Create `web/src/ink/{geometry.ts,useInk.ts,InkDialog.tsx,InkLayer.tsx}` / Modify `ImageBlock.tsx`、`server/repo/notes.ts` / Test `web/src/ink/*.test.ts(x)`、`e2e/ink.spec.ts`

**Interfaces — Produces:** `toImagePoint(clientX, clientY, rect, ratio): [number, number]`、`hitStroke(point, stroke, radius = 8): boolean`、`useInk(initial: Stroke[]): { strokes; begin; extend; end; eraseAt; undo; redo; clear; canUndo; canRedo }`、`<InkLayer strokes ratio />`

**決めたこと:** 座標は横幅を1000とし、縦は `1000 × ratio`。色は `#e0263c`、`#1f6fe0`、`#17924f`、`#ffd800`、`#111111`、`#ffffff`。太さはペン3・6・12、マーカー18・30・48。マーカーは通常合成の不透明度0.5（乗算は暗い画像で見えないため使わない）。

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('表示の大きさが違っても同じ位置になる', () => expect(toImagePoint(50, 25, rect(100, 50), .5)).toEqual(toImagePoint(500, 250, rect(1000, 500), .5)));
test('点と点の間に触れても消せる', () => expect(hitStroke([50, 0], line([0, 0], [100, 0]))).toBe(true));
test('消しゴムは触れた線だけを消す', () => { draw(a); draw(b); eraseAt(onA); expect(strokes()).toEqual([b]); });
test('すべて消しても元に戻せる', () => { draw(a); draw(b); clear(); undo(); expect(strokes()).toEqual([a, b]); });
test('戻した後に描くと、やり直しは消える', () => { draw(a); undo(); draw(b); expect(canRedo()).toBe(false); });
test('Shiftを押すと始点と終点だけの直線になる', () => { drag([[0, 0], [5, 9], [10, 0]], { shift: true }); expect(strokes()[0].points).toEqual([[0, 0], [10, 0]]); });
test('何も消さなければ履歴を増やさない', () => { eraseAt(empty); expect(canUndo()).toBe(false); });
```

`ink.spec.ts`: マウスでペンとマーカーを引く → 完了 → 再読み込み後も残る → 1本消す → 元画像のファイルのハッシュが最初と同じ。

- [ ] **Step 2:** `npm test -- web/src/ink` が失敗することを確認する。
- [ ] **Step 3:** 見本の書き込み画面を実装する。線は `NoteBlock.ink` に入れ、タスク9の自動保存で保存する。サーバーは道具、色、太さ、座標の範囲を確かめ、不正なら400を返す。Escで閉じたときも、描いた内容を残す。
- [ ] **Step 4:** 同じ命令と `npm run e2e -- ink` が成功することを確認し、コミットする。
- [ ] **Step 5: 節目Cの確認。** `Windows + Shift + S` の画像を実際に貼って書き込む。タッチやペンの機器があれば試し、なければ未確認と記録する。利用者の確認を待つ。

> **2026-12-27:** タスク11と12は、[アドオン版の計画](2026-12-27-extension-only.md)に置き換えた。

### Task 11: 検索

**Files:** Create `server/search.ts`、`web/src/library/SearchBar.tsx` / Modify `server/app.ts`、`VideoList.tsx` / Test `server/search.test.ts`、`SearchBar.test.tsx`

**Interfaces — Produces:** `searchVideos(db, now, { q, themeId?, status?, tag? }): SearchHit[]`、経路 `GET /api/search`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('2文字の語でタイトルとメモの両方を探せる', () => expect(find('統計')).toEqual([byTitle, byMemo]));
test('別々の欄にあっても、すべての語を含めば出す', () => expect(find('統計 偏差値')).toEqual([titleAndMemo]));
test('全角と半角、大文字と小文字を区別しない', () => expect(find('ｅｘｃｅｌ')).toEqual([excelVideo]));
test('% や _ は普通の文字として探す', () => expect(find('100%')).toEqual([percentVideo]));
test('画像の説明も探し、時刻を返す', () => expect(hit('左右対称')).toEqual({ kind: 'note', text: '左右対称の形', timeSec: 388 }));
test('期限切れのタイトルでは見つからない', () => expect(find('古い題名')).toEqual([]));
test('5000本でも200ミリ秒以内', () => expect(elapsed(() => find('統計'))).toBeLessThan(200));
```

- [ ] **Step 2:** `npm test -- search` が失敗することを確認する。
- [ ] **Step 3:** 実装する。文字をNFKCと小文字にそろえるSQL関数を登録し、`instr` で部分一致を調べる（記号の特別扱いが不要になる）。入力後250ミリ秒待って検索し、古い応答が後から届いても表示しない。一致したメモを押すとその時刻へ、ノートを押すとノートのタブを開く。
- [ ] **Step 4:** 同じ命令が成功することを確認し、コミットする。

### Task 12: 書き出し、起動、最終確認

**Files:** Create `server/exportZip.ts`、`start.cmd`、`README.md`、`e2e/acceptance.spec.ts` / Modify `server/app.ts`、`ThemeNav.tsx` / Test `server/exportZip.test.ts`

**Interfaces — Produces:** `buildExport(db, dataDir, now): Uint8Array`、経路 `GET /api/export`（ファイル名 `youtube-library-YYYY-MM-DD.zip`）

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('自分のデータと画像が入る', () => { expect(names(zip)).toEqual(['data.json', 'images/a.png']);
  expect(Object.keys(data)).toEqual(['formatVersion', 'exportedAt', 'videos', 'themes', 'themeVideos', 'tags', 'videoTags', 'memos', 'notes']); });
test('YouTubeのデータとキーは入らない', () => { expect(text).not.toContain('YouTubeの題名'); expect(text).not.toContain('SECRET'); });
```

- [ ] **Step 2:** `npm test -- exportZip` が失敗することを確認する。
- [ ] **Step 3:** 書き出しと、左下の「バックアップを書き出す」を実装する。`start.cmd` は初回だけ導入と `build` を行い、サーバーの応答を待ってブラウザを開く。Node.js 24がなければ、その旨を示して止まる。
- [ ] **Step 4:** `README.md` に、APIキーの作り方（YouTube Data API v3の有効化、キーをこのAPIだけに制限、`.env` への記入）、起動と終了、データの場所、書き出し、困ったときを書く。手順は執筆時のGoogle Cloudの画面と照合する。
- [ ] **Step 5:** `npm test`、`npm run typecheck`、`npm run build`、`npm run e2e` がすべて成功することを確認し、コミットする。
- [ ] **Step 6: 節目Dの確認。** 次の表を実物で確かめ、結果を利用者へ示す。

| 設計書8章 | 自動の確認 | 手動の確認 |
|---|---|---|
| 1 登録と再生 | タスク4・6・7 | 実物の動画を再生 |
| 2 50本超、重複なし | タスク4 | 実物のプレイリストを2回取り込む |
| 3 テーマごとの順番 | タスク2・6 | — |
| 4 メモの時刻へ移動 | タスク7・8 | 実物で時刻のずれを見る |
| 5 「統計」で検索 | タスク11 | — |
| 6 埋め込み禁止 | タスク7 | 実物の該当動画 |
| 7 期限と利用不可 | タスク5 | — |
| 8 再起動後も残る | `acceptance.spec.ts` でサーバーを再起動 | PCの再起動後に開く |
| 9 Ctrl+Vと時刻 | タスク9 | Windowsの切り取り画像 |
| 10 書き込み | タスク10 | マウス。機器があればペンとタッチ |

## この計画に含めないもの

チャンネル機能（第2段階）、Markdownの書き出しと読み込み（第3段階）、Googleログイン（第4段階）。第1段階を使ってみた後に、それぞれ別の計画を作る。
