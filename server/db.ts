import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA_1 = `
CREATE TABLE videos (
  id INTEGER PRIMARY KEY, youtube_id TEXT NOT NULL UNIQUE, source_url TEXT NOT NULL, custom_name TEXT,
  status TEXT NOT NULL DEFAULT 'unwatched' CHECK (status IN ('unwatched','watching','watched')),
  position_sec REAL NOT NULL DEFAULT 0, unavailable INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
-- YouTubeから得た情報。30日を超えて持たないため、自分のデータとは別の表にする
CREATE TABLE video_meta (
  video_id INTEGER PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
  title TEXT NOT NULL, thumbnail_url TEXT NOT NULL, duration_sec INTEGER, published_at TEXT NOT NULL,
  channel_title TEXT NOT NULL, embeddable INTEGER NOT NULL, fetched_at TEXT NOT NULL
);
CREATE TABLE themes (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL,
  parent_id INTEGER REFERENCES themes(id) ON DELETE SET NULL, position INTEGER NOT NULL
);
CREATE TABLE theme_videos (
  theme_id INTEGER NOT NULL REFERENCES themes(id) ON DELETE CASCADE,
  video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, PRIMARY KEY (theme_id, video_id)
);
CREATE INDEX theme_videos_video ON theme_videos(video_id);
CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE video_tags (
  video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE, PRIMARY KEY (video_id, tag_id)
);
CREATE TABLE memos (
  id INTEGER PRIMARY KEY, video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  time_sec INTEGER, body TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX memos_video ON memos(video_id, time_sec);
CREATE TABLE notes (
  video_id INTEGER PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
  rev INTEGER NOT NULL, blocks TEXT NOT NULL, updated_at TEXT NOT NULL
);`;

// 全体の順番。小さいほど上に出す。これまでの「登録の新しい順」を引き継ぐ
const SCHEMA_2 = `
ALTER TABLE videos ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
UPDATE videos SET position = -id;`;

/** 追加だけを行う。公開後の項目は書き換えない */
export const MIGRATIONS = [SCHEMA_1, SCHEMA_2];

export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('SAVEPOINT tx');
  try {
    const result = fn();
    db.exec('RELEASE tx');
    return result;
  } catch (e) {
    db.exec('ROLLBACK TO tx; RELEASE tx');
    throw e;
  }
}

export function openDb(file: string, migrations: string[] = MIGRATIONS): DatabaseSync {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA foreign_keys = ON');
    const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (version > migrations.length) throw new Error('このデータは、アプリの新しい版で作られています');
    if (version > 0 && version < migrations.length) backup(db, file, version);
    if (version < migrations.length) {
      transaction(db, () => {
        for (const sql of migrations.slice(version)) db.exec(sql);
        db.exec(`PRAGMA user_version = ${migrations.length}`);
      });
    }
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}

function backup(db: DatabaseSync, file: string, version: number) {
  const dir = path.join(path.dirname(file), 'backups');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  db.prepare('VACUUM INTO ?').run(path.join(dir, `library-v${version}-${stamp}.db`));
}
