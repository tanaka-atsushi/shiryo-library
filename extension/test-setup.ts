import '@testing-library/jest-dom/vitest';

// jsdomにないdialogの動きを補う
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
}
// jsdomにない、画面どうしの順番待ちを補う。1つずつ動かすだけの簡単なもの
if (!navigator.locks) {
  let last: Promise<unknown> = Promise.resolve();
  const request = (_: string, a: unknown, b?: unknown) => {
    const work = (b ?? a) as (lock: object) => Promise<unknown>;
    const mine = last.then(() => work({}));
    last = mine.catch(() => {});
    return mine;
  };
  Object.defineProperty(navigator, 'locks', { value: { request } });
}
// jsdomにない、文字の位置と大きさの知らせを補う。編集欄（Tiptap）が使う
if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
  const at = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }) as DOMRect;
  Range.prototype.getClientRects = () => [at()] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = at;
  document.elementFromPoint ??= () => null;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
}
