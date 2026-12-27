/** 画像を読み込み、縦横の比（高さ÷幅）を返す。画像として開けなければ失敗する */
export const picture = {
  async ratio(file: Blob): Promise<number> {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img.naturalHeight / img.naturalWidth;
    } finally {
      URL.revokeObjectURL(url);
    }
  },
};
