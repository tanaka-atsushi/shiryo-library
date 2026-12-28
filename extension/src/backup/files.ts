import { ApiError } from '../errors.ts';

export const FOLDER = '資料ライブラリの控え';
const REASONS: Record<string, string> = {
  FILE_NO_SPACE: 'パソコンの空き容量を確かめてください',
  FILE_ACCESS_DENIED: 'ダウンロード先のフォルダに書き込めるか確かめてください',
  USER_CANCELED: '保存が取り消されました。Chromeのダウンロードの設定で「ダウンロード前に各ファイルの保存場所を確認する」をオフにしてください',
};

/** 書いたファイルの、Chromeの記録の番号と、入っているフォルダ */
export type Written = { id: number; dir: string };

/** Chromeのダウンロード先にある控えのフォルダへ書き、書き終わるまで待つ。同じ名前なら上書きする */
export async function saveFile(name: string, blob: Blob): Promise<Written> {
  const url = URL.createObjectURL(blob);
  try {
    const id = await chrome.downloads.download({ url, filename: `${FOLDER}/${name}`, conflictAction: 'overwrite', saveAs: false });
    let dir = '';
    const error = await new Promise<string | null>((ok, no) => {
      const look = async () => {
        const [item] = await chrome.downloads.search({ id });
        if (item?.state === 'in_progress') return;
        chrome.downloads.onChanged.removeListener(check);
        dir = item?.filename.replace(/[^\\/]*$/, '') ?? '';
        ok(item?.state === 'complete' ? null : item?.error ?? '');
      };
      const check = () => { look().catch(no); };
      chrome.downloads.onChanged.addListener(check);
      check(); // 聞き始める前に終わっているかもしれない
    });
    if (error !== null) throw new ApiError('backup', `控えを保存できませんでした。${REASONS[error] ?? 'ダウンロード先のフォルダを確かめてください'}`);
    return { id, dir };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** ファイルは残し、Chromeのダウンロードの一覧からだけ外す */
export const forget = (id: number) => chrome.downloads.erase({ id });

/** なくなった知らせは、普段は0.01秒ほどで来るが、パソコンが忙しいと0.5秒を超える */
const NOTICE = 3000;
/** 前に書いたファイルが、なくなっているか。一覧から消されていて分からないときも、なくなったとみなす */
export async function isGone(id: number): Promise<boolean> {
  // searchは調べ始めるだけで、答えを待たない（10秒以内に続けて聞くと調べないが、次の控えで気づける）。なくなっていれば、後から知らせが来る
  let hear!: (c: chrome.downloads.Change) => void, timer: ReturnType<typeof setTimeout> | undefined;
  const heard = new Promise<boolean>(ok => {
    hear = c => { if (c.id === id && c.exists?.current === false) ok(true); };
    chrome.downloads.onChanged.addListener(hear);
  });
  try {
    if (!(await chrome.downloads.search({ id }))[0]?.exists) return true;
    return await Promise.race([heard, new Promise<boolean>(ok => { timer = setTimeout(() => ok(false), NOTICE); })]);
  } finally {
    clearTimeout(timer);
    chrome.downloads.onChanged.removeListener(hear);
  }
}

/** ダウンロードの表示を抑える。Chrome全体の設定なので、書く間だけ使い、必ず戻す */
export async function quietly<T>(work: () => Promise<T>): Promise<T> {
  await chrome.downloads.setUiOptions({ enabled: false });
  try { return await work(); } finally { await showDownloads(); }
}
export const showDownloads = () => chrome.downloads.setUiOptions({ enabled: true });
