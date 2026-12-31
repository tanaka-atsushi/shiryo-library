import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCenter, pointerWithin, useSensor, useSensors,
  type Active, type Announcements, type CollisionDetection, type DragEndEvent, type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import type { Found, Hit, ImportResult, Theme, Video, VideoStatus } from './shared/types.ts';
import { reorderWithin } from './shared/order.ts';
import { api } from './api.ts';
import { STATUS, displayName, importSummary, tagsOf } from './format.ts';
import { BulkBar } from './library/BulkBar.tsx';
import { AddUrlDialog, ConfirmDialog, NameDialog } from './library/dialogs.tsx';
import { PlaylistsDialog } from './library/Playlists.tsx';
import { loadPlace, savePlace } from './library/place.ts';
import type { OpenVideo } from './library/openVideo.ts';
import { SearchBar } from './library/SearchBar.tsx';
import { SORTS, loadSort, saveSort, sortVideos, type SortKey } from './library/sort.ts';
import { ThemeNav, besidePointer, gapOf, themeGap, themeOf, type View } from './library/ThemeNav.tsx';
import { VideoInfo } from './library/VideoInfo.tsx';
import { VideoList } from './library/VideoList.tsx';
import { whyStay } from './note/NoteEditor.tsx';
import { SETTINGS } from './youtubeTab.ts';
import { useLibraryChange } from './store/useLibraryChange.ts';

type Open = null | { kind: 'settings' | 'playlists' } | { kind: 'url'; settings?: boolean } | { kind: 'newTheme'; parentId: number | null } | { kind: 'rename' | 'deleteTheme'; theme: Theme }
  | { kind: 'deleteVideo'; video: Video };

// 動画は、テーマの上ならテーマを優先し、それ以外は並べ替え先を探す
const collision: CollisionDetection = args => {
  if (themeOf(args.active)) return themeGap(args);
  const themes = pointerWithin({ ...args, droppableContainers: args.droppableContainers.filter(themeOf) });
  // 親の枠は子も囲むので、子の上なら子を選ぶ
  const child = themes.find(c => themeOf(c.data?.droppableContainer)?.parentId != null);
  if (themes.length) return child ? [child] : themes;
  return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter(c => typeof c.id === 'number') });
};

// 矢印キーの行き先は動画だけにする。左のテーマも候補に入れると、画面の位置しだいでそちらへ飛ぶ
const keyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const all = args.context.droppableContainers;
  const videosOnly = Object.assign(Object.create(all) as typeof all, {
    get: (id: Parameters<typeof all.get>[0]) => all.get(id),
    getEnabled: () => all.getEnabled().filter(c => typeof c.id === 'number'),
  });
  return sortableKeyboardCoordinates(event, { ...args, context: { ...args.context, droppableContainers: videosOnly } });
};

/** 整理ページ。同じタブで動画を見て戻ったときは、見ていた場所から始める */
export function App({ Settings, footer, openVideo, openLink }: {
  Settings: ComponentType<{ onClose: () => void }>;
  /** テーマの欄の一番下に出す */
  footer?: ReactNode;
  openVideo: OpenVideo; openLink: (url: string) => void;
}) {
  const [from] = useState(loadPlace);
  const [hasKey, setHasKey] = useState(true);
  const [themes, setThemes] = useState<Theme[]>([]);
  const [all, setAll] = useState<Video[]>([]);
  const [order, setOrder] = useState<number[]>([]); // 開いているテーマの順番
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState(from.view);
  const [status, setStatus] = useState(from.status);
  const [tag, setTag] = useState(from.tag);
  const [sort, setSort] = useState(loadSort);
  const [selected, setSelected] = useState(from.selected);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [dialog, setDialog] = useState<Open>(() => location.hash === SETTINGS ? { kind: 'settings' } : null);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [dragging, setDragging] = useState<Active | null>(null);
  const [q, setQ] = useState(from.q);
  const [found, setFound] = useState<Found[] | null>(null);
  const leaving = useRef<(() => Promise<boolean>) | null>(null);
  const request = useRef(0);
  const viewNow = useRef(view);
  viewNow.current = view;

  const load = useCallback(async () => {
    const mine = ++request.current;
    // 数が多いと全部を読むのに時間がかかるので、テーマの順番を先に読んで並べる
    const view = viewNow.current; // 保存を待つ間に別の一覧へ移っていても、今の一覧を読む
    const o = typeof view === 'number' ? await api.order(view) : [];
    if (mine !== request.current) return; // 古い応答で新しい表示を上書きしない
    setOrder(o);
    const [t, a] = await Promise.all([api.themes(), api.videos()]);
    if (mine !== request.current) return;
    setThemes(t); setAll(a); setLoaded(true);
  }, []);
  const fail = (e: unknown) => setToast({ text: (e as Error).message, bad: true });
  /** 変更してから読み直す */
  const run = async (action: () => Promise<unknown>, done?: string) => {
    try { await action(); if (done) setToast({ text: done }); } catch (e) { fail(e); }
    await load().catch(fail);
  };
  useEffect(() => { load().catch(fail); }, [view]);
  useEffect(() => { savePlace({ view, status, tag, selected, q }); }, [view, status, tag, selected, q]);
  useLibraryChange(() => { load().catch(fail); });
  const checkKey = () => { api.status().then(s => setHasKey(s.hasKey)).catch(fail); };
  useEffect(checkKey, []);
  useEffect(() => { if (location.hash === SETTINGS) history.replaceState(null, '', location.pathname); }, []); // 読み直したときは出さない
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.bad ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const allTags = useMemo(() => tagsOf(all), [all]);
  const activeTag = allTags.includes(tag) ? tag : '';
  const themed = useMemo(() => {
    const byId = new Map(all.map(v => [v.id, v]));
    return order.flatMap(id => byId.get(id) ?? []);
  }, [all, order]);
  const base = view === 'all' ? all : view === 'none' ? all.filter(v => !v.themeIds.length) : themed;
  const hits = useMemo(() => found && new Map(found.map(f => [f.videoId, f.hit])), [found]);
  const shown = sortVideos(base.filter(v => (!hits || hits.has(v.id)) && (!status || v.status === status) && (!activeTag || v.tags.includes(activeTag))), sort);
  const sortable = sort === 'manual';
  const filtered = !!status || !!activeTag;
  const theme = themes.find(t => t.id === view);
  const current = all.find(v => v.id === selected);
  const themeGone = loaded && typeof view === 'number' && !theme;
  // 表示から外れた動画を、気づかないまま操作しない
  const picked = [...checked].filter(id => shown.some(v => v.id === id));

  const changeView = (v: View) => {
    if (v !== view) { setView(v); setOrder([]); setLoaded(false); } // 同じ一覧なら読み直さないので、消さない
    setStatus(''); setTag(''); setChecked(new Set());
  };
  useEffect(() => { if (themeGone) changeView('all'); }, [themeGone]);
  /** 学びノートを保存し終えてから移る */
  const select = async (id: number) => {
    if (id !== selected && leaving.current && !await leaving.current()) {
      setToast({ text: '学びノートを保存できていないため、動画を切り替えませんでした。ノートの案内を確かめてください', bad: true });
      return false;
    }
    setSelected(id);
    return true;
  };
  /** 検索で見つけた場所を開く。時刻があればその場面を、なければ詳細を出す */
  const openHit = async (id: number, hit: Hit) => {
    if (!await select(id)) return;
    if (hit.timeSec === null) return;
    const why = await whyStay(leaving);
    if (why) fail(new Error(why)); else openVideo(all.find(v => v.id === id)!.youtubeId, hit.timeSec);
  };
  const toggle = (id: number) => setChecked(old => { const s = new Set(old); if (!s.delete(id)) s.add(id); return s; });
  const intoTheme = (id: number, ids: number[]) =>
    run(() => api.bulk(ids, { addThemeId: id }), `${ids.length}本を「${themes.find(t => t.id === id)?.name}」に入れました`);
  const intoNewTheme = (name: string, ids: number[]) => run(async () => {
    const { id } = await api.createTheme(name, null);
    await api.bulk(ids, { addThemeId: id });
  }, `${ids.length}本を「${name}」に入れました`);
  const imported = (r: ImportResult) => { if (!r.stopped) setToast({ text: importSummary(r) }); load().catch(fail); };

  function dropped({ active, over, collisions }: DragEndEvent) {
    setDragging(null);
    if (!over) return;
    const moved = themeOf(active), to = themeOf(over);
    if (moved) {
      const { line, parentId } = gapOf(collisions)!;
      const next = themes.filter(t => t.parentId === parentId && t.id !== moved.id).map(t => t.id);
      next.splice(line === 'into' ? 0 : next.indexOf(to!.id) + (line === 'after' ? 1 : 0), 0, moved.id);
      setThemes(old => {
        const byId = new Map(old.map(t => [t.id, t.id === moved.id ? { ...t, parentId } : t]));
        return reorderWithin(old.map(t => t.id), next).map(id => byId.get(id)!);
      });
      run(() => api.moveTheme(moved.id, parentId, next));
      return;
    }
    const id = active.id as number;
    if (to) { intoTheme(to.id, picked.includes(id) ? picked : [id]); return; }
    if (!sortable || over.id === id) return;
    const ids = shown.map(v => v.id);
    const next = arrayMove(ids, ids.indexOf(id), ids.indexOf(over.id as number));
    const apply = (old: Video[]) => {
      const byId = new Map(old.map(v => [v.id, v]));
      return reorderWithin(old.map(v => v.id), next).map(x => byId.get(x)!);
    };
    if (typeof view === 'number') { setOrder(old => reorderWithin(old, next)); run(() => api.orderTheme(view, next)); }
    else { setAll(apply); run(() => api.orderVideos(next)); }
  }
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: keyboardCoordinates }),
  );
  const place = (id: unknown) => {
    const t = themes.find(x => `theme-${x.id}` === id);
    return t ? `テーマ「${t.name}」` : `${shown.findIndex(v => v.id === id) + 1}番目`;
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `${themeOf(active) ? 'テーマ' : '動画'}を持ち上げました`,
    onDragOver: ({ over }) => over ? `${place(over.id)}に移動中です` : '移動先の外です',
    onDragEnd: ({ over }) => over ? `${place(over.id)}に置きました` : '元の場所に戻しました',
    onDragCancel: () => '移動をやめました',
  };
  const close = () => setDialog(null);
  const dragged = all.find(v => v.id === dragging?.id);
  const draggedName = themeOf(dragging)?.name ?? (dragged && (picked.includes(dragged.id) && picked.length > 1 ? `${picked.length}本の動画` : displayName(dragged)));

  return (
    <DndContext sensors={sensors} collisionDetection={collision} onDragStart={e => setDragging(e.active)}
      accessibility={{ announcements, screenReaderInstructions: { draggable: 'スペースキーで持ち上げ、矢印キーで動かし、もう一度スペースキーで置きます。Escでやめます。' } }}
      onDragCancel={() => setDragging(null)} onDragEnd={dropped}>
      {!hasKey && (
        <p className="banner">APIキーが未設定のため、新しい動画を取り込めません。登録済みの動画の整理はできます。
          <button className="second" onClick={() => setDialog({ kind: 'settings' })}>APIキーを設定する</button></p>
      )}
      <div className="app">
        <ThemeNav themes={themes} view={view} allCount={all.length} noneCount={all.filter(v => !v.themeIds.length).length}
          onView={changeView} onAddUrl={() => setDialog({ kind: 'url' })} onPlaylists={() => setDialog({ kind: 'playlists' })}
          onAddTheme={() => setDialog({ kind: 'newTheme', parentId: null })}
          onSettings={() => setDialog({ kind: 'settings' })} footer={footer} />
        <section className="list" aria-label="動画一覧">
          <div className="tools">
            <h2>{view === 'all' ? 'すべての動画' : view === 'none' ? '未整理' : theme?.name}</h2>
            <SearchBar q={q} videos={all} onQ={setQ} onFound={setFound} onError={fail} />
            {theme && (
              <div className="row links">
                <button className="quiet" onClick={() => setDialog({ kind: 'rename', theme })}>名前を変える</button>
                {theme.parentId === null && (
                  <button className="quiet" onClick={() => setDialog({ kind: 'newTheme', parentId: theme.id })}>下の階層にテーマを作る</button>
                )}
                <button className="quiet" onClick={() => setDialog({ kind: 'deleteTheme', theme })}>テーマを削除</button>
              </div>
            )}
            <div className="row">
              <select aria-label="視聴状況で絞り込む" value={status} onChange={e => setStatus(e.target.value as VideoStatus | '')}>
                <option value="">すべての状況</option>
                {Object.entries(STATUS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
              <select aria-label="タグで絞り込む" value={activeTag} onChange={e => setTag(e.target.value)}>
                <option value="">すべてのタグ</option>
                {allTags.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
              <select aria-label="並べ替え" value={sort} onChange={e => { const key = e.target.value as SortKey; setSort(key); saveSort(key); }}>
                {Object.entries(SORTS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </div>
            {shown.length > 1 && <p className="hint">{sortable
              ? '動画をドラッグすると並べ替えられます。左のテーマへ運ぶと分類できます。'
              : '左のテーマへ運ぶと分類できます。並べ替えを「自分の順番」にすると、ドラッグで順番を変えられます。'}</p>}
          </div>
          {picked.length > 0 && (
            <BulkBar count={picked.length} themes={themes} inTheme={!!theme} onTheme={id => intoTheme(id, picked)} onNewTheme={name => intoNewTheme(name, picked)}
              onTags={tags => run(() => api.bulk(picked, { addTags: tags }), `${picked.length}本にタグを付けました`)}
              onRemove={() => run(() => api.bulk(picked, { removeThemeId: theme!.id }), `${picked.length}本をテーマから外しました`)}
              onClear={() => setChecked(new Set())} />
          )}
          <SortableContext items={shown.map(v => v.id)} strategy={sortable ? verticalListSortingStrategy : () => null}>
            <VideoList key={view} videos={shown} sortable={sortable} selected={selected} checked={checked}
              onSelect={select} onCheck={toggle} hits={hits ?? undefined} onHit={openHit}
              empty={!loaded ? '' : found ? `「${q.trim()}」を含む動画はありません。${view === 'all' && !filtered ? '語を短くするか、変えてください。' : '「すべての動画」を開いて絞り込みを外すと、全体から探せます。'}` : filtered ? '条件に合う動画はありません。視聴状況かタグを変えてください。'
                : view === 'none' ? '未整理の動画はありません。'
                  : view === 'all' ? 'まだ動画がありません。「URLを追加」から登録してください。'
                    : 'まだ動画がありません。「URLを追加」から登録するか、ほかの一覧の動画をこのテーマへドラッグしてください。'} />
          </SortableContext>
        </section>
        {current ? (
          <VideoInfo key={current.id} openVideo={openVideo} openLink={openLink} leaving={leaving} video={current} themes={themes} allTags={allTags}
            onError={fail} onMemos={() => { load().catch(fail); }}
            onPatch={patch => run(() => api.patchVideo(current.id, patch))} onTags={tags => run(() => api.setTags(current.id, tags))}
            onJoinTheme={id => intoTheme(id, [current.id])} onNewTheme={name => intoNewTheme(name, [current.id])}
            onLeaveTheme={id => run(() => api.bulk([current.id], { removeThemeId: id }))}
            onRefresh={() => run(() => api.refreshVideo(current.id))} onDelete={() => setDialog({ kind: 'deleteVideo', video: current })} />
        ) : <main className="detail"><p className="empty">一覧から動画を選ぶと、ここに詳細が出ます。</p></main>}
      </div>
      <DragOverlay dropAnimation={null} modifiers={[besidePointer]}>
        {draggedName && <div className="drag">{draggedName}</div>}
      </DragOverlay>

      {dialog?.kind === 'url' && (
        <AddUrlDialog themes={themes} themeId={theme?.id ?? null} onClose={close} onImported={imported}
          onSettings={() => setDialog({ kind: 'url', settings: true })} />
      )}
      {(dialog?.kind === 'settings' || dialog?.kind === 'url' && dialog.settings) && (
        <Settings onClose={() => { setDialog(dialog.kind === 'url' ? { kind: 'url' } : null); checkKey(); }} />
      )}
      {dialog?.kind === 'playlists' && (
        <PlaylistsDialog themes={themes} themeId={theme?.id ?? null} known={new Set(all.map(v => v.youtubeId))} onClose={close} onImported={imported}
          onSettings={() => setDialog({ kind: 'settings' })} />
      )}
      {dialog?.kind === 'newTheme' && (
        <NameDialog title="テーマを追加" onClose={close} onOk={name => run(() => api.createTheme(name, dialog.parentId))} />
      )}
      {dialog?.kind === 'rename' && (
        <NameDialog title="名前を変える" initial={dialog.theme.name} onClose={close} onOk={name => run(() => api.renameTheme(dialog.theme.id, name))} />
      )}
      {dialog?.kind === 'deleteTheme' && (
        <ConfirmDialog title={`「${dialog.theme.name}」を削除`} message="テーマだけを削除します。中の動画は残ります。" onClose={close}
          onOk={async () => {
            try { await api.deleteTheme(dialog.theme.id); changeView('all'); } catch (e) { fail(e); }
          }} />
      )}
      {dialog?.kind === 'deleteVideo' && (
        <ConfirmDialog title={`「${displayName(dialog.video)}」を削除`}
          message={`この動画と、メモ${dialog.video.memoCount}件、学びノートを削除します。元に戻せません。`} onClose={close}
          onOk={() => run(() => api.deleteVideo(dialog.video.id))} />
      )}
      {toast && <div className="toast" role={toast.bad ? 'alert' : 'status'}>{toast.text}</div>}
    </DndContext>
  );
}
