const NAME = 'library-changes';
let channel: BroadcastChannel | undefined;
const open = () => channel ??= new BroadcastChannel(NAME);

/** 開いているほかの画面へ、保存した内容が変わったと知らせる */
export const announce = () => open().postMessage(null);
/** この画面にも知らせる。画面の操作によらない変更（裏での取り直しなど）に使う */
export function announceToAll() {
  const other = new BroadcastChannel(NAME);
  other.postMessage(null);
  other.close();
}

/** ほかの画面での変更を受け取る。戻り値を呼ぶとやめる */
export function onLibraryChange(fn: () => void): () => void {
  const heard = () => fn();
  open().addEventListener('message', heard);
  return () => open().removeEventListener('message', heard);
}
