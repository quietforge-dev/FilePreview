// 只调整 Vditor 内部滚动，不能让外层页面或左侧目录跟着移动。
export const revealInstantCaret = (root: HTMLElement) => {
  const selection = root.ownerDocument.getSelection();
  if (!root.contains(root.ownerDocument.activeElement) || !selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (!range.collapsed || !root.contains(range.startContainer)) return;

  let caret = range.getBoundingClientRect();
  // 代码块换行处的折叠 Range 可能没有高度。只测量相邻字符，不改动选区。
  const node = range.startContainer;
  if (!caret.height && node instanceof Text) {
    const offset = range.startOffset;
    const probe = range.cloneRange();
    if (offset < node.length) probe.setEnd(node, offset + 1);
    else if (offset > 0) probe.setStart(node, offset - 1);
    caret = probe.getBoundingClientRect();
    if (caret.height && offset === node.length && node.data.endsWith('\n')) {
      const line =
        parseFloat(getComputedStyle(node.parentElement ?? root).lineHeight) || caret.height;
      caret = new DOMRect(caret.x, caret.y + line, 0, caret.height);
    }
  }
  // 回车后的空段落（<p><br></p>）可能没有 Range 矩形。
  if (!caret.height) {
    const parent = node instanceof Element ? node : node.parentElement;
    if (!parent || parent === root) return;
    const box = parent.getBoundingClientRect();
    if (!box.height) return;
    const line = parseFloat(getComputedStyle(parent).lineHeight) || 24;
    // 多行段落的边界不是光标位置，避免在段落中间跳到结尾。
    if (box.height > line * 1.5) return;
    caret = box;
  }
  const viewport = root.getBoundingClientRect();
  const margin = Math.min(24, Math.max(0, (viewport.height - caret.height) / 2));
  if (caret.bottom > viewport.bottom - margin) {
    root.scrollTop += Math.ceil(caret.bottom - viewport.bottom + margin);
  } else if (caret.top < viewport.top + margin) {
    root.scrollTop -= Math.ceil(viewport.top + margin - caret.top);
  }
};
