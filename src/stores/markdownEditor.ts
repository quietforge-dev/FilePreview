import { defineStore } from 'pinia';
import { writeMarkdownFile } from '../api/file';
import type { FileInfo } from '../types/file';

export type MarkdownEditorMode = 'preview' | 'edit' | 'split' | 'instant';

export interface MarkdownEditorSession {
  file: FileInfo;
  source: string;
  savedSource: string;
  editorRevision: number;
  mode: MarkdownEditorMode;
  dirty: boolean;
  saving: boolean;
  externalChanged: boolean;
  saveError: string | null;
}

export const useMarkdownEditorStore = defineStore('markdownEditor', {
  state: () => ({
    sessions: {} as Record<string, MarkdownEditorSession>,
  }),
  actions: {
    ensureSession(file: FileInfo, source: string) {
      const session = this.sessions[file.path];
      if (!session) {
        this.sessions[file.path] = {
          file,
          source,
          savedSource: source,
          editorRevision: 0,
          mode: 'preview',
          dirty: false,
          saving: false,
          externalChanged: false,
          saveError: null,
        };
        return;
      }
      session.file = file;
      if (!session.dirty && !session.saving && session.source !== source) {
        session.source = source;
        session.savedSource = source;
        session.editorRevision += 1;
        session.externalChanged = false;
      }
    },
    updateSource(path: string, source: string) {
      const session = this.sessions[path];
      if (!session) return;
      session.source = source;
      session.dirty = source !== session.savedSource;
      session.saveError = null;
    },
    setMode(path: string, mode: MarkdownEditorMode) {
      const session = this.sessions[path];
      if (session) session.mode = mode;
    },
    markExternalChanged(path: string) {
      const session = this.sessions[path];
      if (session?.dirty) session.externalChanged = true;
    },
    clearExternalChanged(path: string) {
      const session = this.sessions[path];
      if (session) session.externalChanged = false;
    },
    discardChanges(path: string) {
      const session = this.sessions[path];
      if (!session) return;
      if (session.source !== session.savedSource) session.editorRevision += 1;
      session.source = session.savedSource;
      session.dirty = false;
      session.externalChanged = false;
      session.saveError = null;
    },
    remove(path: string) {
      delete this.sessions[path];
    },
    movePath(oldPath: string, newFile: FileInfo) {
      const normalized = oldPath.toLowerCase();
      Object.entries(this.sessions).forEach(([path, session]) => {
        const current = path.toLowerCase();
        if (
          current !== normalized &&
          !current.startsWith(`${normalized}\\`) &&
          !current.startsWith(`${normalized}/`)
        )
          return;
        delete this.sessions[path];
        const nextPath = `${newFile.path}${path.slice(oldPath.length)}`;
        session.file = {
          ...session.file,
          path: nextPath,
          name: current === normalized ? newFile.name : session.file.name,
          extension: current === normalized ? newFile.extension : session.file.extension,
        };
        this.sessions[nextPath] = session;
      });
    },
    clear() {
      this.sessions = {};
    },
    async save(path: string, overwrite = false): Promise<FileInfo | null> {
      const session = this.sessions[path];
      if (!session || session.saving) return null;
      if (!session.dirty) return session.file;
      if (session.externalChanged && !overwrite) throw new Error('文件已在外部修改，请先处理冲突');

      // 只写入按下保存时的内容，等待写入期间的新输入仍是草稿。
      const source = session.source;
      session.saving = true;
      session.saveError = null;
      try {
        const saved = await writeMarkdownFile(path, source);
        session.file = saved;
        session.savedSource = source;
        session.dirty = session.source !== source;
        session.externalChanged = false;
        return saved;
      } catch (error) {
        session.saveError = error instanceof Error ? error.message : String(error);
        throw error;
      } finally {
        session.saving = false;
      }
    },
  },
});
