import { defineStore } from 'pinia';
import { recordBrowsedFile } from '../api/history';
import { previewManager } from '../services/preview/PreviewManager';
import { renderMarkdownDocument } from '../services/preview/MarkdownRenderer';
import type { FileInfo, PreviewContent } from '../types/file';
import { useHistoryStore } from './history';

const releasePreviewContent = (content: PreviewContent | null) => {
  if (content?.kind === 'image') URL.revokeObjectURL(content.url);
  if (content?.kind === 'markdown') {
    content.objectUrls.forEach((url) => URL.revokeObjectURL(url));
  }
};

export const usePreviewStore = defineStore('preview', {
  state: () => ({
    file: null as FileInfo | null,
    content: null as PreviewContent | null,
    loading: false,
    error: '',
    renderVersion: 0,
  }),
  actions: {
    async preview(file: FileInfo) {
      const version = ++this.renderVersion;
      releasePreviewContent(this.content);
      this.file = file;
      this.content = null;
      this.loading = true;
      this.error = '';
      try {
        try {
          await recordBrowsedFile(file.path);
          await useHistoryStore().loadFiles();
        } catch {
          // 浏览记录失败不应阻止当前文件的正常预览。
        }
        const content = await previewManager.render(file);
        if (version !== this.renderVersion) {
          releasePreviewContent(content);
          return;
        }
        this.content = content;
      } catch (error) {
        if (version === this.renderVersion) {
          this.error = error instanceof Error ? error.message : String(error);
        }
      } finally {
        if (version === this.renderVersion) this.loading = false;
      }
    },
    clear() {
      this.renderVersion += 1;
      releasePreviewContent(this.content);
      this.file = null;
      this.content = null;
      this.loading = false;
      this.error = '';
    },
    async renderMarkdownSource(source: string) {
      if (this.content?.kind !== 'markdown' || !this.file) return;
      const version = ++this.renderVersion;
      const previousContent = this.content;
      const filePath = this.file.path;
      const document = await renderMarkdownDocument(source, filePath);
      if (version !== this.renderVersion || this.file?.path !== filePath) {
        document.objectUrls.forEach((url) => URL.revokeObjectURL(url));
        return;
      }
      releasePreviewContent(previousContent);
      this.content = {
        kind: 'markdown',
        source,
        ...document,
      };
    },
    renderTextSource(source: string) {
      if (this.content?.kind !== 'text') return;
      this.content = { ...this.content, content: source };
    },
    updateFileMetadata(file: FileInfo) {
      if (this.file?.path === file.path) this.file = file;
    },
    movePath(oldPath: string, newFile: FileInfo) {
      if (!this.file) return;
      const normalized = oldPath.toLowerCase();
      const current = this.file.path.toLowerCase();
      if (
        current !== normalized &&
        !current.startsWith(`${normalized}\\`) &&
        !current.startsWith(`${normalized}/`)
      )
        return;
      this.file = {
        ...this.file,
        path: `${newFile.path}${this.file.path.slice(oldPath.length)}`,
        name: current === normalized ? newFile.name : this.file.name,
        extension: current === normalized ? newFile.extension : this.file.extension,
      };
    },
  },
});
