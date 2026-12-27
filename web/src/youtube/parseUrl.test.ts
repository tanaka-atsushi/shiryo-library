import { parseYouTubeUrl } from './parseUrl.ts';

const V = 'dQw4w9WgXcQ', P = 'PLabcdefghijklmnop';
test.each([
  [`https://www.youtube.com/watch?v=${V}`, { kind: 'video', videoId: V }],
  [`https://youtu.be/${V}?t=30`, { kind: 'video', videoId: V }],
  [`https://m.youtube.com/shorts/${V}`, { kind: 'video', videoId: V }],
  [`https://www.youtube.com/live/${V}`, { kind: 'video', videoId: V }],
  [`https://www.youtube.com/embed/${V}`, { kind: 'video', videoId: V }],
  [`https://music.youtube.com/watch?v=${V}`, { kind: 'video', videoId: V }],
  [`  youtube.com/watch?v=${V}  `, { kind: 'video', videoId: V }],
  [`https://www.youtube.com/playlist?list=${P}`, { kind: 'playlist', playlistId: P }],
  [`https://www.youtube.com/watch?v=${V}&list=${P}`, { kind: 'both', videoId: V, playlistId: P }],
  [`https://youtu.be/${V}?list=${P}`, { kind: 'both', videoId: V, playlistId: P }],
  [`https://www.youtube.com/watch?v=${V}&list=RD${V}`, { kind: 'video', videoId: V }],
  [`https://www.youtube.com/watch?v=${V}&list=WL`, { kind: 'video', videoId: V }],
  ['https://www.youtube.com/playlist?list=WL', { kind: 'unsupported', reason: 'private' }],
  ['https://www.youtube.com/playlist?list=LL', { kind: 'unsupported', reason: 'private' }],
  ['https://www.youtube.com/@example', { kind: 'unsupported', reason: 'channel' }],
  ['https://www.youtube.com/channel/UCabc', { kind: 'unsupported', reason: 'channel' }],
  [`https://youtube.com.evil.example/watch?v=${V}`, { kind: 'unsupported', reason: 'invalid' }],
  ['https://www.youtube.com/watch?v=short', { kind: 'unsupported', reason: 'invalid' }],
  ['ただの文字', { kind: 'unsupported', reason: 'invalid' }],
  ['', { kind: 'unsupported', reason: 'invalid' }],
])('%s', (url, want) => expect(parseYouTubeUrl(url)).toEqual(want));
