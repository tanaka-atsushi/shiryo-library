import { PictureWindow } from './PictureWindow.tsx';
import { start } from './start.tsx';

const at = new URLSearchParams(location.search);
start(() => <PictureWindow videoId={Number(at.get('video'))} file={at.get('file') ?? ''} nth={Number(at.get('nth'))} close={() => window.close()} />);
