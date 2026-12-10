import { invoke } from '@tauri-apps/api/core';
import type { SessionTab } from '../types/session';

export const listSessionTabs = () => invoke<SessionTab[]>('list_session_tabs');

export const saveSessionTabs = (tabs: SessionTab[]) => invoke<void>('save_session_tabs', { tabs });

export const getWorkspaceSession = (workspacePath: string) =>
  invoke<SessionTab[] | null>('get_workspace_session', { workspacePath });

export const saveWorkspaceSession = (
  workspacePath: string,
  workspaceName: string,
  tabs: SessionTab[],
) => invoke<void>('save_workspace_session', { workspacePath, workspaceName, tabs });
