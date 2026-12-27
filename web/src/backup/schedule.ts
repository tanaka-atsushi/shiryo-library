const AFTER = 60_000, EVERY = 10 * 60_000;

/** 控えを取る時を決める。最後の変更から1分後。変更が続く間と、失敗した後は10分に1回 */
export function scheduler(run: () => Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined, first = 0, notBefore = 0;
  return {
    changed() {
      const now = Date.now();
      first ||= now;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        first = 0;
        try { await run(); } catch { notBefore = Date.now() + EVERY; }
      }, Math.max(Math.min(now + AFTER, first + EVERY), notBefore) - now);
    },
    stop() { clearTimeout(timer); },
  };
}
