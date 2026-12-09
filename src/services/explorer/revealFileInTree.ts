interface RevealFileInTreeOptions {
  filePath: string | undefined;
  searchResultsVisible: boolean;
  clearSearch: () => void;
  nextTick: () => Promise<unknown>;
  revealPath: (filePath: string) => void | Promise<void>;
}

export const revealFileInTree = async (
  options: RevealFileInTreeOptions,
  request: { explicit: boolean; clearSearch?: boolean } = { explicit: false },
) => {
  const { filePath, searchResultsVisible, clearSearch, nextTick, revealPath } = options;
  if (!request.explicit || !filePath) return;
  if (request.clearSearch && searchResultsVisible) clearSearch();
  await nextTick();
  await revealPath(filePath);
};
