import { nextTick, reactive } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import { watchMarkdownSessionSource } from './useMarkdownSessionSource';
import type { FileInfo } from '../types/file';

const fileInfo = (overrides: Partial<FileInfo> = {}): FileInfo => ({
  path: '/workspace/readme.md',
  name: 'readme.md',
  extension: 'md',
  size: 10,
  modifiedAt: 1,
  isDirectory: false,
  ...overrides,
});

describe('watchMarkdownSessionSource', () => {
  it('does not replay stale preview text when save only updates file metadata', async () => {
    const state = reactive({
      file: fileInfo(),
      previewSource: 'original text',
    });
    const ensureSession = vi.fn();
    const stop = watchMarkdownSessionSource(
      () => state.file,
      () => state.previewSource,
      ensureSession,
    );
    await nextTick();
    expect(ensureSession).toHaveBeenCalledTimes(1);

    state.file = fileInfo({ size: 13, modifiedAt: 2 });
    await nextTick();

    expect(ensureSession).toHaveBeenCalledTimes(1);
    stop();
  });

  it('synchronizes a newly loaded source and a newly selected file', async () => {
    const state = reactive({
      file: fileInfo(),
      previewSource: 'original text',
    });
    const ensureSession = vi.fn();
    const stop = watchMarkdownSessionSource(
      () => state.file,
      () => state.previewSource,
      ensureSession,
    );
    await nextTick();

    state.previewSource = 'updated text';
    await nextTick();
    state.file = fileInfo({ path: '/workspace/notes.md', name: 'notes.md' });
    state.previewSource = 'notes content';
    await nextTick();

    expect(ensureSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ path: '/workspace/notes.md' }),
      'notes content',
    );
    expect(ensureSession).toHaveBeenCalledTimes(3);
    stop();
  });
});
