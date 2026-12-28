import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

const FEATURES = ['extension', 'library', 'backup', 'acceptance', 'editor', 'timeline', 'libraryOrganize'];
process.env.E2E_EXTENSION ??= mkdtempSync(path.join(tmpdir(), 'ytlib-extension-'));

export default defineConfig({
  globalSetup: './e2e/buildExtension.ts',
  testDir: 'e2e',
  workers: 4,
  timeout: 30_000,
  projects: [
    // 整理の手順だけは前のテストの内容を引き継ぐ。ほかは1つずつ別のChromeなので、同時に動かせる
    ...FEATURES.map(name => ({ name, testMatch: `${name}.spec.ts`, fullyParallel: name !== 'libraryOrganize' })),
    // 速さは、ほかのテストに邪魔されないよう、最後に単独で測る
    { name: 'speed', testMatch: 'speed.spec.ts', dependencies: FEATURES },
  ],
  webServer: { command: 'node e2e/fakeYoutube.ts', url: 'http://127.0.0.1:4397/ready' },
});
