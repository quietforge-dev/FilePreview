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
  it('does not move the tree unless reveal was explicitly requested', async () => {
    const options = createOptions();

    await revealFileInTree(options);

    expect(options.clearSearch).not.toHaveBeenCalled();
    expect(options.nextTick).not.toHaveBeenCalled();
    expect(options.revealPath).not.toHaveBeenCalled();
  });

  it('clears active search results and locates the current file on request', async () => {
    const options = createOptions();

    await revealFileInTree(options, { explicit: true, clearSearch: true });

    expect(options.clearSearch).toHaveBeenCalledOnce();
    expect(options.revealPath).toHaveBeenCalledWith('/workspace/readme.md');
  });
});
