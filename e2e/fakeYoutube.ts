import { createServer } from 'node:http';

// 通しのテスト用の、模擬のYouTube Data API
const PORT = 4397;
const id = (n: number) => String(n).padStart(11, 'v');
const thumb = (n: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="hsl(${n * 47 % 360} 45% 40%)"/></svg>`)}`;

createServer((req, res) => {
  const url = new URL(req.url!, `http://127.0.0.1:${PORT}`);
  const send = (body: unknown) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
  if (req.headers.authorization !== 'Bearer fake-token' && url.pathname !== '/ready') { res.statusCode = 401; return send({}); }
  if (url.pathname === '/videos') {
    const ids = url.searchParams.get('id')!.split(',');
    // 13番は非公開、14番は埋め込み禁止の動画として扱う
    return send({ items: ids.filter(x => x !== id(13)).map(x => {
      const n = Number(x.replace(/v/g, ''));
      return { id: x, status: { embeddable: n !== 14 }, contentDetails: { duration: 'PT10M' }, snippet: {
        title: `動画その${n}`, channelTitle: '見本チャンネル', publishedAt: '2026-01-01T00:00:00Z', thumbnails: { medium: { url: thumb(n) } } } };
    }) });
  }
  if (url.pathname === '/playlists') {
    return send({ items: ['統計の講義', '音楽理論', '長い名前のプレイリスト。2行になっても、本数や公開の範囲が読めるかを確かめる'].map((title, n) => ({
      id: `PL${n}`, contentDetails: { itemCount: n * 60 }, status: { privacyStatus: ['private', 'unlisted', 'public'][n] },
      snippet: { title, channelTitle: '見本チャンネル', ...(n && { thumbnails: { medium: { url: thumb(n) } } }) },
    })) });
  }
  if (url.pathname === '/playlistItems') {
    const from = Number(url.searchParams.get('pageToken') ?? 1);
    const items = Array.from({ length: Math.min(50, 121 - from) }, (_, i) => ({ contentDetails: { videoId: id(from + i) } }));
    return send({ items, nextPageToken: from + 50 <= 120 ? String(from + 50) : undefined });
  }
  send({});
}).listen(PORT, '127.0.0.1');
