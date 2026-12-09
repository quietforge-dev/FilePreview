// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import FileContextMenu from './FileContextMenu.vue';
import type { FileInfo } from '../../types/file';

const file: FileInfo = {
  name: 'notes.md',
  path: '/workspace/notes.md',
  extension: 'md',
  size: 12,
  modifiedAt: null,
  isDirectory: false,
};

describe('FileContextMenu', () => {
  it('offers rename for files and emits the rename action', async () => {
    const wrapper = mount(FileContextMenu, {
      props: { file, x: 10, y: 10, canPaste: false },
    });

    const renameButton = wrapper
      .findAll('button')
      .find((button) => button.text().includes('重命名'));
    expect(renameButton).toBeDefined();
    await renameButton!.trigger('click');
    expect(wrapper.emitted('rename')).toHaveLength(1);
  });

  it('offers rename for folders too', () => {
    const wrapper = mount(FileContextMenu, {
      props: { file: { ...file, isDirectory: true }, x: 10, y: 10, canPaste: false },
    });

    expect(wrapper.text()).toContain('重命名');
  });

  it('offers copy name for files and emits the copy-name action', async () => {
    const wrapper = mount(FileContextMenu, {
      props: { file, x: 10, y: 10, canPaste: false },
    });

    const copyNameButton = wrapper
      .findAll('button')
      .find((button) => button.text().includes('复制名称'));
    expect(copyNameButton).toBeDefined();
    await copyNameButton!.trigger('click');
    expect(wrapper.emitted('copyName')).toHaveLength(1);
  });

  it('hides rename for the workspace root', () => {
    const wrapper = mount(FileContextMenu, {
      props: {
        file: { ...file, isDirectory: true },
        x: 10,
        y: 10,
        canPaste: false,
        canRename: false,
      },
    });

    expect(wrapper.text()).not.toContain('重命名');
  });
});
