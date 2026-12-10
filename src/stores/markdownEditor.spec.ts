import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import type { FileInfo } from '../types/file';
import { useMarkdownEditorStore } from './markdownEditor';

const markdownFile: FileInfo = {
  path: '/workspace/readme.md',
  name: 'readme.md',
  extension: 'md',
  size: 0,
  modifiedAt: null,
  isDirectory: false,
};

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('markdown editor store', () => {
  it('opens a new Markdown session in preview mode', () => {
    const editor = useMarkdownEditorStore();

    editor.ensureSession(markdownFile, '# Hello');

    expect(editor.sessions[markdownFile.path].mode).toBe('preview');
  });

  it('preserves the selected mode when an existing session is synchronized', () => {
    const editor = useMarkdownEditorStore();
    editor.ensureSession(markdownFile, '# Hello');
    editor.setMode(markdownFile.path, 'instant');

    editor.ensureSession({ ...markdownFile, size: 7 }, '# Hello');

    expect(editor.sessions[markdownFile.path].mode).toBe('instant');
  });
});
