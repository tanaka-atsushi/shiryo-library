# 資料ライブラリ

資料になるYouTube動画を、自分のテーマで整理するPC用アプリです。データはこのPCの中だけに保存します。

今できること（節目B）: 動画とプレイリストの登録、テーマ、タグ、並べ替え、絞り込み、アプリ内再生、時刻メモ。学びノートと検索は、このあと追加します。

## APIキーの準備（最初に1回）

動画の題名などを読み取るために、無料のAPIキーを使います。画面の名称は変わることがあります。

1. [Google Cloud](https://console.cloud.google.com/)にログインし、新しいプロジェクトを作る
2. 「APIとサービス」の「ライブラリ」で「YouTube Data API v3」を探し、「有効にする」を押す
3. 「APIとサービス」の「認証情報」で「認証情報を作成」から「APIキー」を選ぶ
4. 作ったキーの設定で「APIの制限」を「YouTube Data API v3」だけにする
5. このフォルダの `.env.example` を `.env` という名前でコピーし、`YOUTUBE_API_KEY=` の後ろにキーを貼って保存する

キーは人に見せないでください。`.env` はGitの記録に入りません。

## 起動と終了

Node.js 24以上が必要です。

```powershell
npm install
npm run build
npm start
```

ブラウザで <http://localhost:4317> を開きます。終了するときは、起動した画面で `Ctrl + C` を押します。2回目からは `npm start` だけで起動できます。`.env` を変えたときは起動し直してください。

## データ

`data/library.db` に保存します。YouTubeから読み取った題名などは、規約に合わせて30日以内に更新し、更新できなければ消します。自分で付けた名前、テーマ、タグ、メモは消えません。

## 開発

`npm run dev`（開発用の起動）、`npm test`、`npm run typecheck`、`npm run e2e`（Microsoft Edgeを使用。模擬のYouTubeで動きます）
