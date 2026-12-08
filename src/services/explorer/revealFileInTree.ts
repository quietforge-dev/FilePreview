interface RevealFileInTreeOptions {
  filePath: string | undefined;
  searchResultsVisible: boolean;
  clearSearch: () => void;
  nextTick: () => Promise<unknown>;
  revealPath: (filePath: string) => void | Promise<void>;
}

export const revealFileInTree = async (
  options: RevealFileInTreeOptions,
  clearSearchBeforeReveal = false,
) => {
  const { filePath, searchResultsVisible, clearSearch, nextTick, revealPath } = options;
  if (!filePath) return;
  if (clearSearchBeforeReveal && searchResultsVisible) clearSearch();
  await nextTick();
  await revealPath(filePath);
};
