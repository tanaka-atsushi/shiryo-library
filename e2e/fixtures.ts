import { test as base, expect } from '@playwright/test';

/** 模擬のプレイヤー。押すと再生と停止を切り替え、10倍の速さで進む */
const FAKE_API = `
window.YT = { Player: class {
  constructor(el, o) {
    this.e = o.events; this.t = o.playerVars.start || 0; this.state = -1;
    this.box = document.createElement('button');
    this.box.dataset.testid = 'fake-player';
    this.box.style.cssText = 'width:100%;height:100%;background:#223;color:#fff';
    this.box.onclick = () => this.state === 1 ? this.pauseVideo() : this.playVideo();
    el.replaceWith(this.box); this.draw();
    this.timer = setInterval(() => { if (this.state === 1) { this.t += 1; this.draw(); if (this.t >= 600) this.set(0); } }, 100);
    this.v = 40; this.m = false; this.c = {};
    setTimeout(() => { this.e.onReady({}); this.e.onApiChange({}); }, 20);
  }
  draw() { this.box.textContent = '模擬 ' + this.t; }
  set(s) { this.state = s; this.e.onStateChange({ data: s }); }
  playVideo() { this.set(1); } pauseVideo() { this.set(2); }
  seekTo(t) { this.t = t; this.draw(); } getCurrentTime() { return this.t; } getDuration() { return 600; }
  getPlaybackRate() { return this.r || 1; } setPlaybackRate(r) { this.r = r; }
  getVolume() { return this.v; } setVolume(v) { this.v = v; } isMuted() { return this.m; } mute() { this.m = true; } unMute() { this.m = false; }
  getOption() { return [{ languageCode: 'en', displayName: '英語', kind: '', is_translateable: true }]; }
  setOption(m, o, v) { this.box.dataset.caption = v.translationLanguage ? 'ja' : v.languageCode || ''; }
  destroy() { clearInterval(this.timer); this.box.remove(); }
} };
window.onYouTubeIframeAPIReady();`;

/** 本物のYouTubeを含め、外部へは一切つながない */
export const test = base.extend<{ sealed: void }>({
  sealed: [async ({ context }, use) => {
    await context.route(u => !['localhost', '127.0.0.1'].includes(u.hostname), r =>
      r.request().url() === 'https://www.youtube.com/iframe_api'
        ? r.fulfill({ contentType: 'text/javascript', body: FAKE_API }) : r.abort());
    await use();
  }, { auto: true }],
});
export { expect };
