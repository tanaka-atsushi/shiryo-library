import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

const PORT = 4398;
// 普段のデータには触れず、毎回空の場所を使う
const DATA_DIR = process.env.E2E_DATA_DIR ??= mkdtempSync(path.join(tmpdir(), 'ytlib-e2e-'));

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 30_000,
  use: { baseURL: `http://localhost:${PORT}`, channel: 'msedge', viewport: { width: 1440, height: 900 }, locale: 'ja-JP' },
  webServer: [
    { command: 'node e2e/fakeYoutube.ts', url: 'http://127.0.0.1:4397/ready' },
    {
      command: 'node server/index.ts', url: `http://localhost:${PORT}/api/health`,
      env: { PORT: String(PORT), DATA_DIR, YOUTUBE_API_KEY: 'test-key', YOUTUBE_API_BASE: 'http://127.0.0.1:4397' },
    },
  ],
});
