import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDb } from './db.ts';

let dir: string;
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'ytlib-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const MIGRATIONS = ['CREATE TABLE a(x)', 'CREATE TABLE b(x)'];

test('版を上げる前に控えを作り、中身を引き継ぐ', () => {
  const file = path.join(dir, 'library.db');
  const old = openDb(file, MIGRATIONS.slice(0, 1));
  old.exec('INSERT INTO a VALUES (7)'); old.close();
  const db = openDb(file, MIGRATIONS);
  expect(db.prepare('SELECT x FROM a').get()).toEqual({ x: 7 });
  expect(db.prepare('SELECT count(*) n FROM b').get()).toEqual({ n: 0 });
  db.close();
  expect(readdirSync(path.join(dir, 'backups'))).toHaveLength(1);
});
test('新規作成や同じ版では控えを作らない', () => {
  const file = path.join(dir, 'library.db');
  openDb(file).close(); openDb(file).close();
  expect(readdirSync(dir)).not.toContain('backups');
});
test('変更に失敗したら元の版のまま残す', () => {
  const file = path.join(dir, 'library.db');
  openDb(file, MIGRATIONS.slice(0, 1)).close();
  expect(() => openDb(file, [MIGRATIONS[0], 'CREATE TABLE c(x); 壊れたSQL'])).toThrow();
  const db = openDb(file, MIGRATIONS.slice(0, 1));
  expect(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='c'").get()).toEqual({ n: 0 });
  db.close();
});
test('新しい版で作られたデータは開かない', () => {
  const file = path.join(dir, 'library.db');
  openDb(file, MIGRATIONS).close();
  expect(() => openDb(file, MIGRATIONS.slice(0, 1))).toThrow('新しい版');
});
