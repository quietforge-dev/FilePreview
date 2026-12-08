import { describe, expect, it, vi } from 'vitest';
import { revealFileInTree } from './revealFileInTree';

const createOptions = () => ({
  filePath: '/workspace/readme.md',
  searchResultsVisible: true,
  clearSearch: vi.fn(),
  nextTick: vi.fn().mockResolvedValue(undefined),
  revealPath: vi.fn(),
});

describe('revealFileInTree', () => {
  it('preserves active search results during automatic file reveal', async () => {
    const options = createOptions();

    await revealFileInTree(options);

    expect(options.clearSearch).not.toHaveBeenCalled();
    expect(options.revealPath).toHaveBeenCalledWith('/workspace/readme.md');
  });

  it('clears active search results when explicitly locating the current file', async () => {
    const options = createOptions();

    await revealFileInTree(options, true);

    expect(options.clearSearch).toHaveBeenCalledOnce();
    expect(options.revealPath).toHaveBeenCalledWith('/workspace/readme.md');
  });
});
