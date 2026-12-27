import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { JSONContent } from '@tiptap/core';
import { api } from '../extension/src/api.ts';
import { formatTime } from '../extension/src/format.ts';
import { RichEditor } from './RichEditor.tsx';
import '../extension/src/styles.css';
import './trial.css';

// 画像はこのページの中だけに置く。本物の保存場所は使わない
const images = new Map<string, Blob>();
api.image = async file => images.get(file)!;
api.uploadImage = async image => { const file = crypto.randomUUID(); images.set(file, image); return { file }; };

const text = (t: string, ...marks: object[]) => ({ type: 'text', text: t, marks }) as JSONContent;
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const li = (...content: JSONContent[]): JSONContent => ({ type: 'listItem', content: [p(...content)] });

/** 見本の画像。ボウリングのレーンの簡単な絵 */
async function sample(): Promise<string> {
  const c = new OffscreenCanvas(960, 540), g = c.getContext('2d')!;
  g.fillStyle = '#2b3947'; g.fillRect(0, 0, 960, 540);
  g.fillStyle = '#d9ae74'; g.beginPath(); g.moveTo(420, 90); g.lineTo(540, 90); g.lineTo(800, 540); g.lineTo(160, 540); g.fill();
  g.strokeStyle = '#b98b50'; g.lineWidth = 2;
  for (let i = 1; i < 10; i++) { g.beginPath(); g.moveTo(420 + 12 * i, 90); g.lineTo(160 + 64 * i, 540); g.stroke(); }
  g.fillStyle = '#fff';
  for (const [x, y] of [[480, 112], [462, 100], [498, 100], [444, 90], [480, 90], [516, 90]] as const) { g.beginPath(); g.ellipse(x, y, 6, 15, 0, 0, 7); g.fill(); }
  g.fillStyle = '#1c3f94'; g.beginPath(); g.arc(610, 440, 44, 0, 7); g.fill();
  return (await api.uploadImage(await c.convertToBlob())).file;
}

function Trial({ first }: { first: JSONContent }) {
  const [narrow, setNarrow] = useState(false);
  const [said, setSaid] = useState('');
  return (
    <main className="trial">
      <header>
        <h1>学びノートの試作</h1>
        <p>ここで書いた内容は保存されず、ページを読み直すと最初に戻ります。本物のノートには触れません。</p>
        <div className="row" role="group" aria-label="幅">
          <button aria-pressed={!narrow} onClick={() => setNarrow(false)}>整理ページの幅</button>
          <button aria-pressed={narrow} onClick={() => setNarrow(true)}>横のパネルの幅</button>
        </div>
      </header>
      <section className={narrow ? 'narrow' : ''}>
        <RichEditor first={first} getTime={() => 135} goTo={s => setSaid(`本物では、動画が ${formatTime(s)} に移ります`)}
          openLink={url => setSaid(`本物では、${url} を開きます`)} />
      </section>
      <p role="status" className="said">{said}</p>
    </main>
  );
}

const file = await sample();
const ink = [
  { tool: 'pen', color: '#e0263c', width: 6, points: [[635, 455], [622, 380], [600, 300], [560, 210], [512, 130]] },
  { tool: 'pen', color: '#e0263c', width: 6, points: [[540, 150], [512, 130], [508, 164]] },
];
createRoot(document.getElementById('root')!).render(<Trial first={{ type: 'doc', content: [
  { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: '投げる前の姿勢' }] },
  { type: 'bulletList', content: [li(text('脇を締める', { type: 'bold' }), { type: 'text', text: 'と、球の道筋が安定する' }), li({ type: 'text', text: '目線は床の印に合わせる' })] },
  { type: 'picture', attrs: { file, ratio: 540 / 960, timeSec: 83, caption: '球の通り道（見本の絵）', ink } },
  p({ type: 'text', text: '参考: ' }, text('ボウリングの説明', { type: 'link', attrs: { href: 'https://ja.wikipedia.org/wiki/ボウリング' } })),
] }} />);
