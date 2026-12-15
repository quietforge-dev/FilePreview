<template>
  <div
    class="markdown-instant-editor"
    :class="{ 'has-error': error }"
    @input.capture="scheduleCaretReveal"
    @compositionend.capture="scheduleCaretReveal"
    @keydown.enter.capture="scheduleCaretReveal"
    @paste.capture="handleRichPaste"
    @copy.capture="copyPastedImages"
    @cut.capture="copyPastedImages"
    @keyup="refreshPasteImages"
    @pointerup="refreshPasteImages"
    @focusout="refreshPasteImages"
  >
    <div ref="container" class="instant-editor-host"></div>
    <el-result v-if="error" icon="error" title="即时编辑器加载失败" :sub-title="error" />
    <div v-else-if="failedPasteImages" class="paste-warning" role="status">
      {{ failedPasteImages }} 张网络图片未能下载，已保留原链接
      <button type="button" @click="failedPasteImages = 0">知道了</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type Vditor from 'vditor';
import { open } from '@tauri-apps/plugin-dialog';
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { revealInstantCaret } from '../../services/preview/instantCaret';
import { loadVditorAssets } from '../../services/preview/vditorAssets';
import { localResourcePath } from '../../services/preview/localResourcePath';
import {
  fileExtension,
  imageMimeType,
  readBinaryFile,
  toArrayBuffer,
} from '../../services/preview/helpers';
import {
  isMacMetaShortcut,
  matchTyporaShortcut,
  selectAllEditorContents,
  type TyporaShortcutAction,
} from '../../services/preview/typoraShortcuts';
import {
  copyTextToClipboard,
  readSystemClipboardContent,
  readTextFromClipboard,
} from '../../api/system';
import { downloadMarkdownImage } from '../../api/file';
import {
  applyPasteImages,
  findPasteImageLink,
  insertCodePaste,
  pasteImageDestination,
  prepareRichPaste,
  selectionInCode,
  type PasteImage,
} from '../../services/preview/instantPaste';
import type { MarkdownHeading } from '../../types/file';

const props = defineProps<{
  modelValue: string;
  documentPath: string;
  headings: MarkdownHeading[];
}>();
const emit = defineEmits<{
  'update:modelValue': [value: string];
  'active-heading-change': [id: string | null];
  save: [];
}>();
const container = ref<HTMLElement>();
const error = ref('');
let editor: Vditor | null = null;
let editorDocumentPath = '';
let editorReady = false;
let initialValue = '';
let initialSource = '';
// Vditor 可能在初始化时规范化换行，未编辑时保留原始文本。
const draftSource = (value: string) => {
  const source = restoreResourcePaths(value);
  return source === initialValue ? initialSource : source;
};
let disposed = false;
let headingObserver: IntersectionObserver | null = null;
let headingObserverFrame: number | null = null;
const imageUrls = new Map<string, string>();
// Keep aliases while Vditor undo history can restore the original placeholder DOM.
const pasteSources = new Map<string, string>();
const resolvedPasteImages = new Map<string, string>();
const pasteQueue: PasteImage[] = [];
let downloadWorkers = 0;
let clipboardRequest = 0;
const failedPasteImages = ref(0);
const loadingImages = new Map<string, Promise<void>>();
const toolbarTips: Record<string, string> = {
  headings: '标题',
  bold: '粗体',
  italic: '斜体',
  strike: '删除线',
  link: '链接',
  list: '无序列表',
  'ordered-list': '有序列表',
  check: '任务列表',
  quote: '引用',
  line: '分隔线',
  code: '代码块',
  'inline-code': '行内代码',
  table: '表格',
  undo: '撤销',
  redo: '重做',
};

const releaseImages = () => {
  for (const url of imageUrls.values()) URL.revokeObjectURL(url);
  imageUrls.clear();
  loadingImages.clear();
};

const resolveImage = async (source: string) => {
  const activeEditor = editor;
  const documentPath = props.documentPath;
  const path = localResourcePath(documentPath, source);
  if (!path) return null;
  const mimeType = imageMimeType(fileExtension(path));
  if (!mimeType) return null;
  const cached = imageUrls.get(source);
  if (cached) return cached;
  const loading = loadingImages.get(source);
  if (loading) {
    await loading;
    return imageUrls.get(source) ?? null;
  }
  const task = readBinaryFile(path)
    .then((bytes) => {
      if (disposed || editor !== activeEditor || props.documentPath !== documentPath) return;
      imageUrls.set(
        source,
        URL.createObjectURL(new Blob([toArrayBuffer(bytes)], { type: mimeType })),
      );
    })
    .catch(() => undefined)
    .finally(() => {
      if (loadingImages.get(source) === task) loadingImages.delete(source);
    });
  loadingImages.set(source, task);
  await task;
  return imageUrls.get(source) ?? null;
};

const restoreResourcePaths = (source: string) => {
  let restored = source;
  for (const [original, url] of imageUrls) restored = restored.replaceAll(url, original);
  for (const [marker, source] of pasteSources) {
    restored = restored.replaceAll(marker, () => pasteImageDestination(source));
  }
  return restored;
};

const getRelativeImagePath = (imagePath: string) => {
  const normalize = (path: string) => path.replaceAll('\\', '/');
  const documentParts = normalize(editorDocumentPath).split('/');
  documentParts.pop();
  const imageParts = normalize(imagePath).split('/');
  if (documentParts[0]?.toLowerCase() !== imageParts[0]?.toLowerCase()) return imagePath;
  let shared = 0;
  while (
    shared < documentParts.length &&
    shared < imageParts.length &&
    documentParts[shared].toLowerCase() === imageParts[shared].toLowerCase()
  ) {
    shared += 1;
  }
  return [...documentParts.slice(shared).map(() => '..'), ...imageParts.slice(shared)]
    .map((part) => (part === '..' ? part : encodeURIComponent(part)))
    .join('/');
};

const insertImage = async () => {
  const path = await open({
    multiple: false,
    filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] }],
  });
  if (typeof path !== 'string' || !editor) return;
  const alt =
    path
      .replaceAll('\\', '/')
      .split('/')
      .at(-1)
      ?.replace(/\.[^.]+$/, '') ?? '图片';
  editor.insertMD(`![${alt}](${getRelativeImagePath(path)})`);
};

const resolveRenderedImages = async () => {
  const root = container.value;
  if (!root) return;
  const images = [...root.querySelectorAll<HTMLImageElement>('.vditor-ir img[src]')];
  await Promise.all(
    images.map(async (image) => {
      const source = image.getAttribute('src');
      if (!source) return;
      const url = await resolveImage(source);
      if (url && !disposed && image.getAttribute('src') === source) image.src = url;
    }),
  );
};

const updateResolvedImages = (activeEditor: Vditor) => {
  const ir = activeEditor.vditor.ir;
  return (
    !!ir &&
    !ir.composingLock &&
    resolvedPasteImages.size > 0 &&
    applyPasteImages(ir.element, resolvedPasteImages)
  );
};

const publishValue = (value: string) => {
  if (disposed || !editor || editorDocumentPath !== props.documentPath) return;
  const source = updateResolvedImages(editor) ? editor.getValue() : value;
  emit('update:modelValue', draftSource(source));
  void resolveRenderedImages();
  scheduleHeadingObserver();
};

const refreshPasteImages = () => {
  if (editor && updateResolvedImages(editor)) publishValue(editor.getValue());
};

const runImageImports = async (activeEditor: Vditor, documentPath: string) => {
  const root = activeEditor.vditor.ir?.element;
  if (!root || downloadWorkers >= 3) return;
  const isCurrent = () =>
    !disposed && editor === activeEditor && props.documentPath === documentPath;
  downloadWorkers += 1;
  try {
    while (isCurrent()) {
      const task = pasteQueue.shift();
      if (!task) break;
      if (!findPasteImageLink(root, task.marker)) continue;
      let destination: string;
      try {
        destination = await downloadMarkdownImage(documentPath, task.source);
      } catch {
        if (isCurrent() && findPasteImageLink(root, task.marker)) failedPasteImages.value += 1;
        destination = task.source;
      }
      if (!isCurrent()) break;
      // Ignore images deleted or undone during the request. Matching by marker also survives Vditor
      // rebuilding the edited paragraph, and distinguishes identical URLs from other pastes.
      if (!findPasteImageLink(root, task.marker)) continue;
      resolvedPasteImages.set(task.marker, pasteImageDestination(destination));
      refreshPasteImages();
    }
  } finally {
    downloadWorkers -= 1;
    if (!disposed && editor && pasteQueue.length) void runImageImports(editor, editorDocumentPath);
  }
};

const insertRichPaste = (activeEditor: Vditor, html: string, text: string) => {
  if (!html.trim() && !/[\r\n]/.test(text)) return false;
  let prepared;
  try {
    prepared = prepareRichPaste(html, text, (source) => activeEditor.vditor.lute.HTML2Md(source));
  } catch {
    return false;
  }
  if (!prepared.markdown) return false;
  for (const { marker, source } of prepared.images) pasteSources.set(marker, source);
  activeEditor.insertMD(prepared.markdown);
  pasteQueue.push(...prepared.images);
  const workers = Math.min(3 - downloadWorkers, pasteQueue.length);
  for (let i = 0; i < workers; i += 1) void runImageImports(activeEditor, editorDocumentPath);
  return true;
};

const getEditorSelection = (activeEditor: Vditor) => {
  const root = activeEditor.vditor.ir?.element;
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  return root && range && root.contains(range.startContainer) && root.contains(range.endContainer)
    ? range
    : null;
};

let caretFrame: number | null = null;
const cancelCaretReveal = () => {
  if (caretFrame !== null) cancelAnimationFrame(caretFrame);
  caretFrame = null;
};
const scheduleCaretReveal = () => {
  if (caretFrame !== null) return;
  caretFrame = requestAnimationFrame(() => {
    caretFrame = null;
    const ir = editor?.vditor.ir;
    if (editorReady && ir && !ir.composingLock) revealInstantCaret(ir.element);
  });
};

const handleRichPaste = (event: ClipboardEvent) => {
  const activeEditor = editor;
  const clipboard = event.clipboardData;
  if (!activeEditor || !editorReady || !clipboard || event.defaultPrevented) return;
  const root = activeEditor.vditor.ir?.element;
  const range = getEditorSelection(activeEditor);
  if (!(event.target instanceof Node) || !root?.contains(event.target) || !range) return;
  scheduleCaretReveal();
  const text = clipboard.getData('text/plain');
  if (selectionInCode(root, range)) {
    if (!insertCodePaste(root, range, text)) return;
  } else {
    const html = clipboard.getData('text/html');
    if (!html || !insertRichPaste(activeEditor, html, text)) return;
  }
  clipboardRequest += 1;
  event.preventDefault();
  event.stopImmediatePropagation();
};

const copyPastedImages = (event: ClipboardEvent) => {
  if (!editor || !event.clipboardData || !pasteSources.size) return;
  const range = getEditorSelection(editor);
  if (!range || range.collapsed) return;
  const fragment = document.createElement('div');
  fragment.append(range.cloneContents());
  if (!fragment.innerHTML.includes('#filepreview-paste-')) return;
  const markdown = editor.vditor.lute.VditorIRDOM2Md(fragment.innerHTML).trim();
  event.clipboardData.setData('text/plain', restoreResourcePaths(markdown));
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event.type === 'cut') document.execCommand('delete');
};

const pasteFromMacClipboard = async (activeEditor: Vditor, range: Range, plainOnly: boolean) => {
  const request = ++clipboardRequest;
  const documentPath = editorDocumentPath;
  const { startContainer, startOffset, endContainer, endOffset } = range;
  const initialContent = restoreResourcePaths(activeEditor.getValue());
  const content = await readSystemClipboardContent().catch(async () => ({
    html: '',
    text: await readTextFromClipboard().catch(() => ''),
  }));
  if (
    disposed ||
    editor !== activeEditor ||
    props.documentPath !== documentPath ||
    clipboardRequest !== request
  )
    return;
  const current = getEditorSelection(activeEditor);
  if (
    !current ||
    current.startContainer !== startContainer ||
    current.startOffset !== startOffset ||
    current.endContainer !== endContainer ||
    current.endOffset !== endOffset ||
    restoreResourcePaths(activeEditor.getValue()) !== initialContent ||
    !activeEditor.vditor.ir?.element.contains(document.activeElement)
  )
    return;
  const root = activeEditor.vditor.ir.element;
  scheduleCaretReveal();
  if (selectionInCode(root, current)) {
    if (insertCodePaste(root, current, content.text)) return;
  } else if (!plainOnly && insertRichPaste(activeEditor, content.html, content.text)) return;
  if (content.text) document.execCommand('insertText', false, content.text);
};

const triggerToolbar = (action: TyporaShortcutAction) => {
  if (!editor) return false;
  if (action === 'image') {
    void insertImage();
    return true;
  }
  const toolbarElements = editor.vditor.toolbar?.elements;
  if (!toolbarElements) return false;
  if (action.startsWith('heading-')) {
    const heading = toolbarElements.headings;
    const level = action.slice('heading-'.length);
    const headingButton = heading?.firstElementChild as HTMLElement | null;
    const levelButton = heading?.querySelector(`[data-tag="h${level}"]`) as HTMLElement | null;
    if (!headingButton || !levelButton) return false;
    if (levelButton.offsetParent === null) headingButton.click();
    levelButton.click();
    return true;
  }
  const button = toolbarElements[action]?.firstElementChild as HTMLElement | null;
  if (!button) return false;
  button.click();
  return true;
};

const applyToolbarTips = () => {
  if (!editor) return;
  const elements = editor.vditor.toolbar?.elements;
  if (!elements) return;
  Object.entries(toolbarTips).forEach(([name, tip]) => {
    const button = elements[name]?.firstElementChild as HTMLElement | null;
    if (!button) return;
    button.setAttribute('aria-label', tip);
    button.setAttribute('title', tip);
  });
};

const handleKeydown = (event: KeyboardEvent) => {
  if (
    event.metaKey !== event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    (event.code === 'KeyA' || event.key.toLowerCase() === 'a')
  ) {
    const activeEditor = editor?.vditor[editor.vditor.currentMode]?.element;
    if (activeEditor) {
      event.preventDefault();
      event.stopPropagation();
      queueMicrotask(() => selectAllEditorContents(activeEditor));
    }
    return;
  }
  if (isMacMetaShortcut(event) && !event.shiftKey && !event.altKey && event.code === 'KeyC') {
    const selection = editor?.getSelection() ?? '';
    if (selection) void copyTextToClipboard(restoreResourcePaths(selection));
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (isMacMetaShortcut(event) && !event.altKey && event.code === 'KeyV' && editorReady && editor) {
    const range = getEditorSelection(editor);
    if (!range) return;
    event.preventDefault();
    event.stopPropagation();
    void pasteFromMacClipboard(editor, range, event.shiftKey);
    return;
  }
  if (isMacMetaShortcut(event) && !event.shiftKey && !event.altKey && event.code === 'KeyX') {
    const selection = editor?.getSelection() ?? '';
    event.preventDefault();
    event.stopPropagation();
    if (selection) {
      const activeEditor = editor;
      void copyTextToClipboard(restoreResourcePaths(selection))
        .then(() => {
          if (editor === activeEditor && activeEditor?.getSelection() === selection)
            activeEditor.deleteValue();
        })
        .catch(() => undefined);
    }
    return;
  }
  const shortcut = matchTyporaShortcut(event);
  if (!shortcut) return;
  if (shortcut.action === 'save') {
    event.preventDefault();
    event.stopPropagation();
    emit('save');
    return;
  }
  if (triggerToolbar(shortcut.action)) {
    event.preventDefault();
    event.stopPropagation();
  }
};

const syncCurrentValue = () => {
  return editorReady && editor ? draftSource(editor.getValue()) : null;
};

const stopObservingHeadings = () => {
  headingObserver?.disconnect();
  headingObserver = null;
  if (headingObserverFrame !== null) {
    cancelAnimationFrame(headingObserverFrame);
    headingObserverFrame = null;
  }
};

const observeHeadings = () => {
  stopObservingHeadings();
  headingObserverFrame = requestAnimationFrame(() => {
    headingObserverFrame = null;
    const root = container.value?.querySelector<HTMLElement>('.vditor-ir');
    const elements = root ? [...root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')] : [];
    if (!root || !elements.length || !props.headings.length) {
      emit('active-heading-change', null);
      return;
    }
    emit('active-heading-change', props.headings[0]?.id ?? null);
    headingObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top);
        const element = visible[0]?.target as HTMLElement | undefined;
        const index = element ? elements.indexOf(element) : -1;
        const heading = index >= 0 ? props.headings[index] : undefined;
        if (heading) emit('active-heading-change', heading.id);
      },
      { root, rootMargin: '-8% 0px -72% 0px', threshold: [0, 1] },
    );
    elements.forEach((element) => headingObserver?.observe(element));
  });
};

const scrollToHeading = (id: string) => {
  const index = props.headings.findIndex((heading) => heading.id === id);
  if (index < 0) return;
  const elements = container.value?.querySelectorAll<HTMLElement>(
    '.vditor-ir h1, .vditor-ir h2, .vditor-ir h3, .vditor-ir h4, .vditor-ir h5, .vditor-ir h6',
  );
  const element = elements?.[index];
  if (!element) return;
  element.scrollIntoView({ behavior: 'smooth', block: 'start' });
  emit('active-heading-change', id);
};

const scheduleHeadingObserver = () => {
  if (editorReady) observeHeadings();
};

defineExpose({ scrollToHeading, syncCurrentValue });

const initialize = async () => {
  if (!container.value) return;
  const path = props.documentPath;
  try {
    const { default: VditorConstructor } = await import('vditor');
    const luteUrl = await loadVditorAssets();
    if (disposed || !container.value || props.documentPath !== path) return;
    editorDocumentPath = path;
    initialSource = props.modelValue;
    const instance = new VditorConstructor(container.value, {
      _lutePath: luteUrl,
      cdn: '/vditor',
      cache: { enable: false },
      height: '100%',
      lang: 'zh_CN',
      mode: 'ir',
      minHeight: 0,
      placeholder: '开始编辑 Markdown',
      toolbar: [
        'headings',
        'bold',
        'italic',
        'strike',
        'link',
        'list',
        'ordered-list',
        'check',
        'quote',
        'line',
        'code',
        'inline-code',
        'table',
        'undo',
        'redo',
      ].map((name) => ({ name, hotkey: '', tip: toolbarTips[name] })),
      toolbarConfig: { hide: false, pin: true },
      value: props.modelValue,
      preview: {
        actions: [],
        markdown: { codeBlockPreview: false, mathBlockPreview: false },
        render: { media: { enable: false } },
        theme: { current: 'light', path: '/vditor/dist/css/content-theme' },
        hljs: { enable: false },
      },
      image: { isPreview: false },
      input: (value) => {
        if (editor === instance) publishValue(value);
      },
      after: () => {
        if (editor !== instance) return;
        initialValue = restoreResourcePaths(instance.getValue());
        editorReady = true;
        applyToolbarTips();
        void resolveRenderedImages();
        scheduleHeadingObserver();
      },
      keydown: handleKeydown,
    });
    editor = instance;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  }
};

watch(
  () => props.headings.map((heading) => heading.id).join('|'),
  () => scheduleHeadingObserver(),
);

watch(
  () => props.documentPath,
  async () => {
    cancelCaretReveal();
    editor?.destroy();
    editor = null;
    editorReady = false;
    pasteQueue.length = 0;
    pasteSources.clear();
    resolvedPasteImages.clear();
    failedPasteImages.value = 0;
    stopObservingHeadings();
    releaseImages();
    await nextTick();
    void initialize();
  },
  { flush: 'post' },
);

onMounted(() => {
  void initialize();
});

onBeforeUnmount(() => {
  disposed = true;
  cancelCaretReveal();
  stopObservingHeadings();
  editor?.destroy();
  editor = null;
  releaseImages();
});
</script>

<style scoped lang="scss">
.markdown-instant-editor {
  height: 100%;
  min-height: 0;
  overflow: hidden;
  position: relative;
}
.instant-editor-host {
  height: 100%;
  min-height: 0;
}
.markdown-instant-editor.has-error {
  .instant-editor-host {
    display: none;
  }
}
.paste-warning {
  position: absolute;
  right: 12px;
  bottom: 12px;
  z-index: 5;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border: 1px solid #f3d19e;
  border-radius: 6px;
  background: #fdf6ec;
  color: #8a5a12;
  font-size: 12px;
}
.paste-warning button {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  text-decoration: underline;
}
.markdown-instant-editor :deep(.vditor) {
  border: 0;
  height: 100% !important;
}
.markdown-instant-editor :deep(.vditor-toolbar) {
  background: #fff;
  border-bottom: 1px solid #e1e6ed;
}
.markdown-instant-editor :deep(.vditor-ir) {
  min-height: 100%;
}
.markdown-instant-editor :deep(.vditor-ir > pre.vditor-reset) {
  scroll-padding-block: 24px;
}
.markdown-instant-editor :deep(.vditor-ir > pre.vditor-reset::after) {
  min-height: 48px;
}
.markdown-instant-editor :deep(.vditor-content) {
  height: calc(100% - 38px);
}
.markdown-instant-editor.has-error {
  display: grid;
  place-items: center;
}
</style>
