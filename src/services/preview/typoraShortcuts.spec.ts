// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { isMacMetaShortcut, matchTyporaShortcut, selectAllEditorContents } from './typoraShortcuts';

const keyboardEvent = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);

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

  it('selects all rendered editor contents', () => {
    const editor = document.createElement('div');
    editor.innerHTML = '<p>first</p><p>second</p>';
    document.body.append(editor);

    expect(selectAllEditorContents(editor)).toBe(true);
    expect(window.getSelection()?.toString()).toBe('firstsecond');
  });
});
