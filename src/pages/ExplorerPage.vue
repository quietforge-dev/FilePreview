<template>
  <main class="explorer-page">
    <header class="toolbar">
      <div class="toolbar-left">
        <span class="brand"
          ><el-icon><Files /></el-icon>FilePreview</span
        ><el-button
          :icon="Refresh"
          :disabled="!workspace.workspace"
          circle
          aria-label="刷新文件夹"
          @click="refresh"
        />
        <el-tooltip content="最近文件夹" placement="bottom">
          <el-button
            :icon="FolderOpened"
            circle
            aria-label="最近文件夹"
            @click="showHistoryDialog('workspaces')"
          />
        </el-tooltip>
        <el-tooltip content="打开文件夹" placement="bottom">
          <el-button :icon="FolderOpen" circle aria-label="打开文件夹" @click="chooseWorkspace" />
        </el-tooltip>
      </div>
      <div class="path">{{ workspace.currentDirectory || '选择一个本地文件夹' }}</div>
      <div class="toolbar-right">
        <span class="app-version" :title="`FilePreview v${appVersion}`">v{{ appVersion }}</span>
        <el-tooltip content="在 GitHub 查看项目" placement="bottom">
          <el-button :icon="Github" circle aria-label="打开 GitHub" @click="openGithub" />
        </el-tooltip>
        <el-tooltip content="检查新版本" placement="bottom">
          <el-button
            :icon="RefreshCw"
            :loading="updateChecking"
            circle
            aria-label="检查更新"
            @click="checkForUpdates"
          />
        </el-tooltip>
      </div>
    </header>
    <ExplorerTabBar
      @choose-workspace="chooseWorkspace"
      @activate="activateTab"
      @close="closeTab"
      @close-tabs="closeTabs"
    />
    <RecentHistoryDialog
      v-model="historyDialogVisible"
      :title="historyDialogTitle"
      :items="historyDialogItems"
      :loading="historyDialogLoading"
      :empty-text="historyDialogEmptyText"
      :show-open-folder="historyDialog === 'workspaces'"
      @select="openHistoryItem"
      @remove="removeHistoryItem"
      @open-folder="openFolderFromHistory"
      @clear="clearHistoryDialog"
    />
    <div v-if="workspace.error" class="error-bar">
      <el-icon><WarningFilled /></el-icon>{{ workspace.error }}
    </div>
    <div class="workspace-layout" :style="layoutStyle">
      <aside class="folder-pane">
        <div class="pane-title">资源管理器</div>
        <WorkspaceSearchPanel
          ref="workspaceSearchPanel"
          :workspace-ready="!!workspace.workspace"
          :mode="search.mode"
          :query="search.query"
          :name-results="search.nameResults"
          :content-results="search.contentResults"
          :loading="search.loading"
          :error="search.error"
          :searched="search.searched"
          :current-file-available="!!preview.file"
          @update:mode="setSearchMode"
          @update:query="setSearchQuery"
          @search="runWorkspaceSearch"
          @reveal-current-file="() => revealCurrentFile(true)"
          @open-file="openSearchResult"
          @open-directory="openSearchDirectory"
        />
        <FolderTree
          ref="folderTree"
          v-if="!showSearchResults"
          :workspace="workspace.workspace"
          :entries="workspace.rootEntries"
          :path="workspace.currentDirectory"
          :selected-path="selectedPath"
          @open="openDirectory"
          @select="selectEntry"
          @contextmenu="openContextMenu"
          @move="moveEntryToDirectory"
        />
      </aside>
      <div
        ref="paneResizer"
        class="pane-resizer"
        role="separator"
        aria-label="调整资源管理器宽度"
        aria-orientation="vertical"
        @pointerdown="startResize($event)"
        @pointermove="resizePane"
        @pointerup="stopResize"
        @pointercancel="stopResize"
      />
      <PreviewPanel
        class="preview-pane"
        :file="preview.file"
        :content="preview.content"
        :loading="preview.loading"
        :error="preview.error"
        @retry="retryPreview"
        @reload-markdown="reloadMarkdown"
      />
    </div>
    <FileContextMenu
      v-if="contextMenu"
      :file="contextMenu.file"
      :x="contextMenu.x"
      :y="contextMenu.y"
      :can-paste="!!workspace.currentDirectory && (!!copiedEntry || systemClipboardHasFiles)"
      :can-rename="contextMenu.file.path !== workspace.workspace?.path"
      @open="openContextEntry"
      @reveal="revealContextEntry"
      @system-open="openContextEntryWithSystem"
      @create-file="createFileInContextDirectory"
      @quick-create="quickCreateFileInContextDirectory"
      @create-folder="createFolderInContextDirectory"
      @copy-path="copyContextEntryPath"
      @copy-name="copyContextEntryName"
      @copy="copyContextEntry"
      @paste="pasteContextEntry"
      @refresh="refresh"
      @rename="renameContextEntry"
      @delete="deleteContextEntry"
      @close="contextMenu = null"
    />
  </main>
  <AppUpdateDialog
    v-model:visible="updateVisible"
    :current-version="appVersion"
    :version="updateVersion"
    :notes="updateNotes"
    :installing="updateInstalling"
    :progress-percentage="updateProgressPercentage"
    :progress-label="updateProgressLabel"
    @install="installUpdate"
    @manual-download="openReleasePage"
  />
</template>

<script setup lang="ts">
import { Files, FolderOpened, Refresh, WarningFilled } from '@element-plus/icons-vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { FolderOpen, Github, RefreshCw } from 'lucide-vue-next';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getAppVersion, openProjectUrl } from '../api/app';
import { getFileInfo, type ContentSearchResult } from '../api/file';
import { readTextFile } from '../services/preview/helpers';
import { revealFileInTree } from '../services/explorer/revealFileInTree';
import {
  copyPathToClipboard,
  copyTextToClipboard,
  openWithDefaultApplication,
  revealInFileManager,
} from '../api/system';
import AppUpdateDialog from '../components/app/AppUpdateDialog.vue';
import ExplorerTabBar from '../components/explorer/ExplorerTabBar.vue';
import FileContextMenu from '../components/explorer/FileContextMenu.vue';
import RecentHistoryDialog from '../components/explorer/RecentHistoryDialog.vue';
import WorkspaceSearchPanel from '../components/explorer/WorkspaceSearchPanel.vue';
import { usePreviewStore } from '../stores/preview';
import { useWorkspaceStore } from '../stores/workspace';
import { useHistoryStore } from '../stores/history';
import { useAppSettingsStore } from '../stores/appSettings';
import { useMarkdownEditorStore } from '../stores/markdownEditor';
import { useSearchStore, type WorkspaceSearchMode } from '../stores/search';
import { useTabsStore } from '../stores/tabs';
import type { FileInfo } from '../types/file';
import { useAppUpdater } from '../composables/useAppUpdater';
import FolderTree from '../components/explorer/FolderTree.vue';
import PreviewPanel from '../components/preview/PreviewPanel.vue';

const workspace = useWorkspaceStore();
const preview = usePreviewStore();
const history = useHistoryStore();
const appSettings = useAppSettingsStore();
const markdownEditor = useMarkdownEditorStore();
const search = useSearchStore();
const tabs = useTabsStore();
const appVersion = ref('0.0.5');
const updater = useAppUpdater();
const {
  checking: updateChecking,
  installing: updateInstalling,
  notes: updateNotes,
  progressLabel: updateProgressLabel,
  progressPercentage: updateProgressPercentage,
  version: updateVersion,
  visible: updateVisible,
} = updater;
const GITHUB_URL = 'https://github.com/quietforge-dev/FilePreview';
const AUTO_UPDATE_INITIAL_DELAY_MS = 5_000;
const AUTO_UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1_000;
const MIN_FOLDER_WIDTH = 180;
const MIN_PREVIEW_WIDTH = 360;
const RESIZER_TOTAL_WIDTH = 8;

type FileContextMenu = { file: FileInfo; x: number; y: number };
type HistoryDialog = 'workspaces' | 'files';

const folderWidth = ref(230);
const activeResize = ref(false);
const paneResizer = ref<HTMLElement | null>(null);
let activeResizePointerId: number | null = null;
const selectedEntry = ref<FileInfo | null>(null);
const copiedEntry = ref<FileInfo | null>(null);
const systemClipboardHasFiles = ref(false);
const copying = ref(false);
const contextMenu = ref<FileContextMenu | null>(null);
const historyDialog = ref<HistoryDialog | null>(null);
const workspaceSearchPanel = ref<{ focus: () => void }>();
const folderTree = ref<InstanceType<typeof FolderTree> | null>(null);
const layoutStyle = computed(() => ({
  '--folder-width': `${folderWidth.value}px`,
}));
const historyDialogVisible = computed({
  get: () => historyDialog.value !== null,
  set: (value: boolean) => {
    if (!value) historyDialog.value = null;
  },
});
const historyDialogTitle = computed(() =>
  historyDialog.value === 'files' ? '浏览记录' : '最近文件夹',
);
const historyDialogItems = computed(() =>
  historyDialog.value === 'files' ? history.recentFiles : history.recentWorkspaces,
);
const historyDialogLoading = computed(() =>
  historyDialog.value === 'files' ? history.loadingFiles : history.loadingWorkspaces,
);
const historyDialogEmptyText = computed(() =>
  historyDialog.value === 'files' ? '暂无浏览记录' : '暂无最近文件夹',
);
const showSearchResults = computed(
  () => Boolean(search.query.trim()) && (search.searched || search.loading),
);
const selectedPath = computed(() => preview.file?.path);
const setSearchMode = (mode: WorkspaceSearchMode) => search.setMode(mode);
const setSearchQuery = (query: string) => search.setQuery(query);
const runWorkspaceSearch = () => {
  if (!search.query.trim()) return;
  if (search.mode === 'name') void search.searchNames();
  else void search.searchContents();
};
const focusWorkspaceSearch = (mode: WorkspaceSearchMode = 'name') => {
  search.setMode(mode);
  void nextTick(() => workspaceSearchPanel.value?.focus());
};

const chooseWorkspace = async () => {
  if (!(await confirmMarkdownChanges(filePathsForTabs(tabs.tabs)))) return;
  const previousPath = workspace.workspace?.path;
  await tabs.chooseWorkspace();
  if (workspace.workspace?.path !== previousPath) markdownEditor.clear();
  if (workspace.workspace?.path !== previousPath) search.reset();
  selectedEntry.value = null;
};
const openDirectory = async (path: string) => {
  workspace.selectDirectory(path);
  tabs.updateCurrentDirectory(path);
  selectedEntry.value = null;
  preview.clear();
};
const selectEntry = async (entry: FileInfo) => {
  if (!entry.isDirectory && !(await openFile(entry))) return;
  selectedEntry.value = entry;
};
const refresh = () => void workspace.refreshLoadedDirectories();
const retryPreview = () => {
  if (preview.file) void preview.preview(preview.file);
};
const activeFilePath = () =>
  tabs.activeTab?.kind === 'file' && tabs.activeTab.filePath ? [tabs.activeTab.filePath] : [];
const filePathsForTabs = (tabList: typeof tabs.tabs) =>
  tabList.flatMap((tab) => (tab.kind === 'file' && tab.filePath ? [tab.filePath] : []));
const markdownPathsBeforeOpening = (file: FileInfo) => {
  const existing = tabs.tabs.find((tab) => tab.kind === 'file' && tab.filePath === file.path);
  const paths = existing?.id === tabs.activeId ? [] : activeFilePath();
  if (!existing && tabs.tabs.length >= 20) paths.push(...filePathsForTabs(tabs.tabs.slice(0, 1)));
  return paths;
};
const removeMarkdownSessions = (paths: string[]) =>
  paths.forEach((path) => markdownEditor.remove(path));
const confirmMarkdownChanges = async (paths: string[]) => {
  const candidatePaths = [...new Set(paths)];
  const pendingPaths = candidatePaths.filter((path) => {
    const session = markdownEditor.sessions[path];
    return session?.dirty && !session.externalChanged;
  });
  try {
    for (const path of pendingPaths) await markdownEditor.flush(path);
  } catch (error) {
    ElMessage.error(`自动保存失败：${error instanceof Error ? error.message : String(error)}`);
    return false;
  }

  const dirtyPaths = candidatePaths.filter((path) => markdownEditor.sessions[path]?.dirty);
  if (!dirtyPaths.length) return true;
  const hasExternalChanges = dirtyPaths.some(
    (path) => markdownEditor.sessions[path]?.externalChanged,
  );

  try {
    await ElMessageBox.confirm(
      hasExternalChanges
        ? '文件已在外部修改，保存将覆盖外部内容。'
        : '存在未保存的 Markdown 修改。',
      hasExternalChanges ? '确认覆盖保存' : '未保存的修改',
      {
        confirmButtonText: hasExternalChanges ? '覆盖保存并继续' : '保存并继续',
        cancelButtonText: '放弃修改',
        distinguishCancelAndClose: true,
        type: 'warning',
      },
    );
  } catch (reason) {
    if (reason === 'cancel') {
      dirtyPaths.forEach((path) => markdownEditor.discardChanges(path));
      return true;
    }
    return false;
  }

  try {
    for (const path of dirtyPaths) {
      if (markdownEditor.sessions[path]?.externalChanged) {
        markdownEditor.clearExternalChanged(path);
      }
      const saved = await markdownEditor.flush(path);
      if (!saved) throw new Error('文件正在保存，请稍后重试');
      preview.updateFileMetadata(saved);
    }
    return true;
  } catch (error) {
    ElMessage.error(`保存失败：${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
};
const revealCurrentFile = async (clearSearch = false) => {
  await revealFileInTree(
    {
      filePath: preview.file?.path,
      searchResultsVisible: showSearchResults.value,
      clearSearch: () => search.setQuery(''),
      nextTick,
      revealPath: (filePath) => folderTree.value?.revealPath(filePath),
    },
    clearSearch,
  );
};
const activateTab = async (id: string) => {
  if (id === tabs.activeId || !(await confirmMarkdownChanges(activeFilePath()))) return;
  if (await tabs.activate(id)) await revealCurrentFile(true);
};
const closeTab = async (id: string) => {
  const target = tabs.tabs.find((tab) => tab.id === id);
  const paths = filePathsForTabs(target ? [target] : []);
  if (!(await confirmMarkdownChanges(paths))) return;
  await tabs.close(id);
  removeMarkdownSessions(paths);
};
const closeTabs = async (scope: 'left' | 'right' | 'others' | 'all', id: string) => {
  const index = tabs.tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return;
  const closingTabs =
    scope === 'left'
      ? tabs.tabs.slice(0, index)
      : scope === 'right'
        ? tabs.tabs.slice(index + 1)
        : scope === 'others'
          ? tabs.tabs.filter((tab) => tab.id !== id)
          : tabs.tabs;
  const paths = filePathsForTabs(closingTabs);
  if (!(await confirmMarkdownChanges(paths))) return;
  if (scope === 'left') await tabs.closeLeft(id);
  if (scope === 'right') await tabs.closeRight(id);
  if (scope === 'others') await tabs.closeOthers(id);
  if (scope === 'all') await tabs.closeAll();
  removeMarkdownSessions(paths);
};
const closeActiveTab = () => {
  if (tabs.activeId) void closeTab(tabs.activeId);
};
const openFile = async (file: FileInfo) => {
  const evictedPaths =
    !tabs.tabs.some((tab) => tab.kind === 'file' && tab.filePath === file.path) &&
    tabs.tabs.length >= 20
      ? filePathsForTabs(tabs.tabs.slice(0, 1))
      : [];
  if (!(await confirmMarkdownChanges(markdownPathsBeforeOpening(file)))) return false;
  await tabs.openFile(file);
  removeMarkdownSessions(evictedPaths);
  return true;
};
const copySelectedEntry = async (entry: FileInfo) => {
  copiedEntry.value = entry;
  selectedEntry.value = entry;
  contextMenu.value = null;
  try {
    await workspace.copyEntryToSystemClipboard(entry.path);
    systemClipboardHasFiles.value = true;
    ElMessage.success(`已复制 ${entry.name}`);
  } catch (error) {
    if (copiedEntry.value?.path === entry.path) copiedEntry.value = null;
    ElMessage.error(`复制失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
const selectedText = () => {
  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement) {
    const start = activeElement.selectionStart;
    const end = activeElement.selectionEnd;
    if (start !== null && end !== null && start !== end)
      return activeElement.value.slice(start, end);
  }
  return window.getSelection()?.toString() ?? '';
};
const copySelectionOrSelectedEntry = async () => {
  if (copying.value) return;
  copying.value = true;
  try {
    const text = selectedText();
    if (text.trim()) {
      await copyTextToClipboard(text);
      copiedEntry.value = null;
      systemClipboardHasFiles.value = false;
      contextMenu.value = null;
      ElMessage.success('已复制选中文本');
      return;
    }
    if (selectedEntry.value) await copySelectedEntry(selectedEntry.value);
  } catch (error) {
    ElMessage.error(`复制文本失败：${error instanceof Error ? error.message : String(error)}`);
  } finally {
    copying.value = false;
  }
};
const copyContextEntry = () => {
  const entry = contextEntry();
  if (entry) void copySelectedEntry(entry);
};
const refreshSystemClipboardAvailability = async () => {
  if (!workspace.currentDirectory) {
    systemClipboardHasFiles.value = false;
    return;
  }
  try {
    systemClipboardHasFiles.value = await workspace.hasSystemClipboardFiles();
  } catch {
    systemClipboardHasFiles.value = false;
  }
};
const pasteEntry = async (destinationDirectory = workspace.currentDirectory) => {
  contextMenu.value = null;
  if (!destinationDirectory) return;
  try {
    const hasSystemFiles = await workspace.hasSystemClipboardFiles();
    systemClipboardHasFiles.value = hasSystemFiles;
    if (hasSystemFiles) {
      const copied = await workspace.pasteSystemClipboardEntries(destinationDirectory);
      if (destinationDirectory === workspace.currentDirectory && copied.length) {
        selectedEntry.value = copied[copied.length - 1];
      }
      ElMessage.success(
        copied.length === 1 ? `已粘贴 ${copied[0].name}` : `已粘贴 ${copied.length} 个项目`,
      );
      return;
    }

    const source = copiedEntry.value;
    if (!source) return;
    const copied = await workspace.copyEntry(source.path, destinationDirectory);
    if (destinationDirectory === workspace.currentDirectory) selectedEntry.value = copied;
    ElMessage.success(`已粘贴 ${copied.name}`);
  } catch (error) {
    ElMessage.error(`粘贴失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
const contextEntry = () => contextMenu.value?.file ?? selectedEntry.value;
const openContextEntry = async () => {
  const entry = contextEntry();
  if (!entry) return;
  if (entry.isDirectory) await openDirectory(entry.path);
  else await openFile(entry);
};
const revealContextEntry = async () => {
  const entry = contextEntry();
  if (!entry || entry.isDirectory) return;
  try {
    await revealInFileManager(entry.path);
  } catch (error) {
    ElMessage.error(
      `无法在文件夹中显示：${error instanceof Error ? error.message : String(error)}`,
    );
  }
};
const openContextEntryWithSystem = async () => {
  const entry = contextEntry();
  if (!entry) return;
  try {
    await openWithDefaultApplication(entry.path);
  } catch (error) {
    ElMessage.error(`无法使用系统打开：${error instanceof Error ? error.message : String(error)}`);
  }
};
const copyContextEntryPath = async () => {
  const entry = contextEntry();
  if (!entry) return;
  try {
    await copyPathToClipboard(entry.path);
    copiedEntry.value = null;
    systemClipboardHasFiles.value = false;
    ElMessage.success('路径已复制到剪贴板');
  } catch (error) {
    ElMessage.error(`复制路径失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
const copyContextEntryName = async () => {
  const entry = contextEntry();
  if (!entry) return;
  try {
    await copyTextToClipboard(entry.name);
    copiedEntry.value = null;
    systemClipboardHasFiles.value = false;
    ElMessage.success('名称已复制到剪贴板');
  } catch (error) {
    ElMessage.error(`复制名称失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
const pasteContextEntry = () => {
  const entry = contextEntry();
  void pasteEntry(entry?.isDirectory ? entry.path : workspace.currentDirectory);
};
const createFileInContextDirectory = async () => {
  const entry = contextEntry();
  if (!entry?.isDirectory) return;
  try {
    const { value } = await ElMessageBox.prompt('请输入文件名，并自行填写扩展名。', '新建文件', {
      confirmButtonText: '创建',
      cancelButtonText: '取消',
      inputPlaceholder: '例如 notes.md',
      inputPattern: /^(?!\s*$)(?!.*[\\/]).+$/,
      inputErrorMessage: '文件名不能为空，且不能包含路径分隔符',
    });
    const created = await workspace.createFile(entry.path, value.trim());
    selectedEntry.value = created;
    ElMessage.success(`已创建 ${created.name}`);
    await openFile(created);
  } catch (error) {
    if (error === 'cancel' || error === 'close') return;
    ElMessage.error(`创建文件失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
const quickCreateFileInContextDirectory = async (extension: string) => {
  const entry = contextEntry();
  if (!entry?.isDirectory) return;
  const supportedExtensions = ['md', 'txt', 'csv', 'json', 'xlsx'];
  if (!supportedExtensions.includes(extension)) return;
  try {
    const { value } = await ElMessageBox.prompt(
      `请输入文件名，程序将自动添加 .${extension} 扩展名。`,
      '快速新建',
      {
        confirmButtonText: '创建',
        cancelButtonText: '取消',
        inputPlaceholder: '例如 项目计划',
        inputPattern: /^(?!\s*$)(?!\.{1,2}$)(?!.*[\\/]).+$/,
        inputErrorMessage: '名称不能为空，且不能包含路径分隔符',
      },
    );
    const enteredName = value.trim();
    const baseName = enteredName.toLowerCase().endsWith(`.${extension}`)
      ? enteredName.slice(0, -(extension.length + 1))
      : enteredName;
    if (!baseName.trim()) throw new Error('文件名不能为空');
    const created = await workspace.createQuickFile(entry.path, baseName, extension);
    selectedEntry.value = created;
    ElMessage.success(`已创建 ${created.name}`);
    await openFile(created);
  } catch (error) {
    if (error === 'cancel' || error === 'close') return;
    ElMessage.error(`快速新建失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
const createFolderInContextDirectory = async () => {
  const entry = contextEntry();
  if (!entry?.isDirectory) return;
  try {
    const { value } = await ElMessageBox.prompt('请输入文件夹名称。', '新建文件夹', {
      confirmButtonText: '创建',
      cancelButtonText: '取消',
      inputPlaceholder: '例如 assets',
      inputPattern: /^(?!\s*$)(?!\.{1,2}$)(?!.*[\\/]).+$/,
      inputErrorMessage: '文件夹名称不能为空，也不能包含路径分隔符',
    });
    const created = await workspace.createFolder(entry.path, value.trim());
    selectedEntry.value = created;
    await folderTree.value?.revealPath(created.path);
    ElMessage.success(`已创建文件夹 ${created.name}`);
  } catch (error) {
    if (error === 'cancel' || error === 'close') return;
    ElMessage.error(`创建文件夹失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
const moveEntryToDirectory = async (source: FileInfo, destinationDirectory: string) => {
  const isAtOrBelow = (candidate: string, parent: string) => {
    const normalizedCandidate = candidate.toLowerCase();
    const normalizedParent = parent.toLowerCase();
    return (
      normalizedCandidate === normalizedParent ||
      normalizedCandidate.startsWith(`${normalizedParent}\\`) ||
      normalizedCandidate.startsWith(`${normalizedParent}/`)
    );
  };
  if (source.isDirectory && isAtOrBelow(destinationDirectory, source.path)) {
    ElMessage.warning('不能将文件夹移动到它自身或其子目录中');
    return;
  }
  const affectedMarkdownPaths = filePathsForTabs(tabs.tabs).filter((path) =>
    isAtOrBelow(path, source.path),
  );
  if (!(await confirmMarkdownChanges(affectedMarkdownPaths))) return;

  try {
    const moved = await workspace.moveEntry(source.path, destinationDirectory);
    const remapEntry = (entry: FileInfo) => ({
      ...entry,
      path: `${moved.path}${entry.path.slice(source.path.length)}`,
    });
    tabs.movePath(source.path, moved);
    markdownEditor.movePath(source.path, moved);
    preview.movePath(source.path, moved);
    if (selectedEntry.value && isAtOrBelow(selectedEntry.value.path, source.path)) {
      selectedEntry.value = remapEntry(selectedEntry.value);
    }
    if (copiedEntry.value && isAtOrBelow(copiedEntry.value.path, source.path)) {
      copiedEntry.value = remapEntry(copiedEntry.value);
    }
    ElMessage.success(`已移动 ${source.name}`);
  } catch (error) {
    ElMessage.error(`移动失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
const renameContextEntry = async () => {
  const entry = contextEntry();
  if (!entry || entry.path === workspace.workspace?.path) return;

  try {
    const { value } = await ElMessageBox.prompt('请输入新的文件名或文件夹名。', '重命名', {
      confirmButtonText: '重命名',
      cancelButtonText: '取消',
      inputValue: entry.name,
      inputPattern: /^(?!\s*$)(?!\.{1,2}$)(?!.*[\\/]).+$/,
      inputErrorMessage: '名称不能为空，也不能包含路径分隔符',
    });
    const affectedMarkdownPaths = filePathsForTabs(tabs.tabs).filter((path) =>
      isPathAtOrBelow(path, entry.path),
    );
    if (!(await confirmMarkdownChanges(affectedMarkdownPaths))) return;

    const renamed = await workspace.renameEntry(entry.path, value.trim());
    await folderTree.value?.revealPath(renamed.path);
    const remapEntry = (item: FileInfo) => ({
      ...item,
      path: `${renamed.path}${item.path.slice(entry.path.length)}`,
      ...(item.path.toLowerCase() === entry.path.toLowerCase()
        ? { name: renamed.name, extension: renamed.extension }
        : {}),
    });
    tabs.movePath(entry.path, renamed);
    markdownEditor.movePath(entry.path, renamed);
    preview.movePath(entry.path, renamed);
    if (selectedEntry.value && isPathAtOrBelow(selectedEntry.value.path, entry.path)) {
      selectedEntry.value = remapEntry(selectedEntry.value);
    }
    if (copiedEntry.value && isPathAtOrBelow(copiedEntry.value.path, entry.path)) {
      copiedEntry.value = remapEntry(copiedEntry.value);
    }
    ElMessage.success(`已重命名为 ${renamed.name}`);
  } catch (error) {
    if (error === 'cancel' || error === 'close') return;
    ElMessage.error(`重命名失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
const isPathAtOrBelow = (candidate: string, parent: string) => {
  const normalizedCandidate = candidate.toLowerCase();
  const normalizedParent = parent.toLowerCase();
  return (
    normalizedCandidate === normalizedParent ||
    normalizedCandidate.startsWith(`${normalizedParent}\\`) ||
    normalizedCandidate.startsWith(`${normalizedParent}/`)
  );
};
const deleteContextEntry = async () => {
  const entry = contextEntry();
  if (!entry) return;
  const deletedFilePaths = filePathsForTabs(tabs.tabs).filter((path) =>
    isPathAtOrBelow(path, entry.path),
  );
  if (!(await confirmMarkdownChanges(deletedFilePaths))) return;

  try {
    await ElMessageBox.confirm(
      entry.isDirectory
        ? `“${entry.name}”及其所有内容会移入系统回收站。`
        : `“${entry.name}”会移入系统回收站。`,
      entry.isDirectory ? '删除文件夹' : '删除文件',
      {
        confirmButtonText: '移入回收站',
        cancelButtonText: '取消',
        type: 'warning',
      },
    );
  } catch {
    return;
  }

  try {
    await workspace.deleteEntry(entry.path);
    await tabs.closeFilesAtPath(entry.path);
    removeMarkdownSessions(deletedFilePaths);
    if (preview.file && isPathAtOrBelow(preview.file.path, entry.path)) preview.clear();
    if (selectedEntry.value && isPathAtOrBelow(selectedEntry.value.path, entry.path)) {
      selectedEntry.value = null;
    }
    if (copiedEntry.value && isPathAtOrBelow(copiedEntry.value.path, entry.path)) {
      copiedEntry.value = null;
    }
    ElMessage.success(entry.isDirectory ? '文件夹已移入系统回收站' : '文件已移入系统回收站');
  } catch (error) {
    ElMessage.error(`删除失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
const openContextMenu = (file: FileInfo, event: MouseEvent) => {
  selectedEntry.value = file;
  systemClipboardHasFiles.value = false;
  contextMenu.value = {
    file,
    x: event.clientX,
    y: event.clientY,
  };
  void refreshSystemClipboardAvailability();
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const maxFolderWidth = () => window.innerWidth - MIN_PREVIEW_WIDTH - RESIZER_TOTAL_WIDTH;
const clampFolderWidth = (width: number) =>
  clamp(width, MIN_FOLDER_WIDTH, Math.max(MIN_FOLDER_WIDTH, maxFolderWidth()));
const startResize = (event: PointerEvent) => {
  if (event.button !== 0) return;
  event.preventDefault();
  activeResizePointerId = event.pointerId;
  paneResizer.value?.setPointerCapture(event.pointerId);
  activeResize.value = true;
  document.documentElement.style.cursor = 'col-resize';
};
const resizePane = (event: PointerEvent) => {
  if (!activeResize.value || event.pointerId !== activeResizePointerId) return;
  folderWidth.value = clampFolderWidth(event.clientX - 4);
};
const stopResize = (event?: PointerEvent) => {
  if (event && event.pointerId !== activeResizePointerId) return;
  const shouldPersistWidth = activeResize.value;
  activeResize.value = false;
  activeResizePointerId = null;
  document.documentElement.style.cursor = '';
  if (shouldPersistWidth) void appSettings.saveFolderPaneWidth(folderWidth.value);
};
const handleKeyboardShortcut = (event: KeyboardEvent) => {
  const target = event.target as HTMLElement | null;
  if (
    target?.isContentEditable ||
    target?.closest('input, textarea, [contenteditable], .cm-editor, .vditor')
  )
    return;
  if (event.key === 'F5') {
    event.preventDefault();
    refresh();
    return;
  }
  if (!event.ctrlKey && !event.metaKey) return;

  if (event.shiftKey && event.key.toLowerCase() === 'f') {
    event.preventDefault();
    focusWorkspaceSearch('content');
    return;
  }
  if (event.key.toLowerCase() === 'f') {
    event.preventDefault();
    focusWorkspaceSearch();
    return;
  }
  if (event.key.toLowerCase() === 'o' || event.key.toLowerCase() === 't') {
    event.preventDefault();
    void chooseWorkspace();
    return;
  }
  if (event.key.toLowerCase() === 'w') {
    event.preventDefault();
    closeActiveTab();
    return;
  }

  if (event.key.toLowerCase() === 'c') {
    event.preventDefault();
    void copySelectionOrSelectedEntry();
    return;
  }
  if (event.key.toLowerCase() === 'v' && workspace.currentDirectory) {
    event.preventDefault();
    void pasteEntry();
  }
};
const openGithub = async () => {
  try {
    await openProjectUrl(GITHUB_URL);
  } catch {
    window.open(GITHUB_URL, '_blank', 'noopener,noreferrer');
  }
};
const checkForUpdates = async () => {
  try {
    const result = await updater.checkForUpdates();
    if (result && !result.available) ElMessage.success(`当前已是最新版本：v${appVersion.value}`);
  } catch (error) {
    ElMessage.error(`检查更新失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
const checkForUpdatesSilently = async () => {
  try {
    await updater.checkForUpdates();
  } catch {
    // 自动检查失败时不打断本地文件浏览。
  }
};
const installUpdate = async () => {
  try {
    await updater.installAndRelaunch();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error));
  }
};
const openReleasePage = () => void openProjectUrl(updater.releasePageUrl());
const recentFileByPath = computed(
  () => new Map(history.recentFiles.map((item) => [item.path, item])),
);

const showHistoryDialog = (kind: HistoryDialog) => {
  historyDialog.value = kind;
  if (kind === 'files') void history.loadFiles();
  else void history.loadWorkspaces();
};

const openRecentWorkspace = async (command: string) => {
  if (command === 'clear-workspaces') {
    await clearHistory('最近文件夹', () => history.clearWorkspaces());
    return;
  }
  if (!(await confirmMarkdownChanges(filePathsForTabs(tabs.tabs)))) return;
  const previousPath = workspace.workspace?.path;
  if (!(await tabs.replaceWorkspace(command))) return;
  if (workspace.workspace?.path !== previousPath) markdownEditor.clear();
  if (workspace.workspace?.path !== previousPath) search.reset();
  selectedEntry.value = null;
};

const openRecentFile = async (command: string) => {
  if (command === 'clear-files') {
    await clearHistory('浏览记录', () => history.clearFiles());
    return;
  }
  const item = recentFileByPath.value.get(command);
  if (!item) return;
  const separator = Math.max(item.path.lastIndexOf('/'), item.path.lastIndexOf('\\'));
  if (separator < 1) return;
  if (!(await confirmMarkdownChanges(filePathsForTabs(tabs.tabs)))) return;
  const previousPath = workspace.workspace?.path;
  if (!(await tabs.replaceWorkspace(item.path.slice(0, separator)))) return;
  if (workspace.workspace?.path !== previousPath) markdownEditor.clear();
  if (workspace.workspace?.path !== previousPath) search.reset();
  try {
    const file = await getFileInfo(item.path);
    selectedEntry.value = file;
    await tabs.openFile(file);
  } catch (error) {
    ElMessage.error(`文件已不可用：${error instanceof Error ? error.message : String(error)}`);
  }
};

const openHistoryItem = (path: string) => {
  const kind = historyDialog.value;
  historyDialog.value = null;
  if (kind === 'files') void openRecentFile(path);
  else void openRecentWorkspace(path);
};
const clearHistoryDialog = () => {
  if (historyDialog.value === 'files') {
    void clearHistory('浏览记录', () => history.clearFiles());
    return;
  }
  void clearHistory('最近文件夹', () => history.clearWorkspaces());
};
const removeHistoryItem = async (path: string) => {
  const isFileHistory = historyDialog.value === 'files';
  try {
    if (isFileHistory) await history.removeFile(path);
    else await history.removeWorkspace(path);
  } catch (error) {
    ElMessage.error(`删除记录失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
const openFolderFromHistory = () => {
  historyDialog.value = null;
  void chooseWorkspace();
};

const openSearchResult = async (result: FileInfo | ContentSearchResult) => {
  try {
    const file = 'lineNumber' in result ? await getFileInfo(result.path) : result;
    if (!(await openFile(file))) return;
    selectedEntry.value = file;
  } catch (error) {
    ElMessage.error(`无法打开搜索结果：${error instanceof Error ? error.message : String(error)}`);
  }
};
const openSearchDirectory = async (entry: FileInfo) => {
  try {
    await workspace.loadDirectory(entry.path);
    await openDirectory(entry.path);
  } catch (error) {
    ElMessage.error(`无法打开文件夹：${error instanceof Error ? error.message : String(error)}`);
  }
};

const samePath = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();
const refreshChangedWorkspace = async (workspacePath: string, changedPaths: string[]) => {
  if (workspace.workspace?.path !== workspacePath) return;
  const previous = preview.file;
  await workspace.refreshLoadedDirectories();
  if (!previous || !changedPaths.some((path) => samePath(path, previous.path))) return;
  try {
    const current = await getFileInfo(previous.path);
    const session = markdownEditor.sessions[previous.path];
    if (session?.saving) return;
    const baseline = session?.file ?? previous;
    if (current.size === baseline.size && current.modifiedAt === baseline.modifiedAt) return;
    if (session) {
      const diskSource = await readTextFile(previous.path);
      if (diskSource === session.source || diskSource === session.savedSource) {
        session.file = current;
        preview.updateFileMetadata(current);
        return;
      }
    }
    if (session?.dirty) {
      markdownEditor.markExternalChanged(previous.path);
      return;
    }
    await preview.preview(current);
  } catch (error) {
    preview.clear();
    preview.file = previous;
    preview.error = `正在预览的文件已不可用：${error instanceof Error ? error.message : String(error)}`;
  }
};

const reloadMarkdown = async () => {
  const previous = preview.file;
  if (!previous) return;
  try {
    markdownEditor.discardChanges(previous.path);
    await preview.preview(await getFileInfo(previous.path));
  } catch (error) {
    ElMessage.error(`重新加载失败：${error instanceof Error ? error.message : String(error)}`);
  }
};

const handleMenuAction = (action: string) => {
  switch (action) {
    case 'open-folder':
      void chooseWorkspace();
      break;
    case 'show-recent-workspaces':
      showHistoryDialog('workspaces');
      break;
    case 'show-recent-files':
      showHistoryDialog('files');
      break;
    case 'close-tab':
      closeActiveTab();
      break;
    case 'copy':
      void copySelectionOrSelectedEntry();
      break;
    case 'paste':
      void pasteEntry();
      break;
    case 'refresh':
      refresh();
      break;
    case 'search-content':
      focusWorkspaceSearch('content');
      break;
    case 'check-updates':
      void checkForUpdates();
      break;
    case 'project-home':
      void openGithub();
      break;
  }
};

const clearHistory = async (name: string, action: () => Promise<void>) => {
  try {
    await ElMessageBox.confirm(`确定清空${name}吗？此操作不会删除本地文件。`, '清空记录', {
      confirmButtonText: '清空',
      cancelButtonText: '取消',
      type: 'warning',
    });
    await action();
    ElMessage.success(`${name}已清空`);
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(`清空失败：${String(error)}`);
  }
};

let initialUpdateTimer: number | undefined;
let periodicUpdateTimer: number | undefined;
let unlistenMenu: UnlistenFn | undefined;
let unlistenFileWatch: UnlistenFn | undefined;
watch(
  [
    () => tabs.activeId,
    () => tabs.activeTab?.filePath,
    () => preview.file?.path,
    () => workspace.workspace?.path,
    () => showSearchResults.value,
  ],
  () => void revealCurrentFile(),
  { flush: 'post' },
);

onMounted(() => {
  window.addEventListener('keydown', handleKeyboardShortcut);
  void getAppVersion().then((value) => (appVersion.value = value));
  initialUpdateTimer = window.setTimeout(
    () => void checkForUpdatesSilently(),
    AUTO_UPDATE_INITIAL_DELAY_MS,
  );
  periodicUpdateTimer = window.setInterval(
    () => void checkForUpdatesSilently(),
    AUTO_UPDATE_INTERVAL_MS,
  );
  void tabs.restore();
  void appSettings.restoreFolderPaneWidth().then((width) => {
    if (width !== null) folderWidth.value = clampFolderWidth(width);
  });
  void appSettings.restoreMarkdownOutlineWidth();
  void listen<string>('menu-action', (event) => handleMenuAction(event.payload)).then(
    (unlisten) => (unlistenMenu = unlisten),
  );
  void listen<{ workspacePath: string; paths: string[] }>('workspace-files-changed', (event) => {
    void refreshChangedWorkspace(event.payload.workspacePath, event.payload.paths);
  }).then((unlisten) => (unlistenFileWatch = unlisten));
});

onUnmounted(() => {
  stopResize();
  window.removeEventListener('keydown', handleKeyboardShortcut);
  if (initialUpdateTimer !== undefined) window.clearTimeout(initialUpdateTimer);
  if (periodicUpdateTimer !== undefined) window.clearInterval(periodicUpdateTimer);
  unlistenMenu?.();
  unlistenFileWatch?.();
});
</script>

<style scoped lang="scss">
.explorer-page {
  background: #f8fafc;
  display: flex;
  flex-direction: column;
  height: 100vh;
  min-width: 1100px;
}
.toolbar {
  align-items: center;
  background: #fff;
  border-bottom: 1px solid #e1e6ed;
  display: grid;
  gap: 18px;
  grid-template-columns: auto minmax(120px, 1fr) auto;
  height: 60px;
  padding: 0 18px;
}
.toolbar-left {
  align-items: center;
  display: flex;
  gap: 9px;
  white-space: nowrap;
}
.brand {
  align-items: center;
  color: #1e3a5f;
  display: flex;
  font-size: 17px;
  font-weight: 700;
  gap: 7px;
  margin-right: 8px;
}
.brand .el-icon {
  color: #2563eb;
  font-size: 20px;
}
.path {
  color: #7b8797;
  font-family: Consolas, monospace;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.toolbar-right {
  align-items: center;
  display: flex;
  gap: 8px;
}
.toolbar-right .el-button {
  flex: 0 0 auto;
}
.app-version {
  color: #7b8797;
  font-family: Consolas, monospace;
  font-size: 12px;
  white-space: nowrap;
}
.error-bar {
  align-items: center;
  background: #fff2f0;
  color: #b42318;
  display: flex;
  font-size: 13px;
  gap: 8px;
  padding: 8px 18px;
}
.workspace-layout {
  display: grid;
  flex: 1;
  grid-template-columns: var(--folder-width) 8px minmax(360px, 1fr);
  min-height: 0;
}
.folder-pane,
.preview-pane {
  background: #fff;
  min-width: 0;
  overflow: auto;
}
.pane-resizer {
  background: #fff;
  cursor: col-resize;
  position: relative;
  touch-action: none;
}
.pane-resizer::after {
  background: #e1e6ed;
  content: '';
  inset: 0 3px;
  position: absolute;
}
.pane-resizer:hover::after {
  background: #60a5fa;
}
.pane-title {
  align-items: center;
  border-bottom: 1px solid #edf0f4;
  color: #697586;
  display: flex;
  font-size: 11px;
  font-weight: 700;
  height: 42px;
  letter-spacing: 0.04em;
  padding: 0 14px;
  text-transform: uppercase;
}
.folder-pane :deep(.tree) {
  padding: 8px 5px;
}
</style>
