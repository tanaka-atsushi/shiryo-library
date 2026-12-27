const NAME = 'library-changes';
let channel: BroadcastChannel | undefined;
const open = () => channel ??= new BroadcastChannel(NAME);

const inside = new Set<() => void>();

/** 開いているほかの画面へ、保存した内容が変わったと知らせる */
export function announce() {
  open().postMessage(null);
  inside.forEach(fn => fn());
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
/** この画面での変更も、ほかの画面での変更も受け取る */
export function onAnyChange(fn: () => void): () => void {
  inside.add(fn);
  const stop = onLibraryChange(fn);
  return () => { inside.delete(fn); stop(); };
}
