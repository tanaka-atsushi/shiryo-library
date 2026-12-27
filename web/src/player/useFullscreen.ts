import { useEffect, useRef, useState, type RefObject } from 'react';

const GLANCE = 3000; // 全画面にした直後に、操作バーを見せておく時間
const EDGE = 80; // 画面の下から、操作バーを出す範囲（px）

/** 映像と操作バーをまとめて全画面にする。バーは映像に重ねず、下にマウスがある間だけ場所を空けて出す */
export function useFullscreen(stage: RefObject<HTMLDivElement | null>, onError: (e: Error) => void) {
  const [full, setFull] = useState(false);
  const [bar, setBar] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const changed = () => {
      const on = !!stage.current && document.fullscreenElement === stage.current;
      clearTimeout(timer.current);
      setFull(on);
      setBar(on);
      if (on) timer.current = setTimeout(() => setBar(false), GLANCE);
    };
    document.addEventListener('fullscreenchange', changed);
    return () => { clearTimeout(timer.current); document.removeEventListener('fullscreenchange', changed); };
  }, []);

  const exit = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  return {
    full, bar, exit,
    toggle: () => {
      if (full) exit();
      else stage.current!.requestFullscreen().catch(() => onError(new Error('全画面にできませんでした')));
    },
    onMouseMove: (e: { clientY: number; buttons: number }) => {
      if (!full || e.buttons) return; // つまみを引いている間は変えない
      const height = stage.current!.querySelector<HTMLElement>('.controls')?.offsetHeight ?? 0;
      const near = e.clientY > innerHeight - Math.max(EDGE, bar ? height + EDGE / 2 : 0);
      if (near) clearTimeout(timer.current);
      else if (e.clientY < 0) return;
      setBar(near);
    },
  };
}
