import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFileInfo, listDirectory, openWorkspace } from '../api/file';
import { listRecentFiles, listRecentWorkspaces, recordBrowsedFile } from '../api/history';
import {
  getWorkspaceSession,
  listSessionTabs,
  saveSessionTabs,
  saveWorkspaceSession,
} from '../api/session';
import type { FileInfo } from '../types/file';
import type { SessionTab } from '../types/session';
import { usePreviewStore } from './preview';
import { useTabsStore } from './tabs';
import { useWorkspaceStore } from './workspace';

vi.mock('../api/file');
vi.mock('../api/history');
vi.mock('../api/session');
vi.mock('../services/preview/PreviewManager', () => ({
  previewManager: { render: vi.fn().mockResolvedValue({ kind: 'unsupported' }) },
}));

const workspacePath = '/workspace';
const file = (number: number): FileInfo => ({
  path: `${workspacePath}/${number}.md`,
  name: `${number}.md`,
  extension: 'md',
  size: 0,
  modifiedAt: null,
  isDirectory: false,
});
const workspaceFile = (path: string, number: number): FileInfo => ({
  ...file(number),
  path: `${path}/${number}.md`,
  name: `${number}.md`,
});

const savedFileTab = (position: number, active: boolean): SessionTab => ({
  id: `file-${position}`,
  kind: 'file',
  workspacePath,
  workspaceName: 'workspace',
  filePath: file(position).path,
  fileName: file(position).name,
  fileExtension: 'md',
  currentDirectory: workspacePath,
  position,
  active,
});

beforeEach(() => {
  setActivePinia(createPinia());
  vi.resetAllMocks();
  vi.mocked(openWorkspace).mockImplementation(async (path) => ({ path, name: path.slice(1) }));
  vi.mocked(listDirectory).mockResolvedValue([]);
  vi.mocked(listRecentWorkspaces).mockResolvedValue([]);
  vi.mocked(listRecentFiles).mockResolvedValue([]);
  vi.mocked(recordBrowsedFile).mockResolvedValue(undefined);
  vi.mocked(getFileInfo).mockImplementation(async (path) => {
    const name = path.split('/').at(-1) ?? path;
    return { ...file(Number(name.replace('.md', ''))), path, name };
  });
  vi.mocked(saveSessionTabs).mockResolvedValue(undefined);
  const workspaceSessions = new Map<string, SessionTab[]>();
  vi.mocked(getWorkspaceSession).mockImplementation(async (path) =>
    workspaceSessions.has(path) ? structuredClone(workspaceSessions.get(path)!) : null,
  );
  vi.mocked(saveWorkspaceSession).mockImplementation(async (path, _name, tabs) => {
    workspaceSessions.set(path, structuredClone(tabs));
  });
});

describe('tabs store', () => {
  it('retains the latest six tabs in opening order and saves only those tabs', async () => {
    const tabs = useTabsStore();
    await tabs.openWorkspace(workspacePath);
    for (let number = 1; number <= 7; number++) {
      await tabs.openFile(file(number));
    }

    expect(tabs.tabs.map((tab) => tab.fileName)).toEqual([
      '2.md',
      '3.md',
      '4.md',
      '5.md',
      '6.md',
      '7.md',
    ]);
    expect(tabs.activeTab?.filePath).toBe(file(7).path);
    expect(vi.mocked(saveSessionTabs).mock.lastCall?.[0]).toEqual(tabs.tabs);
    expect(tabs.tabs.map((tab) => tab.position)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('activates an existing tab without reordering or evicting any tab', async () => {
    const tabs = useTabsStore();
    await tabs.openWorkspace(workspacePath);
    for (let number = 1; number <= 5; number++) {
      await tabs.openFile(file(number));
    }
    const ids = tabs.tabs.map((tab) => tab.id);

    await tabs.openFile(file(1));

    expect(tabs.tabs.map((tab) => tab.id)).toEqual(ids);
    expect(tabs.activeTab?.filePath).toBe(file(1).path);
  });

  it('restores each project tabs and last active file when switching between projects', async () => {
    const tabs = useTabsStore();
    await tabs.replaceWorkspace('/project-a');
    await tabs.openFile(workspaceFile('/project-a', 1));
    await tabs.openFile(workspaceFile('/project-a', 2));

    await tabs.replaceWorkspace('/project-b');
    await tabs.openFile(workspaceFile('/project-b', 3));
    await tabs.openFile(workspaceFile('/project-b', 4));

    await tabs.replaceWorkspace('/project-a');
    expect(tabs.tabs.map((tab) => tab.fileName)).toEqual([null, '1.md', '2.md']);
    expect(tabs.activeTab?.filePath).toBe('/project-a/2.md');
    expect(usePreviewStore().file?.path).toBe('/project-a/2.md');

    await tabs.replaceWorkspace('/project-b');
    expect(tabs.tabs.map((tab) => tab.fileName)).toEqual([null, '3.md', '4.md']);
    expect(tabs.activeTab?.filePath).toBe('/project-b/4.md');
    expect(usePreviewStore().file?.path).toBe('/project-b/4.md');
  });

  it('keeps legacy global-session tabs available on the first switch after upgrade', async () => {
    vi.mocked(listSessionTabs).mockResolvedValue([
      {
        ...savedFileTab(1, true),
        workspacePath: '/project-a',
        workspaceName: 'project-a',
        filePath: '/project-a/1.md',
      },
      {
        ...savedFileTab(2, false),
        workspacePath: '/project-b',
        workspaceName: 'project-b',
        filePath: '/project-b/2.md',
      },
    ]);
    const tabs = useTabsStore();

    await tabs.restore();
    await tabs.replaceWorkspace('/project-b');

    expect(tabs.tabs.map((tab) => tab.filePath)).toEqual(['/project-b/2.md']);
    expect(tabs.activeTab?.filePath).toBe('/project-b/2.md');
    expect(usePreviewStore().file?.path).toBe('/project-b/2.md');
  });

  it('restores an explicitly empty tab list instead of recreating a workspace tab', async () => {
    const tabs = useTabsStore();
    await tabs.replaceWorkspace('/project-a');
    await tabs.closeAll();

    await tabs.replaceWorkspace('/project-b');
    await tabs.replaceWorkspace('/project-a');

    expect(tabs.tabs).toEqual([]);
    expect(tabs.activeId).toBe('');
  });

  it.each([
    { savedActive: 0, nextActive: 7 },
    { savedActive: 3, nextActive: 3 },
  ])(
    'trims a legacy session and restores file $nextActive when file $savedActive was active',
    async ({ savedActive, nextActive }) => {
      vi.mocked(listSessionTabs).mockResolvedValue(
        Array.from({ length: 8 }, (_, position) =>
          savedFileTab(position, position === savedActive),
        ),
      );
      const tabs = useTabsStore();

      await tabs.restore();

      expect(tabs.tabs.map((tab) => tab.id)).toEqual([
        'file-2',
        'file-3',
        'file-4',
        'file-5',
        'file-6',
        'file-7',
      ]);
      expect(tabs.activeId).toBe(`file-${nextActive}`);
      expect(usePreviewStore().file?.path).toBe(file(nextActive).path);
      expect(tabs.tabs.filter((tab) => tab.active).map((tab) => tab.id)).toEqual([tabs.activeId]);
      expect(vi.mocked(saveSessionTabs).mock.lastCall?.[0]).toEqual(tabs.tabs);
    },
  );

  it('falls back to the workspace root when a restored tab points to a missing directory', async () => {
    const active = {
      ...savedFileTab(4, true),
      currentDirectory: `${workspacePath}/deleted-folder`,
    };
    vi.mocked(listSessionTabs).mockResolvedValue([active]);
    vi.mocked(listDirectory).mockImplementation(async (path) => {
      if (path === `${workspacePath}/deleted-folder`) throw new Error('No such file or directory');
      return [];
    });
    const tabs = useTabsStore();

    await tabs.restore();

    expect(useWorkspaceStore().currentDirectory).toBe(workspacePath);
    expect(useWorkspaceStore().error).toBe('');
    expect(tabs.activeTab?.currentDirectory).toBe(workspacePath);
    expect(vi.mocked(saveSessionTabs).mock.lastCall?.[0][0].currentDirectory).toBe(workspacePath);
  });
});
