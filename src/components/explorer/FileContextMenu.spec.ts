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
  it('offers create-folder only on directories and emits the action', async () => {
    const folderMenu = mount(FileContextMenu, {
      props: { file: { ...file, isDirectory: true }, x: 10, y: 10, canPaste: false },
    });
    const createFolderButton = folderMenu
      .findAll('button')
      .find((button) => button.text().includes('新建文件夹'));
    expect(createFolderButton).toBeDefined();
    await createFolderButton!.trigger('click');
    expect(folderMenu.emitted('createFolder')).toHaveLength(1);

    const fileMenu = mount(FileContextMenu, {
      props: { file, x: 10, y: 10, canPaste: false },
    });
    expect(fileMenu.text()).not.toContain('新建文件夹');
  });

  it('offers common quick-create types for directories and emits the selected extension', async () => {
    const wrapper = mount(FileContextMenu, {
      props: { file: { ...file, isDirectory: true }, x: 10, y: 10, canPaste: false },
    });
    const trigger = wrapper.findAll('button').find((button) => button.text().includes('快速新建'));
    expect(trigger).toBeDefined();
    await trigger!.trigger('click');
    expect(wrapper.text()).toContain('Excel 工作簿');
    const markdown = wrapper
      .findAll('button')
      .find((button) => button.text().includes('Markdown 文件'));
    await markdown!.trigger('click');
    expect(wrapper.emitted('quickCreate')).toEqual([['md']]);
  });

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
