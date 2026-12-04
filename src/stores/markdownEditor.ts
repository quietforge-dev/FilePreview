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

const AUTOSAVE_DEBOUNCE_MS = 1_000;
const AUTOSAVE_MAX_WAIT_MS = 5_000;
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingSince = new Map<string, number>();
const activeSaves = new Map<string, Promise<FileInfo | null>>();

const clearScheduledSave = (path: string) => {
  const timer = saveTimers.get(path);
  if (timer) clearTimeout(timer);
  saveTimers.delete(path);
  pendingSince.delete(path);
};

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
          mode: 'instant',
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
      if (session.dirty && !session.externalChanged) this.scheduleSave(path);
      else if (!session.dirty) clearScheduledSave(path);
    },
    setMode(path: string, mode: MarkdownEditorMode) {
      const session = this.sessions[path];
      if (session) session.mode = mode;
    },
    markExternalChanged(path: string) {
      const session = this.sessions[path];
      if (session?.dirty) session.externalChanged = true;
      clearScheduledSave(path);
    },
    clearExternalChanged(path: string) {
      const session = this.sessions[path];
      if (session) session.externalChanged = false;
      if (session?.dirty) this.scheduleSave(path);
    },
    discardChanges(path: string) {
      const session = this.sessions[path];
      if (!session) return;
      if (session.source !== session.savedSource) session.editorRevision += 1;
      session.source = session.savedSource;
      session.dirty = false;
      session.externalChanged = false;
      session.saveError = null;
      clearScheduledSave(path);
    },
    remove(path: string) {
      clearScheduledSave(path);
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
        clearScheduledSave(path);
        const nextPath = `${newFile.path}${path.slice(oldPath.length)}`;
        session.file = {
          ...session.file,
          path: nextPath,
          name: current === normalized ? newFile.name : session.file.name,
          extension: current === normalized ? newFile.extension : session.file.extension,
        };
        this.sessions[nextPath] = session;
        if (session.dirty && !session.externalChanged) this.scheduleSave(nextPath);
      });
    },
    clear() {
      [...saveTimers.keys()].forEach(clearScheduledSave);
      this.sessions = {};
    },
    scheduleSave(path: string) {
      const session = this.sessions[path];
      if (!session?.dirty || session.externalChanged) return;
      if (!pendingSince.has(path)) pendingSince.set(path, Date.now());
      const elapsed = Date.now() - pendingSince.get(path)!;
      const delay = Math.max(0, Math.min(AUTOSAVE_DEBOUNCE_MS, AUTOSAVE_MAX_WAIT_MS - elapsed));
      const existing = saveTimers.get(path);
      if (existing) clearTimeout(existing);
      saveTimers.set(
        path,
        setTimeout(() => {
          saveTimers.delete(path);
          pendingSince.delete(path);
          void this.flush(path).catch(() => undefined);
        }, delay),
      );
    },
    async flush(path: string): Promise<FileInfo | null> {
      const session = this.sessions[path];
      if (!session) return null;
      clearScheduledSave(path);
      const activeSave = activeSaves.get(path);
      if (activeSave) {
        await activeSave;
        if (!this.sessions[path]) return null;
      }
      const current = this.sessions[path];
      if (!current || !current.dirty) return current?.file ?? null;
      if (current.externalChanged) throw new Error('文件已在外部修改，请先处理冲突');

      const savePromise = (async () => {
        let latestFile: FileInfo | null = null;
        while (true) {
          const currentSession = this.sessions[path];
          if (!currentSession || !currentSession.dirty)
            return latestFile ?? currentSession?.file ?? null;
          if (currentSession.externalChanged) throw new Error('文件已在外部修改，请先处理冲突');

          const source = currentSession.source;
          currentSession.saving = true;
          currentSession.saveError = null;
          try {
            latestFile = await writeMarkdownFile(path, source);
            const latestSession = this.sessions[path];
            if (!latestSession) return latestFile;
            latestSession.file = latestFile;
            latestSession.savedSource = source;
            latestSession.dirty = latestSession.source !== source;
            if (!latestSession.dirty) latestSession.externalChanged = false;
            if (!latestSession.dirty) return latestFile;
          } catch (error) {
            const latestSession = this.sessions[path];
            if (latestSession) {
              latestSession.saveError = error instanceof Error ? error.message : String(error);
            }
            throw error;
          } finally {
            const latestSession = this.sessions[path];
            if (latestSession) latestSession.saving = false;
          }
        }
      })();
      activeSaves.set(path, savePromise);
      try {
        return await savePromise;
      } finally {
        if (activeSaves.get(path) === savePromise) activeSaves.delete(path);
      }
    },
    async save(path: string) {
      return this.flush(path);
    },
  },
});
