/** Chromeの起動時、入れた直後と更新時、そして1日1回runを動かす。サービスワーカーが目を覚ますたびに呼ぶ */
export async function keepDaily(name: string, run: () => unknown) {
  // 目を覚ました理由の知らせを逃さないよう、待つ処理より先に受け取り始める
  chrome.runtime.onStartup.addListener(() => { run(); });
  chrome.runtime.onInstalled.addListener(() => { run(); });
  chrome.alarms.onAlarm.addListener(a => { if (a.name === name) run(); });
  if (!await chrome.alarms.get(name)) await chrome.alarms.create(name, { periodInMinutes: 24 * 60 });
}
