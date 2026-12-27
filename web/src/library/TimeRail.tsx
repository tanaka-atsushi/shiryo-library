type Props = { durationSec: number | null; positionSec: number; marks: number[] };

/** 時間の帯。どこまで見たかと、メモの位置を示す */
export function TimeRail({ durationSec, positionSec, marks }: Props) {
  const at = (sec: number) => `${durationSec ? Math.min(100, sec / durationSec * 100) : 0}%`;
  return (
    <span className="rail" aria-hidden="true">
      <i data-testid="progress" style={{ width: at(positionSec) }} />
      {durationSec !== null && marks.map((m, i) => <u key={i} data-testid="mark" style={{ left: at(m) }} />)}
    </span>
  );
}
