import type { Page } from '@playwright/test';

/** 色を塗った画像を貼り付ける。このPCの本物のクリップボードには触れない */
export const paste = (page: Page, color = '#7fb069') => page.evaluate(async c => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
  const g = canvas.getContext('2d')!;
  g.fillStyle = c; g.fillRect(0, 0, 640, 360);
  g.fillStyle = '#fff'; g.font = '48px sans-serif'; g.fillText('貼り付けた図', 60, 190);
  const blob = await new Promise<Blob>(r => canvas.toBlob(b => r(b!)));
  const data = new DataTransfer();
  data.items.add(new File([blob], 'image.png', { type: 'image/png' }));
  (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}, color);
