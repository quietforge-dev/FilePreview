import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileInfo } from '../types/file';
import { writeTextFile } from '../api/file';
import { useMarkdownEditorStore } from './markdownEditor';

vi.mock('../api/file', () => ({ writeTextFile: vi.fn() }));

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
  vi.resetAllMocks();
  vi.mocked(writeTextFile).mockResolvedValue(markdownFile);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('markdown editor store', () => {
  it('opens a TXT session that can be edited and saved', async () => {
    const editor = useMarkdownEditorStore();
    const textFile = {
      ...markdownFile,
      path: '/workspace/readme.txt',
      name: 'readme.txt',
      extension: 'txt',
    };

    editor.ensureSession(textFile, 'Hello');
    editor.setMode(textFile.path, 'edit');
    editor.updateSource(textFile.path, 'Changed');
    await editor.save(textFile.path);

    expect(writeTextFile).toHaveBeenCalledExactlyOnceWith(textFile.path, 'Changed');
    expect(editor.sessions[textFile.path].dirty).toBe(false);
  });

  it('opens a new Markdown session in preview mode', () => {
    const editor = useMarkdownEditorStore();

    editor.ensureSession(markdownFile, '# Hello');

    expect(editor.sessions[markdownFile.path].mode).toBe('preview');
  });

  it.each(['instant', 'edit', 'split'] as const)(
    'only saves %s drafts explicitly',
    async (mode) => {
      vi.useFakeTimers();
      const editor = useMarkdownEditorStore();
      editor.ensureSession(markdownFile, '# Hello');
      editor.setMode(markdownFile.path, mode);
      editor.updateSource(markdownFile.path, '# Changed');

      await vi.advanceTimersByTimeAsync(10000);
      editor.setMode(markdownFile.path, 'preview');

      expect(editor.sessions[markdownFile.path].dirty).toBe(true);
      expect(writeTextFile).not.toHaveBeenCalled();
      await editor.save(markdownFile.path);
      expect(writeTextFile).toHaveBeenCalledExactlyOnceWith(markdownFile.path, '# Changed');
      expect(editor.sessions[markdownFile.path].dirty).toBe(false);
    },
  );

  it('does not automatically write edits made during a manual save', async () => {
    const editor = useMarkdownEditorStore();
    const { path } = markdownFile;
    editor.ensureSession(markdownFile, 'A');
    editor.updateSource(path, 'B');
    const saving = editor.save(path);
    editor.updateSource(path, 'C');
    await saving;
    expect(writeTextFile).toHaveBeenCalledExactlyOnceWith(path, 'B');
    expect(editor.sessions[path]).toMatchObject({ savedSource: 'B', source: 'C', dirty: true });
  });

  it('preserves the selected mode when an existing session is synchronized', () => {
    const editor = useMarkdownEditorStore();
    editor.ensureSession(markdownFile, '# Hello');
    editor.setMode(markdownFile.path, 'instant');

    editor.ensureSession({ ...markdownFile, size: 7 }, '# Hello');

    expect(editor.sessions[markdownFile.path].mode).toBe('instant');
  });
});
