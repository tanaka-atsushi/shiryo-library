import { displayName } from '../format.ts';
import { whyStay } from '../note/NoteEditor.tsx';
import { GONE, Properties, Writing, type DetailProps } from './detail.tsx';
import type { OpenVideo } from './openVideo.ts';
import { Thumb } from './VideoList.tsx';

/** 整理ページの詳細。動画はYouTubeのページで見る */
export function VideoInfo({ openVideo, ...p }: DetailProps & { openVideo: OpenVideo }) {
  const v = p.video;
  /** 整理ページを離れるので、書きかけが消えないときだけ移る */
  async function watch(sec: number) {
    const why = await whyStay(p.leaving);
    if (why) p.onError(new Error(why)); else openVideo(v.youtubeId, sec);
  }
  return (
    <main className="detail">
      <div>
        {v.unavailable && (
          <div className="notice"><p>{GONE}</p><button className="second" onClick={p.onRefresh}>再確認</button></div>
        )}
        <div className="intro">
          <Thumb video={v} />
          <div>
            <h2>{displayName(v)}</h2>
            {v.meta && <p className="meta">{v.meta.channelTitle}</p>}
            <div className="row">
              <button className="primary" onClick={() => watch(v.positionSec)}>YouTubeで見る</button>
              <button className="quiet danger-text" onClick={p.onDelete}>この動画を削除</button>
            </div>
          </div>
        </div>
        <Properties {...p} />
      </div>
      <Writing {...p} goTo={watch} />
    </main>
  );
}
