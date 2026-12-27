import { GONE, Heading, Properties, Writing, type DetailProps } from './detail.tsx';
import { Thumb } from './VideoList.tsx';

/** resumeなら、開いているタブの今の位置を動かさない */
export type OpenVideo = (youtubeId: string, sec: number, resume?: boolean) => void;

/** 整理ページの詳細。動画はYouTubeのページで見る */
export function VideoInfo({ openVideo, ...p }: DetailProps & { openVideo: OpenVideo }) {
  const v = p.video;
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
            <button className="primary" onClick={() => openVideo(v.youtubeId, v.positionSec, true)}>YouTubeで見る</button>
          </div>
        </div>
        <Properties {...p} />
      </div>
      <Writing {...p} getTime={() => null} goTo={sec => openVideo(v.youtubeId, sec)} onInk={() => {}} />
    </main>
  );
}
