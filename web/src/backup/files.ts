import { ApiError } from '../errors.ts';

export const FOLDER = '資料ライブラリの控え';
const REASONS: Record<string, string> = {
  FILE_NO_SPACE: 'パソコンの空き容量を確かめてください',
  FILE_ACCESS_DENIED: 'ダウンロード先のフォルダに書き込めるか確かめてください',
  USER_CANCELED: '保存が取り消されました。Chromeのダウンロードの設定で「ダウンロード前に各ファイルの保存場所を確認する」をオフにしてください',
};

/** Chromeのダウンロード先にある控えのフォルダへ書き、書き終わるまで待つ。同じ名前なら上書きする */
export async function saveFile(name: string, blob: Blob): Promise<void> {
  const url = URL.createObjectURL(blob);
  try {
    const id = await chrome.downloads.download({ url, filename: `${FOLDER}/${name}`, conflictAction: 'overwrite', saveAs: false });
    const error = await new Promise<string | null>((ok, no) => {
      const look = async () => {
        const [item] = await chrome.downloads.search({ id });
        if (item?.state === 'in_progress') return;
        chrome.downloads.onChanged.removeListener(check);
        ok(item?.state === 'complete' ? null : item?.error ?? '');
      };
      const check = () => { look().catch(no); };
      chrome.downloads.onChanged.addListener(check);
      check(); // 聞き始める前に終わっているかもしれない
    });
    if (error !== null) throw new ApiError('backup', `控えを保存できませんでした。${REASONS[error] ?? 'ダウンロード先のフォルダを確かめてください'}`);
    await chrome.downloads.erase({ id }); // ファイルは残し、Chromeのダウンロードの一覧からだけ外す
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** ダウンロードの表示を抑える。Chrome全体の設定なので、書く間だけ使い、必ず戻す */
export async function quietly<T>(work: () => Promise<T>): Promise<T> {
  await chrome.downloads.setUiOptions({ enabled: false });
  try { return await work(); } finally { await showDownloads(); }
}
export const showDownloads = () => chrome.downloads.setUiOptions({ enabled: true });
