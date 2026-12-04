<template>
  <aside
    ref="outline"
    class="markdown-outline"
    :class="{ collapsed, resizing: isResizing }"
    :style="{ flexBasis: collapsed ? '38px' : `${outlineWidth}px` }"
  >
    <div v-if="!collapsed" class="outline-header">文档大纲</div>
    <nav v-if="!collapsed" aria-label="文档大纲">
      <button
        v-for="heading in headings"
        :key="heading.id"
        class="outline-item"
        :class="{ active: heading.id === activeId }"
        :style="{ paddingLeft: `${12 + (heading.depth - minimumDepth) * 14}px` }"
        :title="heading.text"
        type="button"
        @click="emit('navigate', heading.id)"
      >
        {{ heading.text }}
      </button>
    </nav>
    <el-tooltip :content="collapsed ? '展开文档大纲' : '收起文档大纲'" placement="right">
      <button
        class="outline-toggle"
        type="button"
        :aria-label="collapsed ? '展开文档大纲' : '收起文档大纲'"
        @click="collapsed = !collapsed"
      >
        <component :is="collapsed ? PanelLeftOpen : PanelLeftClose" :size="16" />
      </button>
    </el-tooltip>
    <div
      v-if="!collapsed"
      ref="resizer"
      class="outline-resizer"
      role="separator"
      aria-label="调整文档大纲宽度"
      aria-orientation="vertical"
      aria-valuemin="160"
      :aria-valuenow="outlineWidth"
      aria-valuemax="480"
      tabindex="0"
      @pointerdown="startResize"
      @pointermove="resizeOutline"
      @pointerup="stopResize"
      @pointercancel="stopResize"
      @keydown="resizeWithKeyboard"
    />
  </aside>
</template>

<script setup lang="ts">
import { PanelLeftClose, PanelLeftOpen } from 'lucide-vue-next';
import { computed, onBeforeUnmount, ref } from 'vue';
import { useAppSettingsStore } from '../../stores/appSettings';
import type { MarkdownHeading } from '../../types/file';

const props = defineProps<{ headings: MarkdownHeading[]; activeId: string | null }>();
const emit = defineEmits<{ navigate: [id: string] }>();
const collapsed = ref(false);
const outline = ref<HTMLElement | null>(null);
const resizer = ref<HTMLElement | null>(null);
const draggedWidth = ref<number | null>(null);
const isResizing = ref(false);
let activePointerId: number | null = null;
const appSettings = useAppSettingsStore();
const MIN_OUTLINE_WIDTH = 160;
const MAX_OUTLINE_WIDTH = 480;
const MIN_CONTENT_WIDTH = 180;
const minimumDepth = computed(() => Math.min(...props.headings.map((heading) => heading.depth)));
const outlineWidth = computed(() =>
  clampOutlineWidth(draggedWidth.value ?? appSettings.markdownOutlineWidth ?? 220),
);

const clampOutlineWidth = (width: number) => {
  const containerWidth = outline.value?.parentElement?.clientWidth ?? MAX_OUTLINE_WIDTH;
  const maxWidth = Math.max(
    MIN_OUTLINE_WIDTH,
    Math.min(MAX_OUTLINE_WIDTH, containerWidth - MIN_CONTENT_WIDTH),
  );
  return Math.max(MIN_OUTLINE_WIDTH, Math.min(maxWidth, width));
};

const resizeOutline = (event: PointerEvent) => {
  if (!isResizing.value || !outline.value || event.pointerId !== activePointerId) return;
  draggedWidth.value = clampOutlineWidth(
    event.clientX - outline.value.getBoundingClientRect().left,
  );
};

const stopResize = (event?: PointerEvent) => {
  if (!isResizing.value || (event && event.pointerId !== activePointerId)) return;
  const width = outlineWidth.value;
  isResizing.value = false;
  activePointerId = null;
  document.documentElement.style.cursor = '';
  draggedWidth.value = null;
  void appSettings.saveMarkdownOutlineWidth(width);
};

const startResize = (event: PointerEvent) => {
  if (event.button !== 0) return;
  event.preventDefault();
  activePointerId = event.pointerId;
  resizer.value?.setPointerCapture(event.pointerId);
  isResizing.value = true;
  document.documentElement.style.cursor = 'col-resize';
};

const resizeWithKeyboard = (event: KeyboardEvent) => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  void appSettings.saveMarkdownOutlineWidth(
    clampOutlineWidth(outlineWidth.value + (event.key === 'ArrowRight' ? 12 : -12)),
  );
};

onBeforeUnmount(stopResize);
</script>

<style scoped lang="scss">
.markdown-outline {
  align-self: stretch;
  background: #f8fafc;
  border-right: 1px solid #e1e6ed;
  box-sizing: border-box;
  flex: 0 0 220px;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 8px;
  position: relative;
  transition: flex-basis 0.18s ease;
}
.markdown-outline.resizing {
  transition: none;
}
.markdown-outline.collapsed {
  flex-basis: 38px;
  overflow: hidden;
  padding: 8px 5px;
}
.outline-resizer {
  bottom: 0;
  cursor: col-resize;
  position: absolute;
  right: 0;
  touch-action: none;
  top: 0;
  width: 8px;
  z-index: 1;
}
.outline-resizer::after {
  background: #e1e6ed;
  content: '';
  inset: 0 3px;
  position: absolute;
}
.outline-resizer:hover::after,
.outline-resizer:focus-visible::after {
  background: #60a5fa;
}
.outline-header {
  color: #526071;
  font-size: 12px;
  font-weight: 600;
  padding: 0 8px 9px;
}
.markdown-outline nav {
  display: grid;
  gap: 2px;
}
.outline-item {
  background: transparent;
  border: 0;
  border-radius: 4px;
  color: #5b6878;
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  line-height: 1.35;
  overflow: hidden;
  padding-bottom: 6px;
  padding-right: 8px;
  padding-top: 6px;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
  width: 100%;
}
.outline-item:hover {
  background: #eaf2ff;
  color: #1d4ed8;
}
.outline-item.active {
  background: #dbeafe;
  color: #1d4ed8;
  font-weight: 600;
}
.outline-toggle {
  align-items: center;
  background: transparent;
  border: 0;
  border-radius: 4px;
  color: #64748b;
  cursor: pointer;
  display: flex;
  height: 28px;
  justify-content: center;
  margin: 10px 4px 0;
  padding: 0;
  width: 28px;
}
.outline-toggle:hover {
  background: #eaf2ff;
  color: #1d4ed8;
}
</style>
