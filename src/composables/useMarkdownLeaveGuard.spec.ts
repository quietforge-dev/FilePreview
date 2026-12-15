import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { writeMarkdownFile } from '../api/file';
import { useMarkdownEditorStore } from '../stores/markdownEditor';
import { useMarkdownLeaveGuard } from './useMarkdownLeaveGuard';

const confirm = vi.hoisted(() => vi.fn());
vi.mock('element-plus', () => ({
  ElMessageBox: { confirm },
  ElMessage: { error: vi.fn(), warning: vi.fn() },
}));
vi.mock('../api/file', () => ({ writeMarkdownFile: vi.fn() }));
vi.mock('../services/preview/PreviewManager', () => ({ previewManager: {} }));
const path = '/project/a.md';
const file = { path, name: 'a.md', extension: 'md', size: 1, modifiedAt: null, isDirectory: false };
beforeEach(() => {
  setActivePinia(createPinia());
  vi.resetAllMocks();
  vi.mocked(writeMarkdownFile).mockResolvedValue(file);
  const editor = useMarkdownEditorStore();
  editor.ensureSession(file, 'original');
  editor.updateSource(path, 'draft');
});

describe('Markdown leave confirmation', () => {
  it('does not prompt for unchanged files', async () => {
    useMarkdownEditorStore().updateSource(path, 'original');
    expect(await useMarkdownLeaveGuard(vi.fn())([path])).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(writeMarkdownFile).not.toHaveBeenCalled();
  });
  it('captures the final instant editor input before prompting and only writes on approval', async () => {
    const editor = useMarkdownEditorStore();
    editor.discardChanges(path);
    const leave = useMarkdownLeaveGuard(() => editor.updateSource(path, 'final'));
    confirm.mockResolvedValue('confirm');
    const decision = leave([path, path]);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(writeMarkdownFile).not.toHaveBeenCalled();
    expect(await decision).toBe(true);
    expect(writeMarkdownFile).toHaveBeenCalledExactlyOnceWith(path, 'final');
  });
  it.each(['cancel', 'close'])('handles dialog action %s without writing', async (action) => {
    confirm.mockRejectedValue(action);
    const discard = action === 'cancel';
    expect(await useMarkdownLeaveGuard(vi.fn())([path])).toBe(discard);
    expect(useMarkdownEditorStore().sessions[path]).toMatchObject({
      dirty: !discard,
      source: discard ? 'original' : 'draft',
    });
    expect(writeMarkdownFile).not.toHaveBeenCalled();
  });
  it('keeps the draft and conflict warning if the write fails', async () => {
    const editor = useMarkdownEditorStore();
    editor.markExternalChanged(path);
    confirm.mockResolvedValue('confirm');
    vi.mocked(writeMarkdownFile).mockRejectedValue(new Error('read only'));
    expect(await useMarkdownLeaveGuard(vi.fn())([path])).toBe(false);
    expect(editor.sessions[path]).toMatchObject({
      dirty: true,
      source: 'draft',
      externalChanged: true,
      saveError: 'read only',
    });
  });
});
