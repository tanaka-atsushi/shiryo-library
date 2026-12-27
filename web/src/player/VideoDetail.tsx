import { useEffect, useRef, useState } from 'react';
import { GONE, Heading, Properties, Writing, type DetailProps } from '../library/detail.tsx';
import { Thumb } from '../library/VideoList.tsx';
import { Controls } from './Controls.tsx';
import { Player, type PlayerHandle, type PlayerProblem } from './Player.tsx';
import { useFullscreen } from './useFullscreen.ts';
import { usePlayback } from './usePlayback.ts';

const PROBLEMS: Record<PlayerProblem, string> = {
  blocked: 'この動画は、投稿者の設定によりアプリ内で再生できません。',
  gone: GONE,
  offline: 'プレイヤーを読み込めませんでした。ネット接続を確かめてください。',
  other: 'この動画を再生できませんでした。',
};

export function VideoDetail(p: DetailProps) {
  const v = p.video;
  const player = useRef<PlayerHandle>(null);
  const [failed, setFailed] = useState<PlayerProblem | null>(null);
  const problem = v.unavailable ? 'gone' : v.meta?.embeddable === false ? 'blocked' : failed;
  const { stop, ...playback } = usePlayback(v, player, p.onSaved, p.onError);
  const stage = useRef<HTMLDivElement>(null);
  const fullscreen = useFullscreen(stage, p.onError);
  useEffect(() => { if (problem) fullscreen.exit(); }, [problem]); // 案内は全画面の外に出る
  /** その場面へ移る。アプリ内で再生できなければ、YouTubeをその位置で開く */
  function goTo(sec: number) {
    if (problem || !player.current) window.open(`https://www.youtube.com/watch?v=${v.youtubeId}&t=${sec}s`, '_blank', 'noopener');
    else { player.current.seek(sec); stage.current?.scrollIntoView?.({ block: 'nearest' }); }
  }
  const getTime = () => problem ? null : player.current?.getTime() ?? v.positionSec;
  const onYouTube = <a href={`https://www.youtube.com/watch?v=${v.youtubeId}`} target="_blank" rel="noopener">YouTubeで開く</a>;
  return (
    <main className="detail">
      <div>
        <div className="stage" ref={stage} data-bar={fullscreen.bar ? 'on' : 'off'} onMouseMove={fullscreen.onMouseMove}>
          {problem ? <Thumb video={v} /> : <>
            <Player ref={player} youtubeId={v.youtubeId} startSec={v.positionSec} {...playback}
              onError={x => { stop(); setFailed(x); }} />
            <Controls player={player} full={fullscreen.full} onFull={fullscreen.toggle} />
          </>}
        </div>
        {problem && (
          <div className="notice">
            <p>{PROBLEMS[problem]}</p>
            {problem === 'gone' && <button className="second" onClick={() => { setFailed(null); p.onRefresh(); }}>再確認</button>}
            {(problem === 'offline' || problem === 'other') && <button className="second" onClick={() => setFailed(null)}>もう一度読み込む</button>}
            {onYouTube}
          </div>
        )}
        <Heading {...p}>{!problem && onYouTube}</Heading>
        <Properties {...p} />
      </div>
      <Writing {...p} getTime={getTime} goTo={goTo} onInk={() => player.current?.pause()}>
        <button className="second" onClick={() => p.onWide(!p.wide)}>{p.wide ? '一覧に戻る' : '広げて書く'}</button>
      </Writing>
    </main>
  );
}
