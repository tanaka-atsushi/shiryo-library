let channel: BroadcastChannel | undefined;
const open = () => channel ??= new BroadcastChannel('library-changes');

/** 開いているほかの画面へ、保存した内容が変わったと知らせる */
export const announce = () => open().postMessage(null);

/** ほかの画面での変更を受け取る。戻り値を呼ぶとやめる */
export function onLibraryChange(fn: () => void): () => void {
  const heard = () => fn();
  open().addEventListener('message', heard);
  return () => open().removeEventListener('message', heard);
}
