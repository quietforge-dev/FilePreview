export type TyporaShortcutAction =
  | 'save'
  | 'bold'
  | 'italic'
  | 'strike'
  | 'inline-code'
  | 'link'
  | 'image'
  | 'table'
  | 'code'
  | 'quote'
  | 'ordered-list'
  | 'list'
  | 'undo'
  | 'redo'
  | `heading-${number}`;

export interface TyporaShortcut {
  action: TyporaShortcutAction;
  code: string;
  shift?: boolean;
  alt?: boolean;
  macCode?: string;
  macShift?: boolean;
  macAlt?: boolean;
}

export const typoraShortcuts: TyporaShortcut[] = [
  { action: 'save', code: 'KeyS' },
  { action: 'bold', code: 'KeyB' },
  { action: 'italic', code: 'KeyI' },
  { action: 'strike', code: 'Digit5', shift: true, macCode: 'KeyX', macShift: false, macAlt: true },
  { action: 'inline-code', code: 'Backquote', shift: true },
  { action: 'link', code: 'KeyK' },
  { action: 'image', code: 'KeyI', shift: true },
  { action: 'table', code: 'KeyT' },
  { action: 'code', code: 'KeyK', shift: true },
  { action: 'quote', code: 'KeyQ', shift: true, macShift: false, macAlt: true },
  {
    action: 'ordered-list',
    code: 'BracketLeft',
    shift: true,
    macCode: 'KeyO',
    macShift: false,
    macAlt: true,
  },
  {
    action: 'list',
    code: 'BracketRight',
    shift: true,
    macCode: 'KeyU',
    macShift: false,
    macAlt: true,
  },
  { action: 'undo', code: 'KeyZ' },
  { action: 'redo', code: 'KeyY', macCode: 'KeyZ', macShift: true },
  ...Array.from({ length: 6 }, (_, index) => ({
    action: `heading-${index + 1}` as const,
    code: `Digit${index + 1}`,
    macAlt: false,
    shift: false,
  })),
];

export const isMacMetaShortcut = (event: KeyboardEvent) => event.metaKey && !event.ctrlKey;

export const selectAllEditorContents = (element: HTMLElement) => {
  const selection = window.getSelection();
  if (!selection) return false;
  const range = document.createRange();
  range.selectNodeContents(element);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
};

const selectAllTarget = (editor: HTMLElement) => {
  const selection = editor.ownerDocument.getSelection();
  if (!selection?.rangeCount) return editor;
  const common = selection.getRangeAt(0).commonAncestorContainer;
  const element = common instanceof Element ? common : common.parentElement;
  const block = element?.closest('[data-type="code-block"]');
  if (!block || !editor.contains(block)) return editor;

  // Vditor IR 同时保留可编辑源码和高亮预览，不能选中预览副本或围栏。
  return block.querySelector<HTMLElement>('pre:not(.vditor-ir__preview) > code') ?? editor;
};

export const handleSelectAllShortcut = (event: KeyboardEvent, editor?: HTMLElement) => {
  if (
    !editor ||
    event.isComposing ||
    event.metaKey === event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    (event.code !== 'KeyA' && event.key.toLowerCase() !== 'a')
  )
    return false;

  event.preventDefault();
  event.stopPropagation();
  const target = selectAllTarget(editor);
  queueMicrotask(() => selectAllEditorContents(target));
  return true;
};

export const matchTyporaShortcut = (event: KeyboardEvent) => {
  if (event.isComposing) return undefined;
  const mac = isMacMetaShortcut(event);
  return typoraShortcuts.find((shortcut) => {
    const code = mac ? (shortcut.macCode ?? shortcut.code) : shortcut.code;
    const shift = mac ? (shortcut.macShift ?? shortcut.shift ?? false) : (shortcut.shift ?? false);
    const alt = mac ? (shortcut.macAlt ?? shortcut.alt ?? false) : (shortcut.alt ?? false);
    const meta = mac;
    const ctrl = !mac;
    return (
      event.code === code &&
      event.shiftKey === shift &&
      event.altKey === alt &&
      event.metaKey === meta &&
      event.ctrlKey === ctrl
    );
  });
};

export const shortcutLabel = (shortcut: TyporaShortcut, mac: boolean) => {
  const code = mac ? (shortcut.macCode ?? shortcut.code) : shortcut.code;
  const key = code
    .replace(/^Key|^Digit/, '')
    .replace('Backquote', '`')
    .replace('BracketLeft', '[')
    .replace('BracketRight', ']')
    .replace('Slash', '/')
    .replace('Equal', '=')
    .replace('Minus', '-');
  const keys: string[] = [];
  keys.push(mac ? '⌘' : 'Ctrl');
  if (mac ? (shortcut.macAlt ?? shortcut.alt) : shortcut.alt) keys.push(mac ? '⌥' : 'Alt');
  if (mac ? (shortcut.macShift ?? shortcut.shift) : shortcut.shift) keys.push(mac ? '⇧' : 'Shift');
  keys.push(key);
  return keys.join(mac ? '' : '+');
};
