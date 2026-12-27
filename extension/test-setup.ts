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
