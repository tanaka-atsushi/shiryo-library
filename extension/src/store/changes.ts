const NAME = 'library-changes';
let channel: BroadcastChannel | undefined, count = 0;
function open() {
  if (!channel) {
    channel = new BroadcastChannel(NAME);
    channel.addEventListener('message', () => { count++; });
  }
  return channel;
}
/** この画面かほかの画面で、保存した内容が変わるたびに増える数。前に読んだものを、まだ使えるか確かめる */
export const changeCount = () => { open(); return count; };

/** 開いているほかの画面へ、保存した内容が変わったと知らせる */
export function announce() {
  count++;
  open().postMessage(null);
}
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
