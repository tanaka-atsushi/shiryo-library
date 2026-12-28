import { PictureWindow } from './PictureWindow.tsx';
import { start } from './start.tsx';

const at = new URLSearchParams(location.search);
// すぐに閉じる窓なので、控えはパネルか整理ページに任せる
start(() => <PictureWindow videoId={Number(at.get('video'))} file={at.get('file') ?? ''} nth={Number(at.get('nth'))} close={() => window.close()} />, { backup: false });
