import { watch, type WatchStopHandle } from 'vue';
import type { FileInfo } from '../types/file';

/**
 * Keep the editor session synchronized with loaded Markdown content only.
 * FileInfo metadata changes (for example, after saving) must not replay stale preview text.
 */
export const watchMarkdownSessionSource = (
  getFile: () => FileInfo | null,
  getSource: () => string | null,
  ensureSession: (file: FileInfo, source: string) => void,
): WatchStopHandle =>
  watch(
    [() => getFile()?.path, getSource],
    ([filePath, source]) => {
      const file = getFile();
      if (!file || file.path !== filePath || source === null) return;
      ensureSession(file, source);
    },
    { immediate: true },
  );
