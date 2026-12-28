type Choice = { name: string; css: string };
export const FONTS: Record<string, Choice> = {
  mincho: { name: '明朝', css: '"BIZ UDPMincho","Yu Mincho",serif' },
  textbook: { name: '教科書体', css: '"UD Digi Kyokasho N-R","UD Digi Kyokasho NP-R","BIZ UDPMincho",serif' },
  mono: { name: '等幅', css: 'Consolas,"BIZ UDGothic",monospace' },
};
export const SIZES: Record<string, Choice> = {
  small: { name: '小', css: '.8em' }, large: { name: '大', css: '1.35em' }, huge: { name: '特大', css: '1.9em' },
};
const HUES = ['赤', 'オレンジ', '黄', '緑', '水色', '青', '紫', 'ピンク'];
const tones = (tone: string, colors: string) => colors.split(' ').map((c, i) => [`#${c}`, tone + HUES[i]] as const);
/** 文字と背景の両方で使う色。8色ずつ並べる */
export const PALETTE: Record<string, string> = Object.fromEntries([
  ...['黒', '濃い灰', '灰', '明るい灰', 'うすい灰', 'さらにうすい灰', '白に近い灰', '白'].map((n, i) => [`#${'000000 444444 666666 999999 cccccc eeeeee f3f3f3 ffffff'.split(' ')[i]}`, n] as const),
  ...tones('あざやかな', 'ff0000 ff9900 ffff00 00ff00 00ffff 0000ff 9900ff ff00ff'),
  ...tones('うすい', 'f4cccc fce5cd fff2cc d9ead3 d0e0e3 cfe2f3 d9d2e9 ead1dc'),
  ...tones('中くらいの', 'cc0000 e69138 f1c232 6aa84f 45818e 3d85c6 674ea7 a64d79'),
  ...tones('濃い', '990000 b45f06 bf9000 38761d 134f5c 0b5394 351c75 741b47'),
]);
export type LookAttrs = { font: string | null; size: string | null; color: string | null; back: string | null };
/** 書体・大きさ・色のそれぞれで選べるもの */
export const LOOKS: Record<keyof LookAttrs, Record<string, unknown>> = { font: FONTS, size: SIZES, color: PALETTE, back: PALETTE };
export const isLook = (name: keyof LookAttrs, v: unknown): v is string => typeof v === 'string' && Object.hasOwn(LOOKS[name], v);
export const SIDES = ['center', 'right'];
/** 字下げの段の上限 */
export const MAX_INDENT = 8;
export const isWeb = (url: string) => /^https?:\/\//i.test(url);
