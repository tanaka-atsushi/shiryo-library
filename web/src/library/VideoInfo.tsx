import { whyStay } from '../note/NoteEditor.tsx';
import { GONE, Heading, Properties, Writing, type DetailProps } from './detail.tsx';
import { Thumb } from './VideoList.tsx';

/** 今のタブのまま、動画へ移る */
export type OpenVideo = (youtubeId: string, sec: number) => void;

/** 整理ページの詳細。動画はYouTubeのページで見る */
export function VideoInfo({ openVideo, ...p }: DetailProps & { openVideo: OpenVideo }) {
  const v = p.video;
  /** 整理ページを離れるので、書きかけが消えないときだけ移る */
  async function watch(sec: number) {
    const why = await whyStay(p.leaving);
    if (why) p.onError(new Error(why)); else openVideo(v.youtubeId, sec);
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
