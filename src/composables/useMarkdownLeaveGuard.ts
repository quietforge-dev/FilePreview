import { ElMessage, ElMessageBox } from 'element-plus';
import { useMarkdownEditorStore } from '../stores/markdownEditor';
import { usePreviewStore } from '../stores/preview';

export const useMarkdownLeaveGuard = (syncDraft: () => void) => {
  const editor = useMarkdownEditorStore();
  const preview = usePreviewStore();
  let prompting = false;
  return async (paths: string[]) => {
    if (prompting) return false;
    syncDraft();
    const candidates = [...new Set(paths)];
    if (candidates.some((path) => editor.sessions[path]?.saving)) {
      ElMessage.warning('文件正在保存，请稍后重试');
      return false;
    }
    const dirty = candidates.filter((path) => editor.sessions[path]?.dirty);
    if (!dirty.length) return true;
    const conflicts = new Set(dirty.filter((path) => editor.sessions[path].externalChanged));
    const target =
      dirty.length === 1 ? `“${editor.sessions[dirty[0]].file.name}”` : `${dirty.length} 个文件`;
    prompting = true;
    try {
      try {
        await ElMessageBox.confirm(
          conflicts.size
            ? `${target} 有未保存的修改，保存将覆盖外部修改。是否继续？`
            : `${target} 有未保存的修改，是否保存？`,
          '未保存的修改',
          {
            confirmButtonText: conflicts.size ? '覆盖保存' : '保存',
            cancelButtonText: '不保存',
            distinguishCancelAndClose: true,
            closeOnClickModal: false,
            type: 'warning',
          },
        );
      } catch (reason) {
        if (reason !== 'cancel') return false;
        dirty.forEach((path) => editor.discardChanges(path));
        return true;
      }
      syncDraft();
      for (const path of dirty) {
        const saved = await editor.save(path, conflicts.has(path));
        if (!saved) return false;
        preview.updateFileMetadata(saved);
      }
      syncDraft();
      if (candidates.some((path) => editor.sessions[path]?.dirty)) {
        ElMessage.warning('保存期间有新的修改，请确认后再离开');
        return false;
      }
      return true;
    } catch (error) {
      ElMessage.error(`保存失败：${error instanceof Error ? error.message : String(error)}`);
      return false;
    } finally {
      prompting = false;
    }
  };
};
