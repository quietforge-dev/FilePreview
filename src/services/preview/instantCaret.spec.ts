// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { revealInstantCaret } from './instantCaret';

const rect = (top: number, height: number) => new DOMRect(0, top, 0, height);
const setup = (top: number) => {
  const root = document.createElement('pre');
  root.innerHTML = '<p>text</p>';
  root.contentEditable = 'true';
  document.body.append(root);
  root.focus();
  window.getSelection()!.collapse(root.firstChild!.firstChild!, 2);
  root.scrollTop = 100;
  vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(rect(50, 300));
  const range = window.getSelection()!.getRangeAt(0);
  vi.spyOn(range, 'getBoundingClientRect').mockReturnValue(rect(top, 20));
  return root;
};
afterEach(() => {
  document.body.replaceChildren();
  window.getSelection()?.removeAllRanges();
});

describe('instant editor caret visibility', () => {
  it.each([340, 2300])(
    'reveals a clipped or pasted line at %i without jumping to the document end',
    (top) => {
      const root = setup(top);
      revealInstantCaret(root);
      const bottom = top + 20 - (root.scrollTop - 100);
      expect(bottom).toBeLessThan(350);
      expect(bottom).toBeGreaterThan(280);
    },
  );
  it('uses the empty paragraph when the collapsed caret has no rectangle', () => {
    const root = setup(0);
    const p = root.firstElementChild!;
    p.innerHTML = '<br>';
    window.getSelection()!.collapse(p, 0);
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue(rect(346, 24));
    revealInstantCaret(root);
    expect(root.scrollTop).toBeGreaterThan(120);
  });
  it('measures a neighboring character on a code line without moving the selection', () => {
    const root = setup(0);
    const range = window.getSelection()!.getRangeAt(0);
    vi.mocked(range.getBoundingClientRect).mockReturnValue(rect(0, 0));
    const probe = range.cloneRange();
    vi.spyOn(range, 'cloneRange').mockReturnValue(probe);
    vi.spyOn(probe, 'getBoundingClientRect').mockReturnValue(rect(360, 20));
    revealInstantCaret(root);
    expect(root.scrollTop).toBeGreaterThan(130);
    expect(range.collapsed).toBe(true);
    expect(range.startOffset).toBe(2);
  });
  it('does not scroll an already visible caret', () => {
    const root = setup(170);
    revealInstantCaret(root);
    expect(root.scrollTop).toBe(100);
  });
  it('does not follow a selection or a blurred editor', () => {
    const root = setup(520);
    const range = window.getSelection()!.getRangeAt(0);
    range.setEnd(range.startContainer, 4);
    revealInstantCaret(root);
    expect(root.scrollTop).toBe(100);
    range.collapse(false);
    root.blur();
    revealInstantCaret(root);
    expect(root.scrollTop).toBe(100);
  });
});
