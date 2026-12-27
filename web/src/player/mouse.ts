/**
 * プレイヤーにマウスの動きを届けるかどうかを、マウスの位置で切り替える。
 * YouTubeの操作部分は、映像のどこでもマウスが動けば出て、停止中は出たまま残る。
 * 規約により映像に部品は重ねられないので、届ける場所を操作部分のある下と右上に絞る。
 */
const BOTTOM = 120, TOP = 60, RIGHT = 260; // 操作部分がある範囲（px）
const EVERY = 500, SLOWEST = 1000, GLANCE = 40;
const SEEK = 1500; // 押してからこの間に再生状態が動けば、位置を動かしたとみなす

export function watchMouse(box: HTMLElement, toggle: () => void) {
  let mode: 'free' | 'playing' | 'paused' = 'free'; // freeは再生前、広告中、見終わった後
  let opened = false, held = false, inside = false, pressedAt = -SEEK, wait = EVERY;
  let last = { x: -1, y: -1, w: 0, h: 0 };
  let timer: ReturnType<typeof setTimeout>;

  const read = (e: MouseEvent) => {
    const r = box.getBoundingClientRect();
    last = { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
  };
  const onControls = () => last.y >= 0
    && (last.y > last.h - Math.min(BOTTOM, last.h * 0.4) || (last.y < TOP && last.x > last.w - RIGHT));

  function set(on: boolean) {
    clearTimeout(timer);
    box.dataset.mouse = on ? 'on' : 'off';
    box.dataset.open = String(opened);
    if (on && mode === 'playing' && !opened && !held) timer = setTimeout(glance, wait);
  }
  /** 届けている間はマウスの位置が分からないので、一瞬だけこちらで受け取って確かめる */
  function glance() {
    box.dataset.mouse = 'off';
    wait = Math.min(wait * 2, SLOWEST);
    timer = setTimeout(() => set(true), GLANCE);
  }
  const decide = () => set(mode === 'free' || opened || held || (mode === 'playing' && onControls()));

  const move = (e: MouseEvent) => { if (box.dataset.mouse === 'on' && mode !== 'playing') return; read(e); wait = EVERY; decide(); };
  const focused = () => {
    const el = document.activeElement;
    return el instanceof HTMLIFrameElement && box.contains(el) ? el : null;
  };
  /** 中で何かを押すと、こちらのページは選択を失う。設定などを開いたかもしれないので、離れるまで届け続ける */
  const blurred = () => setTimeout(() => {
    if (!focused()) return;
    inside = true;
    if (mode !== 'playing') return;
    held = true;
    pressedAt = Date.now();
    decide();
  });
  const enter = () => { inside = true; };
  const leave = () => { opened = held = inside = false; last.y = -1; decide(); };
  const click = (e: MouseEvent) => {
    if (e.target !== box || box.dataset.mouse === 'on') return; // プレイヤーの中で押したもの
    read(e);
    if (!(mode === 'playing' && onControls())) toggle();
  };
  /** 映像の中で押した後は、離れた知らせ（mouseleave）が来ないことがある */
  const outside = (e: MouseEvent) => { if (inside && !box.contains(e.target as Node)) leave(); };
  box.addEventListener('mouseenter', enter);
  document.addEventListener('mousemove', outside);
  box.addEventListener('mousemove', move);
  box.addEventListener('mouseleave', leave);
  box.addEventListener('click', click);
  window.addEventListener('blur', blurred);
  decide();
  return {
    /** YouTubeの再生状態の番号を伝える */
    state(data: number) {
      if (mode !== 'playing' || Date.now() - pressedAt < SEEK) { // タイムバーを押した
        held = false;
        focused()?.blur(); // 次に押したことも分かるように、選択をこちらへ戻す
      }
      if (data === 3) return; // 読み込み待ち
      mode = data === 1 ? 'playing' : data === 2 ? 'paused' : 'free';
      decide();
    },
    /** 次にマウスが離れるまで、どこでも届ける */
    open(on: boolean) { opened = on; decide(); },
    isOpen: () => opened,
    dispose() {
      clearTimeout(timer);
      box.removeEventListener('mouseenter', enter);
      document.removeEventListener('mousemove', outside);
      box.removeEventListener('mousemove', move);
      box.removeEventListener('mouseleave', leave);
      box.removeEventListener('click', click);
      window.removeEventListener('blur', blurred);
    },
  };
}
