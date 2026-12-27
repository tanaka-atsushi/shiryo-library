export type ParsedUrl =
  | { kind: 'video'; videoId: string }
  | { kind: 'playlist'; playlistId: string }
  | { kind: 'both'; videoId: string; playlistId: string }
  | { kind: 'unsupported'; reason: 'channel' | 'private' | 'invalid' };

const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'www.youtube-nocookie.com']);
const invalid: ParsedUrl = { kind: 'unsupported', reason: 'invalid' };

export function parseYouTubeUrl(input: string): ParsedUrl {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return invalid;
  }
  const parts = url.pathname.split('/').filter(Boolean);
  let videoId: string | null | undefined;
  if (url.hostname === 'youtu.be') videoId = parts[0];
  else if (!HOSTS.has(url.hostname)) return invalid;
  else if (parts[0] === 'watch') videoId = url.searchParams.get('v');
  else if (['shorts', 'live', 'embed'].includes(parts[0])) videoId = parts[1];
  else if (parts[0]?.startsWith('@') || ['channel', 'c', 'user'].includes(parts[0])) {
    return { kind: 'unsupported', reason: 'channel' };
  }
  if (!videoId || !/^[\w-]{11}$/.test(videoId)) videoId = null;

  const list = url.searchParams.get('list') ?? '';
  const personal = ['WL', 'LL', 'HL', 'LM'].includes(list);
  // RDで始まるものは自動ミックスで、APIでは読めない
  const playlistId = /^[\w-]{10,}$/.test(list) && !list.startsWith('RD') ? list : null;
  if (videoId && playlistId) return { kind: 'both', videoId, playlistId };
  if (videoId) return { kind: 'video', videoId };
  if (playlistId) return { kind: 'playlist', playlistId };
  return personal ? { kind: 'unsupported', reason: 'private' } : invalid;
}
