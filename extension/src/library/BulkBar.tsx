import { useState } from 'react';
import type { Theme } from '../shared/types.ts';
import { JoinTheme } from './JoinTheme.tsx';

export function BulkBar(p: {
  count: number; themes: Theme[]; inTheme: boolean;
  onTheme: (id: number) => void; onNewTheme: (name: string) => void; onTags: (tags: string[]) => void; onRemove: () => void; onClear: () => void;
}) {
  const [tag, setTag] = useState('');
  return (
    <section className="bulk" aria-label="選択中の動画">
      <strong>{p.count}本を選択中</strong>
      <JoinTheme label="入れるテーマ" themes={p.themes} onJoin={p.onTheme} onNew={p.onNewTheme} />
      <form className="row" onSubmit={e => { e.preventDefault(); if (tag.trim()) { p.onTags([tag.trim()]); setTag(''); } }}>
        <input aria-label="付けるタグ" placeholder="タグ" maxLength={100} value={tag} onChange={e => setTag(e.target.value)} />
        <button className="second">タグを付ける</button>
      </form>
      {p.inTheme && <button className="second" onClick={p.onRemove}>このテーマから外す</button>}
      <button className="quiet" onClick={p.onClear}>選択を解除</button>
    </section>
  );
}
