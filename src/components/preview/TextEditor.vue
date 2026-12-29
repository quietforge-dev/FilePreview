<template><div ref="container" class="text-editor" /></template>

<script setup lang="ts">
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { searchKeymap } from '@codemirror/search';
import { EditorState } from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder,
} from '@codemirror/view';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { copyTextToClipboard, readTextFromClipboard } from '../../api/system';

const props = defineProps<{ modelValue: string }>();
const emit = defineEmits<{
  'update:modelValue': [value: string];
  save: [];
}>();
const container = ref<HTMLElement>();
let editor: EditorView | null = null;
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

const copySelection = (view: EditorView) => {
  const ranges = view.state.selection.ranges.filter((range) => !range.empty);
  if (!ranges.length) return false;
  void copyTextToClipboard(
    ranges.map((range) => view.state.sliceDoc(range.from, range.to)).join('\n'),
  );
  return true;
};

const pasteFromClipboard = (view: EditorView) => {
  void readTextFromClipboard()
    .then((text) => {
      if (text) view.dispatch(view.state.replaceSelection(text));
    })
    .catch(() => undefined);
  return true;
};

const cutSelection = (view: EditorView) => {
  const ranges = view.state.selection.ranges.filter((range) => !range.empty);
  if (!ranges.length) return false;
  const state = view.state;
  const text = ranges.map((range) => state.sliceDoc(range.from, range.to)).join('\n');
  void copyTextToClipboard(text).then(() => {
    if (editor !== view || view.state !== state) return;
    view.dispatch({ changes: ranges.map(({ from, to }) => ({ from, to, insert: '' })) });
  });
  return true;
};

onMounted(() => {
  if (!container.value) return;
  const state = EditorState.create({
    doc: props.modelValue,
    extensions: [
      lineNumbers(),
      highlightActiveLineGutter(),
      drawSelection(),
      history(),
      bracketMatching(),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      highlightActiveLine(),
      EditorView.lineWrapping,
      placeholder('开始编辑文本'),
      keymap.of([
        indentWithTab,
        ...(isMac
          ? [
              { key: 'Mod-c', run: copySelection },
              { key: 'Mod-x', run: cutSelection },
              { key: 'Mod-v', run: pasteFromClipboard },
            ]
          : []),
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeymap,
        {
          key: 'Mod-s',
          run: () => {
            emit('save');
            return true;
          },
        },
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) emit('update:modelValue', update.state.doc.toString());
      }),
      EditorView.theme({
        '&': { height: '100%', fontSize: '14px' },
        '.cm-scroller': { fontFamily: 'Consolas, "Courier New", monospace', overflow: 'auto' },
        '.cm-content': { padding: '16px 0 48px' },
        '.cm-gutters': { backgroundColor: '#f8fafc', borderRight: '1px solid #e6eaf0' },
      }),
    ],
  });
  editor = new EditorView({ state, parent: container.value });
});

watch(
  () => props.modelValue,
  (value) => {
    if (!editor || editor.state.doc.toString() === value) return;
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: value },
    });
  },
);

onBeforeUnmount(() => editor?.destroy());
</script>

<style scoped lang="scss">
.text-editor {
  height: 100%;
  min-height: 0;
}
</style>
