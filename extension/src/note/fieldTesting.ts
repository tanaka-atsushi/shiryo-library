import type { Editor } from '@tiptap/core';
import { act, screen } from '@testing-library/react';
import { textDoc } from '../testing.ts';

/** テストで、学びノートの編集欄を扱う */
export const field = () => screen.getByLabelText('ノートの文章');
export const editor = () => (field() as unknown as { editor: Editor }).editor;
/** 編集欄に見えている文字。行は改行で分ける */
export const written = () => editor().getText({ blockSeparator: '\n' });
/** 中身を、この文字に書き換える */
export const type = (text: string) => act(() => { editor().commands.setContent(textDoc(text)); });
/** カーソルを置き、書いている状態にする */
export const cursorAt = (pos: number) => act(() => { field().focus(); editor().commands.setTextSelection(pos); });
