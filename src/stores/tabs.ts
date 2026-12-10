import { open } from '@tauri-apps/plugin-dialog';
import { defineStore } from 'pinia';
import { getFileInfo } from '../api/file';
import {
  getWorkspaceSession,
  listSessionTabs,
  saveSessionTabs,
  saveWorkspaceSession,
} from '../api/session';
import type { FileInfo } from '../types/file';
import type { SessionTab } from '../types/session';
import { useHistoryStore } from './history';
import { usePreviewStore } from './preview';
import { useWorkspaceStore } from './workspace';

const MAX_OPEN_TABS = 6;

const createId = () =>
  globalThis.crypto?.randomUUID?.() ?? `tab-${Date.now()}-${Math.random().toString(16).slice(2)}`;

export const useTabsStore = defineStore('tabs', {
  state: () => ({
    tabs: [] as SessionTab[],
    activeId: '',
    restoring: false,
  }),
  getters: {
    activeTab: (state) => state.tabs.find((tab) => tab.id === state.activeId) ?? null,
    tabsToEvictForFile: (state) => (path: string) => {
      if (state.tabs.some((tab) => tab.kind === 'file' && tab.filePath === path)) return [];
      return state.tabs.slice(0, Math.max(0, state.tabs.length + 1 - MAX_OPEN_TABS));
    },
  },
  actions: {
    async restore() {
      this.restoring = true;
      try {
        const restoredTabs = await listSessionTabs();
        this.tabs = restoredTabs.slice(-MAX_OPEN_TABS);
        const wasTrimmed = this.tabs.length < restoredTabs.length;
        const fallback = wasTrimmed ? this.tabs.at(-1) : this.tabs[0];
        this.activeId = this.tabs.find((tab) => tab.active)?.id ?? fallback?.id ?? '';
        if (this.activeId && (await this.activate(this.activeId, false))) {
          await this.persist();
          return;
        }

        this.tabs = [];
        this.activeId = '';
        await this.persist();
        const history = useHistoryStore();
        await history.loadWorkspaces();
        const latest = history.recentWorkspaces[0];
        if (latest) await this.replaceWorkspace(latest.path);
      } finally {
        this.restoring = false;
      }
    },
    async chooseWorkspace() {
      const path = await open({ directory: true, multiple: false, title: '选择要预览的文件夹' });
      if (typeof path === 'string') await this.replaceWorkspace(path);
    },
    async replaceWorkspace(path: string) {
      const workspace = useWorkspaceStore();
      const previousPath = workspace.workspace?.path;
      if (previousPath && previousPath !== path) await this.persist();
      const opened = await workspace.openWorkspace(path);
      if (!opened) return false;
      if (previousPath === opened.path) return true;
      usePreviewStore().clear();
      const restoredTabs = await getWorkspaceSession(opened.path).catch(() => null);
      // Older app versions only stored one global tab list. Reuse its in-memory
      // tabs for this workspace when the per-workspace snapshot has not been
      // created yet, so the first workspace switch after upgrading is lossless.
      const legacyWorkspaceTabs = this.tabs.filter((tab) => tab.workspacePath === opened.path);
      this.tabs = (restoredTabs ?? legacyWorkspaceTabs).slice(-MAX_OPEN_TABS);
      this.activeId = this.tabs.find((tab) => tab.active)?.id ?? this.tabs.at(-1)?.id ?? '';
      if (restoredTabs === null && this.tabs.length === 0) {
        this.tabs = [
          {
            id: createId(),
            kind: 'workspace',
            workspacePath: opened.path,
            workspaceName: opened.name,
            filePath: null,
            fileName: null,
            fileExtension: null,
            currentDirectory: opened.path,
            position: 0,
            active: true,
          },
        ];
        this.activeId = this.tabs[0].id;
      } else if (this.activeId) {
        this.tabs = this.tabs.map((tab, position) => ({
          ...tab,
          position,
          active: tab.id === this.activeId,
        }));
        await this.activate(this.activeId, false);
      }
      await this.persist();
      return true;
    },
    async openWorkspace(path: string) {
      const workspace = useWorkspaceStore();
      const opened = await workspace.openWorkspace(path);
      if (!opened) return false;
      const existing = this.tabs.find(
        (tab) => tab.kind === 'workspace' && tab.workspacePath === opened.path,
      );
      if (existing) {
        this.activeId = existing.id;
        existing.currentDirectory = workspace.currentDirectory;
      } else {
        this.tabs.push({
          id: createId(),
          kind: 'workspace',
          workspacePath: opened.path,
          workspaceName: opened.name,
          filePath: null,
          fileName: null,
          fileExtension: null,
          currentDirectory: workspace.currentDirectory,
          position: this.tabs.length,
          active: true,
        });
        this.tabs = this.tabs.slice(-MAX_OPEN_TABS);
        this.activeId = this.tabs.at(-1)?.id ?? '';
      }
      usePreviewStore().clear();
      await this.persist();
      return true;
    },
    async openFile(file: FileInfo) {
      const workspace = useWorkspaceStore();
      if (!workspace.workspace) return;
      const existing = this.tabs.find((tab) => tab.kind === 'file' && tab.filePath === file.path);
      if (existing) {
        await this.activate(existing.id);
        return;
      }
      this.tabs.push({
        id: createId(),
        kind: 'file',
        workspacePath: workspace.workspace.path,
        workspaceName: workspace.workspace.name,
        filePath: file.path,
        fileName: file.name,
        fileExtension: file.extension,
        currentDirectory: workspace.currentDirectory,
        position: this.tabs.length,
        active: true,
      });
      this.tabs = this.tabs.slice(-MAX_OPEN_TABS);
      this.activeId = this.tabs.at(-1)?.id ?? '';
      await usePreviewStore().preview(file);
      await this.persist();
    },
    async activate(id: string, persist = true) {
      const tab = this.tabs.find((candidate) => candidate.id === id);
      if (!tab) return false;
      const workspace = useWorkspaceStore();
      const preview = usePreviewStore();
      preview.clear();
      const opened = await workspace.openWorkspace(tab.workspacePath);
      if (!opened) return false;
      this.activeId = id;
      if (tab.currentDirectory && tab.currentDirectory !== opened.path) {
        const restored = await workspace.loadDirectory(tab.currentDirectory);
        if (!restored) {
          await workspace.loadDirectory(opened.path);
          tab.currentDirectory = opened.path;
        }
      }
      if (tab.kind === 'file' && tab.filePath) {
        try {
          await preview.preview(await getFileInfo(tab.filePath));
        } catch (error) {
          preview.file = {
            path: tab.filePath,
            name: tab.fileName ?? '已删除文件',
            extension: tab.fileExtension ?? '',
            size: 0,
            modifiedAt: null,
            isDirectory: false,
          };
          preview.error = `文件已不可用：${error instanceof Error ? error.message : String(error)}`;
        }
      }
      if (persist) await this.persist();
      return true;
    },
    updateCurrentDirectory(path: string) {
      const tab = this.activeTab;
      if (!tab) return;
      tab.currentDirectory = path;
      void this.persist();
    },
    movePath(oldPath: string, newFile: FileInfo) {
      const normalized = oldPath.toLowerCase();
      const replacePath = (path: string) =>
        path.toLowerCase() === normalized ||
        path.toLowerCase().startsWith(`${normalized}\\`) ||
        path.toLowerCase().startsWith(`${normalized}/`)
          ? `${newFile.path}${path.slice(oldPath.length)}`
          : path;
      this.tabs.forEach((tab) => {
        if (tab.filePath) {
          const nextPath = replacePath(tab.filePath);
          if (nextPath !== tab.filePath) {
            tab.filePath = nextPath;
            tab.fileName = nextPath === newFile.path ? newFile.name : tab.fileName;
            tab.fileExtension = nextPath === newFile.path ? newFile.extension : tab.fileExtension;
          }
        }
        if (tab.currentDirectory) tab.currentDirectory = replacePath(tab.currentDirectory);
      });
      void this.persist();
    },
    async close(id?: string) {
      const targetId = id ?? this.activeId;
      const index = this.tabs.findIndex((tab) => tab.id === targetId);
      if (index < 0) return;
      const closingActive = targetId === this.activeId;
      this.tabs.splice(index, 1);
      if (!closingActive) {
        await this.persist();
        return;
      }
      usePreviewStore().clear();
      const next = this.tabs[index] ?? this.tabs[index - 1];
      this.activeId = next?.id ?? '';
      if (next) await this.activate(next.id, false);
      await this.persist();
    },
    async closeLeft(id: string) {
      const index = this.tabs.findIndex((tab) => tab.id === id);
      if (index > 0) await this.closeMatching((_, position) => position < index, id);
    },
    async closeRight(id: string) {
      const index = this.tabs.findIndex((tab) => tab.id === id);
      if (index >= 0 && index < this.tabs.length - 1) {
        await this.closeMatching((_, position) => position > index, id);
      }
    },
    async closeOthers(id: string) {
      await this.closeMatching((tab) => tab.id !== id, id);
    },
    async closeAll() {
      await this.closeMatching(() => true);
    },
    async closeFilesAtPath(path: string) {
      const normalized = path.toLowerCase();
      const isDeletedPath = (candidate: string) =>
        candidate.toLowerCase() === normalized ||
        candidate.toLowerCase().startsWith(`${normalized}\\`) ||
        candidate.toLowerCase().startsWith(`${normalized}/`);
      await this.closeMatching(
        (tab) => tab.kind === 'file' && !!tab.filePath && isDeletedPath(tab.filePath),
      );
    },
    async closeMatching(
      shouldClose: (tab: SessionTab, position: number) => boolean,
      preferredActiveId?: string,
    ) {
      const activeIndex = this.tabs.findIndex((tab) => tab.id === this.activeId);
      const closingActive = this.tabs.some(
        (tab, position) => tab.id === this.activeId && shouldClose(tab, position),
      );
      this.tabs = this.tabs.filter((tab, position) => !shouldClose(tab, position));
      if (!closingActive) {
        await this.persist();
        return;
      }
      usePreviewStore().clear();
      const next =
        this.tabs.find((tab) => tab.id === preferredActiveId) ??
        this.tabs[Math.min(activeIndex, this.tabs.length - 1)];
      this.activeId = next?.id ?? '';
      if (next) await this.activate(next.id, false);
      await this.persist();
    },
    async persist() {
      const tabs = this.tabs.map((tab, position) => ({
        ...tab,
        position,
        active: tab.id === this.activeId,
      }));
      this.tabs = tabs;
      try {
        await saveSessionTabs(tabs);
      } catch {
        // 会话恢复失败不应阻止文件浏览。
      }
      const workspace = useWorkspaceStore().workspace;
      if (workspace) {
        try {
          const workspaceTabs = tabs.filter((tab) => tab.workspacePath === workspace.path);
          await saveWorkspaceSession(workspace.path, workspace.name, workspaceTabs);
        } catch {
          // 项目会话保存失败不应阻止文件浏览。
        }
      }
    },
  },
});
