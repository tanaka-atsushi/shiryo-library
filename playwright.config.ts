import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

// テストのファイルごとにアプリとデータを分け、同時に動かす
const PORTS = { organize: 4398, playback: 4399, note: 4396, ink: 4394 };
// アドオンはアプリを使わない
const APPLESS = ['extension', 'library', 'backup', 'acceptance', 'libraryOrganize'];
// 普段のデータには触れず、毎回空の場所を使う
const DATA = process.env.E2E_DATA_DIR ??= mkdtempSync(path.join(tmpdir(), 'ytlib-e2e-'));
process.env.E2E_EXTENSION ??= mkdtempSync(path.join(tmpdir(), 'ytlib-extension-'));

export default defineConfig({
  globalSetup: './e2e/buildExtension.ts',
  testDir: 'e2e',
  workers: 4,
  timeout: 30_000,
  use: { channel: 'chrome', viewport: { width: 1440, height: 900 }, locale: 'ja-JP' },
  projects: [
    ...Object.entries(PORTS).map(([name, port]) => ({ name, testMatch: `${name}.spec.ts`, use: { baseURL: `http://127.0.0.1:${port}` } })),
    // 整理の手順だけは前のテストの内容を引き継ぐ。ほかは1つずつ別のChromeなので、同時に動かせる
    ...APPLESS.map(name => ({ name, testMatch: `${name}.spec.ts`, fullyParallel: name !== 'libraryOrganize' })),
    // 速さは、ほかのテストに邪魔されないよう、最後に単独で測る
    { name: 'speed', testMatch: 'speed.spec.ts', dependencies: [...Object.keys(PORTS), ...APPLESS] },
  ],
  webServer: [
    { command: 'node e2e/fakeYoutube.ts', url: 'http://127.0.0.1:4397/ready' },
    ...Object.entries(PORTS).map(([name, port]) => ({
      command: 'node server/index.ts', url: `http://127.0.0.1:${port}/api/health`,
      env: { PORT: String(port), DATA_DIR: path.join(DATA, name), YOUTUBE_API_KEY: 'test-key', YOUTUBE_API_BASE: 'http://127.0.0.1:4397' },
    })),
  ],
});
