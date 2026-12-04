<template>
  <div ref="container" class="markdown-instant-editor" :class="{ 'has-error': error }">
    <el-result v-if="error" icon="error" title="即时编辑器加载失败" :sub-title="error" />
  </div>
</template>

<script setup lang="ts">
import type Vditor from 'vditor';
import { open } from '@tauri-apps/plugin-dialog';
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { loadVditorAssets } from '../../services/preview/vditorAssets';
import { localResourcePath } from '../../services/preview/localResourcePath';
import {
  fileExtension,
  imageMimeType,
  readBinaryFile,
  toArrayBuffer,
} from '../../services/preview/helpers';
import {
  matchTyporaShortcut,
  type TyporaShortcutAction,
} from '../../services/preview/typoraShortcuts';
import { copyTextToClipboard, readTextFromClipboard } from '../../api/system';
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
let syncing = false;
let editorReady = false;
let disposed = false;
let lastEmittedSource: string | null = null;
let headingObserver: IntersectionObserver | null = null;
let headingObserverFrame: number | null = null;
const imageUrls = new Map<string, string>();
const loadingImages = new Map<string, Promise<void>>();
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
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
  const path = localResourcePath(props.documentPath, source);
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
      if (disposed) return;
      imageUrls.set(
        source,
        URL.createObjectURL(new Blob([toArrayBuffer(bytes)], { type: mimeType })),
      );
    })
    .catch(() => undefined)
    .finally(() => loadingImages.delete(source));
  loadingImages.set(source, task);
  await task;
  return imageUrls.get(source) ?? null;
};

const restoreResourcePaths = (source: string) => {
  let restored = source;
  for (const [original, url] of imageUrls) restored = restored.replaceAll(url, original);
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
    isMac &&
    event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    event.code === 'KeyC'
  ) {
    const selection = editor?.getSelection() ?? '';
    if (selection) void copyTextToClipboard(selection);
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (
    isMac &&
    event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    event.code === 'KeyV'
  ) {
    event.preventDefault();
    event.stopPropagation();
    void readTextFromClipboard()
      .then((text) => {
        if (!editor || !text) return;
        if (editor.getSelection()) editor.deleteValue();
        editor.insertValue(text);
      })
      .catch(() => undefined);
    return;
  }
  if (
    isMac &&
    event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    event.code === 'KeyX'
  ) {
    const selection = editor?.getSelection() ?? '';
    event.preventDefault();
    event.stopPropagation();
    if (selection) {
      const activeEditor = editor;
      void copyTextToClipboard(selection)
        .then(() => {
          if (editor === activeEditor && activeEditor?.getSelection() === selection)
            activeEditor.deleteValue();
        })
        .catch(() => undefined);
    }
    return;
  }
  const shortcut = matchTyporaShortcut(event, isMac);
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
  return editor ? restoreResourcePaths(editor.getValue()) : null;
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
  try {
    const { default: VditorConstructor } = await import('vditor');
    const luteUrl = await loadVditorAssets();
    if (disposed || !container.value) return;
    editorDocumentPath = props.documentPath;
    editor = new VditorConstructor(container.value, {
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
        const source = restoreResourcePaths(value);
        lastEmittedSource = source;
        emit('update:modelValue', source);
        void resolveRenderedImages();
        scheduleHeadingObserver();
      },
      after: () => {
        editorReady = true;
        applyToolbarTips();
        if (editor && restoreResourcePaths(editor.getValue()) !== props.modelValue) {
          syncing = true;
          editor.setValue(props.modelValue);
          syncing = false;
        }
        void resolveRenderedImages();
        scheduleHeadingObserver();
      },
      keydown: handleKeydown,
    });
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  }
};

watch(
  () => props.modelValue,
  async (value) => {
    if (value === lastEmittedSource) {
      lastEmittedSource = null;
      return;
    }
    if (!editor || !editorReady || syncing || restoreResourcePaths(editor.getValue()) === value)
      return;
    syncing = true;
    try {
      editor.setValue(value);
      await nextTick();
      await resolveRenderedImages();
      scheduleHeadingObserver();
    } finally {
      syncing = false;
    }
  },
);

watch(
  () => props.headings.map((heading) => heading.id).join('|'),
  () => scheduleHeadingObserver(),
);

watch(
  () => props.documentPath,
  async () => {
    editor?.destroy();
    editor = null;
    editorReady = false;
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
  padding-bottom: 80px;
}
.markdown-instant-editor :deep(.vditor-content) {
  height: calc(100% - 38px);
}
.markdown-instant-editor.has-error {
  display: grid;
  place-items: center;
}
</style>
