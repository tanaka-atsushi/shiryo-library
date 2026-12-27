import { GONE, Heading, Properties, Writing, type DetailProps } from './detail.tsx';
import { Thumb } from './VideoList.tsx';

/** 今のタブのまま、動画へ移る */
export type OpenVideo = (youtubeId: string, sec: number) => void;

/** 整理ページの詳細。動画はYouTubeのページで見る */
export function VideoInfo({ openVideo, ...p }: DetailProps & { openVideo: OpenVideo }) {
  const v = p.video;
  /** 整理ページを離れるので、書きかけが消えないときだけ移る */
  async function watch(sec: number) {
    if (document.querySelector('.memos .editing')) {
      p.onError(new Error('直している途中のメモがあります。保存するかキャンセルしてから、もう一度押してください'));
    } else if (p.leaving.current && !await p.leaving.current()) {
      p.onError(new Error('学びノートを保存できていないため、YouTubeへ移りませんでした。ノートの案内を確かめてください'));
    } else openVideo(v.youtubeId, sec);
  }
  return (
    <main className="detail info-page">
      <div>
        {v.unavailable && (
          <div className="notice"><p>{GONE}</p><button className="second" onClick={p.onRefresh}>再確認</button></div>
        )}
        <div className="intro">
          <Thumb video={v} />
          <div>
            <Heading {...p} />
            <button className="primary" onClick={() => watch(v.positionSec)}>YouTubeで見る</button>
          </div>
        </div>
        <Properties {...p} />
      </div>
      <Writing {...p} getTime={() => null} goTo={watch} onInk={() => {}} />
    </main>
  );
}
