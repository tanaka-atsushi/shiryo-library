# 資料ライブラリ アドオン版 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 今のアプリの機能とデータを、サーバーなしで動くChromeのアドオンへ移す。

**Architecture:** 画面（React）は `web/src` の部品を使い続け、`api` の中身をHTTPからIndexedDBへ差し替える。パネル、整理ページ、サービスワーカーが同じIndexedDBを直接使い、変更を `BroadcastChannel` で知らせ合う。控えは `chrome.downloads` でPCのフォルダへ書く。

**Tech Stack:** TypeScript、React 19、Vite 8、IndexedDB（`idb`）、Manifest V3、Vitest（`fake-indexeddb`）、Playwright + Google Chrome

**Spec:** [アドオン版 設計書](../specs/2026-12-27-extension-only-design.md)。書いていない動きは[これまでの設計書](../specs/2026-12-27-youtube-library-design.md)に従う。

## 進み方

| 節目 | 作業 | 終わると確かめられること |
|---|---|---|
| 1 保存と整理ページ | 1〜5 | アプリなしで、見本の動画の追加と整理ができる |
| 2 控えと引っ越し | 6〜7 | 本物のデータを移し、控えから戻せる |
| 3 パネルと検索 | 8〜10 | YouTubeの横で学びノートを書き、検索できる |
| 4 仕上げ | 11 | 完成の条件をすべて確かめ、古いアプリを片付ける |

各節目で止まり、利用者の確認を待つ。**節目2が終わるまで、本物のデータはアドオンに入れない。** 控えがない間に消えると戻せないため。これまでの計画のタスク11（検索）と12（書き出し、起動）は、この計画に置き換える。

## Global Constraints

- アドオンのID `lbhlkopjeobjalnnjkkbfjpoihnedcch` と `manifest.json` の `key` を変えない。変えるとデータが見えなくなる。
- 今のアプリと `data/` は読むだけ。タスク11で利用者が承認するまで、アプリも動く状態に保つ。`data/` は承認があっても消さない。
- APIキーを画面、記録、エラー文、控え、Gitに出さない。入力は利用者が行う。
- YouTubeから得た情報は30日を超えて出さない。控えに入れない。
- 自動テストは本物のYouTubeとGoogleへつながず、利用者のダウンロード先に書かない。ブラウザのテストはGoogle Chromeで行う。
- 公開後のIndexedDBの構造は、版を上げて追加だけを行う。
- IndexedDBの取引の途中で、通信や画像の変換など別の処理を待たない（取引が勝手に終わるため）。
- 作業は新しいブランチ `extension-only` で行い、1タスクごとにコミットする。push はしない。

## Review Focus

1. ノートを書いた直後にパネルを閉じる → 下書きが残り、次に開くと戻る（タスク8）
2. 削除して入れ直したアドオンが、同じ日の良い控えを上書きする → 入れるたびに違う名前で書く（タスク6）
3. 引っ越しや復元の途中でChromeが閉じる → 元のデータのまま（タスク6・7）
4. パネルと整理ページで同時に変える → どちらの変更も失わない（タスク2・8）
5. アドオンを更新した後、古い画面が開いたまま → 新しい版の準備を止めず、読み直しを促す（タスク1）

## ファイル構成

| 場所 | 役割 |
|---|---|
| `web/src/store/db.ts` | IndexedDBを開く、版を上げる |
| `web/src/store/{videos,themes,memos,notes,images}.ts` | 種類ごとの保存（`server/repo` と `server/images.ts` を移す） |
| `web/src/store/changes.ts` | 画面どうしの変更の知らせ |
| `web/src/store/search.ts` | 検索 |
| `web/src/youtube/{client,parseUrl,importUrl,refresh}.ts` | YouTubeとの通信（`server` から移す） |
| `web/src/localApi.ts` | `api` と同じ形の、IndexedDB版 |
| `web/src/backup/{format,write,restore,migrate}.ts` | 控え、復元、引っ越し |
| `extension/library.html`、`extension/src/library.tsx` | 整理ページ |
| `extension/src/Settings.tsx` | APIキー、控え、引っ越し |
| `extension/src/{Panel,background,youtubeTab}.*` | パネル、裏の処理、YouTubeのタブ |

`server` のファイルはタスク11まで残す。移したコードは一時的に両方にある。

## 保存する形（IndexedDB `library`、版1）

| 入れ物 | キー | 内容 |
|---|---|---|
| `videos` | `id`（自動）、`youtubeId` は重複不可 | 自分のデータ、`position`、`tags: string[]`、`hasNote` |
| `meta` | `videoId` | `VideoMeta`（期限付き） |
| `themes` | `id`（自動） | `name`、`parentId`、`position` |
| `themeVideos` | `[themeId, videoId]`、索引 `videoId` | `position` |
| `memos` | `id`（自動）、索引 `videoId` | `Memo` |
| `notes` | `videoId` | `rev`、`blocks`、`updatedAt` |
| `images` | `file` | `blob`、`savedAt`、`backedUp` |
| `state` | 名前 | 入れるたびに変わる印（4文字）、控えの日時、控えていない変更の有無 |

`hasNote` はノートの保存と同じ取引で更新する。一覧のたびに全ノートを読まないため。

---

## 節目1: 保存と整理ページ

### Task 1: 控えの前提の確認と、保存の土台

**Files:** Create `web/src/store/db.ts`、`web/src/store/changes.ts` / Modify `package.json`（`idb`、`fake-indexeddb`）、`extension/manifest.json` / Test `web/src/store/db.test.ts`

**Interfaces — Produces:** `openLibrary(name?: string): Promise<LibraryDb>`、`announce(): void`、`onLibraryChange(fn: () => void): () => void`

- [ ] **Step 1: 控えの書き方を確かめる。** 使い捨てのアドオンで、`chrome.downloads.download({ filename: '資料ライブラリの控え/x.json', conflictAction: 'overwrite', saveAs: false })` を2回実行する。決めた名前になり、中身が2回目のものに替わることを見る。Playwrightは名前を付け替えるので、使い捨てのプロフィールと保存先で、Playwrightのダウンロード処理を通さずにChromeを起動する。**できなければここで止まり、フォルダを選ぶ方式との比較を利用者に示す。**
- [ ] **Step 2: 失敗するテストを書く**

```ts
test('開き直しても残る', async () => { await put(video); expect(await reopenAndGet()).toEqual(video); });
test('同じyoutubeIdは入らない', () => expect(putTwice()).rejects.toThrow());
test('別の画面に変更を知らせ、自分には知らせない', () => expect([heardElsewhere, heardHere]).toEqual([1, 0]));
test('新しい版が開こうとしたら、古い接続は閉じて知らせる', () => expect([closed, warned]).toEqual([true, true]));
```

- [ ] **Step 3:** `npm test -- store/db` が失敗することを確認し、実装して成功させる。
- [ ] **Step 4:** コミットする。

### Task 2: 動画・テーマ・メモ・ノート・画像の保存

**Files:** Create `web/src/store/{videos,themes,memos,notes,images}.ts` / Test 同じ場所の `*.test.ts`

**Interfaces — Consumes:** `openLibrary`、`announce` / **Produces:** `server/repo/*.ts` と同じ名前の関数。第1引数は `LibraryDb`、戻り値は `Promise`。画像は `saveImage(db, blob): Promise<{ file: string }>`、`readImage(db, file): Promise<Blob>`、`cleanOrphans(db, now): Promise<number>`

- [ ] **Step 1:** `server/repo/*.test.ts` と `server/images.test.ts` の期待値をそのまま移す。加えて次を書く。

```ts
test('同時に2件のメモを足しても、両方残る', async () => { await Promise.all([add('a'), add('b')]); expect(await bodies()).toEqual(['a', 'b']); });
test('同じ版から2か所で保存すると、後の方は衝突になる', () => expect(saveFromTwoPages()).rejects.toMatchObject({ code: 'conflict' }));
test('動画を消すと、メモ、ノート、題名、所属も同時に消える', async () => expect(await leftovers()).toEqual([]));
test('途中で失敗したら、何も変わらない', async () => { await expect(failHalfway()).rejects.toThrow(); expect(await dump()).toEqual(before); });
test('5000本の一覧が300ミリ秒以内', async () => expect(await elapsed(list)).toBeLessThan(300)); // 本物のChromeで測る
```

- [ ] **Step 2:** 失敗を確認する。
- [ ] **Step 3:** 実装する。関連する変更は1つの取引にまとめる。最後のテストだけは `e2e` に置く（模擬のIndexedDBの速さは参考にならない）。
- [ ] **Step 4:** 成功を確認し、コミットする。

### Task 3: YouTubeとの通信とAPIキー

**Files:** Create `web/src/youtube/{client,parseUrl,importUrl,refresh}.ts`、`web/src/youtube/key.ts` / Modify `extension/src/background.ts` / Test 同じ場所の `*.test.ts`

**Interfaces — Produces:** `hasKey(): Promise<boolean>`、`saveKey(key: string): Promise<void>`、`removeKey(): Promise<void>`、`importUrl(deps, req)`、`refreshDue(deps)`（`server` と同じ形）

- [ ] **Step 1:** `server/youtube/*.test.ts` と `server/importUrl.test.ts` を移す。加えて次を書く。

```ts
test('キーは設定済みかどうかだけ分かり、エラー文にも出ない', () => { expect(status).toEqual({ hasKey: true }); expect(message).not.toContain('SECRET'); });
test('1日1回の処理が、1つだけ登録される', async () => { await wake(); await wake(); expect(alarms).toEqual([{ name: 'refresh', periodInMinutes: 1440 }]); });
test('更新が重なっても、1回だけ通信する', async () => { await Promise.all([refresh(), refresh()]); expect(calls).toBe(1); });
```

- [ ] **Step 2:** 失敗を確認する。
- [ ] **Step 3:** 実装する。キーは `chrome.storage.local` に置き、`setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })` でページ側のコードから読めなくする。Chromeの起動時にも期限を調べる。重なりは `navigator.locks` で防ぐ。
- [ ] **Step 4:** 成功を確認し、コミットする。

### Task 4: 窓口の差し替え

**Files:** Create `web/src/localApi.ts` / Modify `web/src/api.ts`、`web/src/note/ImageBlock.tsx`、`web/src/ink/InkDialog.tsx` / Test `web/src/localApi.test.ts`

**Interfaces — Produces:** `type Api = typeof api`、`useLocalApi(db: LibraryDb): void`（`api` の中身を置き換える）、`useImageUrl(file: string): string | null`

- [ ] **Step 1:** `server/routes.test.ts` のうち、入力の検査と一連の操作の期待値を `localApi` に向けて移す。画像の表示用URLが、部品が消えた時に解放されるテストを足す。
- [ ] **Step 2:** 失敗を確認する。
- [ ] **Step 3:** 実装する。`server/input.ts` の検査を使い、エラーは同じ `ApiError`（`code`、日本語の文）で返す。
- [ ] **Step 4:** 今のアプリの全テストも成功することを確認し、コミットする。

### Task 5: 整理ページ

**Files:** Create `extension/library.html`、`extension/src/library.tsx`、`extension/src/Settings.tsx`、`web/src/library/VideoInfo.tsx` / Modify `web/src/App.tsx`、`extension/vite.config.ts`、`extension/src/{Panel,youtubeTab}.*`、`extension/src/main.tsx` / Test `Settings.test.tsx`、`VideoInfo.test.tsx`、`e2e/library.spec.ts`

**Interfaces — Produces:** `openVideo(youtubeId: string, sec: number): Promise<void>`（整理ページのタブのまま移る。パネルも開く）

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('YouTubeで見るを押すと、前回の位置から開く', () => expect(openVideo).toHaveBeenCalledWith(ID, 548));
test('開いているタブがあれば、新しく開かずその場面へ移る', () => expect([created, seeked]).toEqual([0, 75]));
test('キーを保存すると入力欄は空になり、設定済みとだけ出る', () => expect(document.body.innerHTML).not.toContain('SECRET'));
test('別の画面での変更が、読み直しなしで出る', () => expect(screen.getByText('パネルで足した動画')).toBeInTheDocument());
```

- [ ] **Step 2:** 失敗を確認する。
- [ ] **Step 3:** 実装する。`App` は詳細の部品を受け取る形にし、今のアプリは `VideoDetail`、整理ページは `VideoInfo` を使う。パネルは同じ操作の中で先に開く（利用者の操作の直後でないと開けないため）。
- [ ] **Step 4:** `e2e/organize.spec.ts` の内容を整理ページに向けて通す。画面の写真を見て崩れがないか確かめる。
- [ ] **Step 5:** コミットする。**節目1の確認:** アプリを止めたまま、利用者がキーを入れ、見本の動画を追加して整理できる。

---

## 節目2: 控えと引っ越し

### Task 6: 自動の控えと復元

**Files:** Create `web/src/backup/{format,write,restore}.ts` / Modify `Settings.tsx`、`library.tsx`、`main.tsx` / Test `web/src/backup/*.test.ts`、`e2e/backup.spec.ts`

**Interfaces — Produces:** `type Backup = { formatVersion: 1; exportedAt: string; videos; themes; themeVideos; memos; notes }`、`readAll(db): Promise<Backup>`、`backUp(db, now): Promise<'done' | 'empty' | 'unchanged'>`、`checkBackup(files: File[], name: string): Promise<{ backup: Backup; missingImages: string[] }>`、`restore(db, checked): Promise<Counts>`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('控えから戻すと、自分のデータがすべて元どおりになる', async () => expect(await roundTrip()).toEqual(original)); // 順番、書き込みの線、画像の中身も
test('YouTubeの情報とキーは入らない', () => { expect(text).not.toContain('YouTubeの題名'); expect(text).not.toContain('SECRET'); });
test('空のライブラリでは控えを取らない', async () => { expect(await backUp(empty)).toBe('empty'); expect(downloads).toEqual([]); });
test('控え済みの画像は書き直さない', () => expect(secondRun).toEqual(['data-2026-12-27-a1b2.json']));
test('入れ直して1本足しても、同じ日の前の控えを上書きしない', () => expect(new Set(namesOfBothInstalls).size).toBe(2));
test('2つの画面が同時に始めても、控えは1回だけ', async () => { await Promise.all([backUp(), backUp()]); expect(dataFiles).toHaveLength(1); });
test('変更があるのに3日取れていなければ、目立つ形で知らせる', () => expect(screen.getByRole('alert')).toHaveTextContent('控え'));
test('失敗しても、ダウンロードの表示の設定を元に戻す', () => expect(uiOptions.at(-1)).toEqual({ enabled: true }));
test('今のデータがあれば、先に控えを取ってから戻す', () => expect(steps).toEqual(['backup', 'confirm', 'restore']));
test('画像が欠けていれば枚数を示し、選べば残りを戻す', async () => { expect(checked.missingImages).toHaveLength(1); expect(await restoreAnyway()).toMatchObject({ notes: 1 }); });
test('書き込みに失敗したら、控え済みにせず知らせる', () => expect([state.backedUp, warning]).toEqual([false, true]));
test.each(['壊れたJSON', '新しすぎる形式', '画像でないファイル'])('%sでは何も変えない', async bad => { await expect(restore(bad)).rejects.toThrow(); expect(await dump()).toEqual(before); });
```

- [ ] **Step 2:** 失敗を確認する。
- [ ] **Step 3:** 実装する。ダウンロードの完了を `onChanged` で確かめてから控え済みにする。画像、データの順に書く。重なりは `navigator.locks` で防ぐ。控えの時刻は、最後の変更から1分後、続く間は10分に1回とする。復元は、全ファイルを検査し終えてから1つの取引で置き換える。
- [ ] **Step 4:** `e2e` で、控えを取る → アドオンを削除 → 入れ直す → 戻す、を通す。使い捨てのプロフィールと保存先を使う。
- [ ] **Step 5:** コミットする。

### Task 7: 今のアプリからの引っ越し（取りやめ）

> 2026-12-28、利用者の判断で取りやめ。今のアプリのデータは本番のものではなかったため。以下は記録として残す。

**Files:** Create `web/src/backup/migrate.ts` / Modify `Settings.tsx` / Test `migrate.test.ts`、`e2e/migrate.spec.ts`

**Interfaces — Consumes:** `restore` と同じ置き換え処理、`backUp` / **Produces:** `migrate(db, origin: string, onProgress): Promise<{ counts: Counts; missingImages: number; differences: string[] }>`

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('番号、テーマごとの順番、タグ、メモ、ノート、画像が一致する', async () => expect(await compare(app, library)).toEqual([]));
test('アプリには読み取りの通信だけを送る', () => expect(new Set(methods)).toEqual(new Set(['GET'])));
test('途中で通信が切れたら、何も変えない', async () => { await expect(migrate(cut)).rejects.toThrow(); expect(await dump()).toEqual(before); });
test('すでに動画があるときは、置き換えてよいか尋ねる', () => expect(screen.getByRole('dialog')).toHaveTextContent('置き換え'));
test('30日を過ぎた題名は移さず、期限内の題名は取得日時ごと移す', () => expect(metaIds).toEqual([fresh]));
test('元から欠けている画像があっても移し、その枚数を示す', () => expect(result).toMatchObject({ missingImages: 1, differences: [] }));
```

- [ ] **Step 2:** 失敗を確認する。
- [ ] **Step 3:** 実装する。必要な内容は、今のアプリの読み取り（`GET` の `/api/videos`、`/api/themes`、各動画の `memos` と `note`、`/api/images`）でそろうので、サーバーは変えない。順番は一覧の並びから作る。
- [ ] **Step 4:** 成功を確認し、コミットする。**節目2の確認:** 利用者がアプリを起動して引っ越しを押し、件数を見比べる。控えのフォルダができたことも確かめる。以後はアドオン側を使う。

---

## 節目3: パネルと検索

### Task 8: パネルの学びノート

**Files:** Modify `extension/src/Panel.tsx`、`web/src/note/{NoteEditor,useAutosave}.*`、`web/src/memo/MemoPanel.tsx`、`panel.css` / Create `web/src/note/draft.ts` / Test `Panel.test.tsx`、`draft.test.ts`、`e2e/extension.spec.ts`

**Interfaces — Produces:** `saveDraft(videoId, rev, blocks): void`、`takeDraft(videoId, rev): NoteBlock[] | null`（`localStorage`。同期で書ける）

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('書いてすぐ閉じても、次に開くと残っている', async () => { await type('最後の一行'); closeAtOnce(); expect(await reopened()).toContain('最後の一行'); });
test('書きかけのメモも、開き直すと残っている', async () => expect(await reopenedMemo()).toBe('途中のメモ'));
test('保存できたら、下書きは残さない', () => expect(localStorage.length).toBe(0));
test('下書きより新しい保存があれば、上書きせず知らせる', () => expect(screen.getByRole('alert')).toBeInTheDocument());
test('貼った画像に、今の再生時刻が付く', () => expect(block.timeSec).toBe(75));
test('書き込みを押すと、整理ページのその画像が開く', () => expect(opened).toBe(`library.html#video=5&ink=${blockId}`));
test('整理ページでの変更は、書きかけでなければ反映する', () => expect(shownText()).toBe('整理ページで直した文'));
```

- [ ] **Step 2:** 失敗を確認し、実装して成功させる。
- [ ] **Step 3:** 幅360pxで画面の写真を見て、文字の切れや横のはみ出しがないか確かめる。コミットする。

### Task 9: 再生位置と視聴状況

**Files:** Create `extension/src/useWatching.ts` / Modify `extension/src/{Panel,youtubeTab}.*` / Test `useWatching.test.tsx`

**Interfaces — Consumes:** `youtubeTab.read()` に `playing`、`ended` を足す

- [ ] **Step 1: 失敗するテストを書く**

```ts
test('登録済みの動画を再生すると、視聴中になり、5秒ごとに位置を残す', () => expect(patches).toEqual([{ status: 'watching' }, { positionSec: 80 }]));
test('最後まで見ると、視聴済みになり、位置は0に戻る', () => expect(patches.at(-1)).toEqual({ status: 'watched', positionSec: 0 }));
test('広告中と、次の動画へ移る途中の位置は残さない', () => expect(patches).toEqual([]));
test('視聴済みの動画を見直しても、視聴中には戻さない', () => expect(patches).toEqual([{ positionSec: 5 }]));
```

- [ ] **Step 2:** 失敗を確認し、実装して成功させる。コミットする。

### Task 10: 検索

**Files:** Create `web/src/store/search.ts`、`web/src/library/SearchBar.tsx` / Modify `App.tsx`、`VideoList.tsx` / Test `search.test.ts`、`SearchBar.test.tsx`

**Interfaces — Produces:** `searchVideos(db, now, { q, themeId?, status?, tag? }): Promise<SearchHit[]>`

- [ ] **Step 1:** これまでの計画のタスク11にある7つのテストを書く（2文字の語、複数の語、全角と半角、`%` と `_`、画像の説明、期限切れの題名、速さ）。速さだけは本物のChromeで測る。
- [ ] **Step 2:** 失敗を確認する。
- [ ] **Step 3:** 実装する。文字をNFKCと小文字にそろえて部分一致で調べる。入力後250ミリ秒待ち、古い結果で上書きしない。一致したメモを押すと、その場面を開く。
- [ ] **Step 4:** コミットする。**節目3の確認:** 利用者が、YouTubeを見ながらノートを書き、画像を貼り、検索で見つける。

---

## 節目4: 仕上げ

### Task 11: 最終確認と片付け

**Files:** Modify `README.md`、`package.json`、`extension/manifest.json`、設計書 / Create `e2e/acceptance.spec.ts`

- [ ] **Step 1:** 設計書6章の9項目を確かめる。1、3〜8は自動テスト、2は本物の引っ越しの結果、9は本物のChromeでの計測で示す。Ctrl+Vでの貼り付け、広告中の動き、本物のYouTubeでの一連の流れは、利用者の確認も受ける。
- [ ] **Step 2:** READMEを、入れ方、更新のしかた、**「削除」を押さないこと**、控えと戻し方、別のPCへの移し方に書き直す。
- [x] **Step 3: 利用者の承認を得てから（2026-12-28に承認）、** 古いアプリのコード（`server/`、プレイヤー、そのテスト）と `127.0.0.1` の権限を外す。`data/` には触れない。消したコードはGitの履歴に残る。
- [ ] **Step 4:** 全テスト、型の検査、組み立てが成功することを確認し、コミットする。
- [ ] **Step 5:** 新しい目で全体を1回見直してもらい（superpowers:requesting-code-review）、重要な指摘を直す。

> 2026-12-28、`web/src` は `extension/src` へ、`shared` は `extension/src/shared` へ移した。上に書いた場所は、移す前のもの。

## この計画に含めないもの

チャンネル機能、Markdownの書き出し、PC間の同期、ストアでの公開。
