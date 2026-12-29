// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { Window } from 'happy-dom';
import { afterEach, describe, expect, it } from 'vitest';
import {
  isMacMetaShortcut,
  matchTyporaShortcut,
  handleSelectAllShortcut,
  selectAllEditorContents,
} from './typoraShortcuts';

const keyboardEvent = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);

const runtime = new Window();
runInNewContext(readFileSync('public/vditor/dist/js/lute/lute.min.js', 'utf8'), runtime);
const lute = (runtime as unknown as { Lute: typeof Lute }).Lute.New();

const createEditor = () => {
  const editor = document.createElement('pre');
  editor.innerHTML = lute.Md2VditorIRDOM(
    'body `inline`\n\n~~~js\nother\n~~~\n\n~~~js\nfirst\n\nlast\n~~~',
  );
  document.body.append(editor);
  return editor;
};

const setRange = (start: Node, offset: number, end = start, endOffset = offset) => {
  const range = document.createRange();
  range.setStart(start, offset);
  range.setEnd(end, endOffset);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
};

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

describe('typora shortcuts', () => {
  it('matches macOS shortcuts from the pressed Meta modifier', () => {
    const event = keyboardEvent({ code: 'KeyB', key: 'b', metaKey: true });

    expect(isMacMetaShortcut(event)).toBe(true);
    expect(matchTyporaShortcut(event)?.action).toBe('bold');
  });

  it('matches Windows shortcuts from the pressed Control modifier', () => {
    const event = keyboardEvent({ code: 'KeyB', key: 'b', ctrlKey: true });

    expect(isMacMetaShortcut(event)).toBe(false);
    expect(matchTyporaShortcut(event)?.action).toBe('bold');
  });

  it.each([
    { label: 'Windows Ctrl+A', ctrlKey: true },
    { label: 'macOS Command+A', metaKey: true },
  ])('limits $label to the active code block even on repeat', async ({ label, ...keys }) => {
    const editor = createEditor();
    const code = editor.querySelectorAll('.vditor-ir__marker--pre > code')[1];
    setRange(code.firstChild!, 2);
    for (let i = 0; i < 2; i++) {
      const event = keyboardEvent({ code: 'KeyA', key: 'a', cancelable: true, ...keys });
      expect(handleSelectAllShortcut(event, editor)).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      await Promise.resolve();
      expect(window.getSelection()?.toString()).toBe('first\n\nlast\n');
      expect(window.getSelection()?.getRangeAt(0).commonAncestorContainer).toBe(code);
    }
  });

  it.each(['paragraph', 'inline code', 'across blocks'])(
    'selects the document for %s',
    async (area) => {
      const editor = createEditor();
      const codes = editor.querySelectorAll('.vditor-ir__marker--pre > code');
      if (area === 'across blocks') setRange(codes[0].firstChild!, 1, codes[1].firstChild!, 2);
      else setRange(editor.querySelector(area === 'paragraph' ? 'p' : 'p code')!.firstChild!, 1);
      handleSelectAllShortcut(keyboardEvent({ key: 'a', metaKey: true }), editor);
      await Promise.resolve();
      expect(window.getSelection()?.toString()).toBe(editor.textContent);
    },
  );

  it('leaves other shortcuts untouched', () => {
    const editor = createEditor();
    const event = keyboardEvent({ key: 'a', ctrlKey: true, shiftKey: true, cancelable: true });
    expect(handleSelectAllShortcut(event, editor)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it('selects all rendered editor contents', () => {
    const editor = document.createElement('div');
    editor.innerHTML = '<p>first</p><p>second</p>';
    document.body.append(editor);

    expect(selectAllEditorContents(editor)).toBe(true);
    expect(window.getSelection()?.toString()).toBe('firstsecond');
  });
});
