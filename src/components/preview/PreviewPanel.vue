<template>
  <section class="preview-panel">
    <header class="preview-header">
      <span>{{ file?.name ?? '预览' }}{{ markdownSession?.dirty ? ' *' : '' }}</span>
      <div class="preview-actions">
        <span v-if="markdownSession?.saving" class="save-status">正在保存</span>
        <span v-else-if="markdownSession && !markdownSession.dirty" class="save-status saved-status"
          >已保存</span
        >
        <el-tooltip
          v-else-if="markdownSession?.saveError"
          :content="`保存失败：${markdownSession.saveError}`"
          placement="bottom"
        >
          <el-button link type="danger" :icon="RefreshCw" @click="saveMarkdown">重试</el-button>
        </el-tooltip>
        <span v-else-if="markdownSession?.dirty" class="save-status">未保存</span>
        <span v-if="file" class="extension">{{ file.extension || '文件' }}</span>
        <div v-if="isJson && markdownSession" class="json-tools">
          <el-button size="small" @click="formatJsonSource(false)">压缩</el-button>
          <el-button size="small" @click="copyJsonSource">复制</el-button>
          <el-button size="small" @click="formatJsonSource(true)">格式化</el-button>
          <el-tooltip content="格式化或压缩时保留原始转义写法" placement="bottom">
            <el-checkbox v-model="preserveJsonEscapes" label="保留转义" />
          </el-tooltip>
        </div>
        <template v-if="isEditableDocument && markdownSession">
          <el-tooltip content="预览" placement="bottom">
            <el-button
              :icon="Eye"
              :disabled="markdownSession.mode === 'preview'"
              circle
              aria-label="预览文件"
              @click="setEditorMode('preview')"
            />
          </el-tooltip>
          <el-tooltip v-if="isMarkdown" content="即时编辑" placement="bottom">
            <el-button
              :icon="PencilLine"
              :disabled="markdownSession.mode === 'instant'"
              circle
              aria-label="即时编辑 Markdown"
              @click="setEditorMode('instant')"
            />
          </el-tooltip>
          <el-tooltip content="编辑" placement="bottom">
            <el-button
              :icon="Pencil"
              :disabled="markdownSession.mode === 'edit'"
              circle
              aria-label="编辑文件"
              @click="setEditorMode('edit')"
            />
          </el-tooltip>
          <el-tooltip v-if="isMarkdown" content="分屏实时预览" placement="bottom">
            <el-button
              :icon="Columns2"
              :disabled="markdownSession.mode === 'split'"
              circle
              aria-label="分屏实时预览 Markdown"
              @click="setEditorMode('split')"
            />
          </el-tooltip>
          <el-tooltip content="保存" placement="bottom">
            <el-button
              :icon="Save"
              :disabled="!markdownSession.dirty"
              :loading="markdownSession.saving"
              circle
              aria-label="保存文件"
              @click="saveMarkdown"
            />
          </el-tooltip>
        </template>
      </div>
    </header>
    <div
      v-loading="loading"
      class="preview-body"
      :class="{
        'markdown-preview-body':
          (content?.kind === 'markdown' || content?.kind === 'text') &&
          markdownSession?.mode !== 'edit',
        'image-preview-body': content?.kind === 'image',
      }"
    >
      <el-empty v-if="!file && !loading" description="选择一个文件开始预览" :image-size="86" />
      <el-result v-else-if="error" icon="error" title="无法预览" :sub-title="error" />
      <template v-else-if="content?.kind === 'markdown' && markdownSession">
        <div v-if="markdownSession.externalChanged" class="markdown-conflict">
          <span>文件已在外部修改</span>
          <el-button link type="primary" @click="emit('reloadMarkdown')">重新加载</el-button>
          <el-button link @click="markdownEditor.clearExternalChanged(file!.path)"
            >保留本地草稿</el-button
          >
        </div>
        <template v-if="markdownSession.mode === 'instant'">
          <div class="markdown-instant-layout">
            <MarkdownOutline
              v-if="markdownHeadings.length"
              :headings="markdownHeadings"
              :active-id="activeHeadingId"
              @navigate="markdownInstantEditor?.scrollToHeading($event)"
            />
            <MarkdownInstantEditor
              :key="`${file!.path}:${markdownSession.editorRevision}`"
              ref="markdownInstantEditor"
              :model-value="markdownSession.source"
              :document-path="file!.path"
              :headings="markdownHeadings"
              @update:model-value="updateMarkdownSource($event)"
              @active-heading-change="activeHeadingId = $event"
              @save="saveMarkdown"
            />
          </div>
        </template>
        <MarkdownEditor
          v-else-if="markdownSession.mode === 'edit'"
          :key="`${file!.path}:${markdownSession.editorRevision}`"
          :model-value="markdownSession.source"
          @update:model-value="updateMarkdownSource($event)"
          @save="saveMarkdown"
        />
        <div
          v-else
          class="markdown-workbench"
          :class="{ 'markdown-split-layout': markdownSession.mode === 'split' }"
        >
          <div v-if="markdownSession.mode === 'split'" class="markdown-editor-pane">
            <MarkdownEditor
              :key="`${file!.path}:${markdownSession.editorRevision}`"
              :model-value="markdownSession.source"
              @update:model-value="updateMarkdownSource($event)"
              @save="saveMarkdown"
            />
          </div>
          <div class="markdown-layout">
            <MarkdownOutline
              v-if="content.headings.length && markdownSession.mode !== 'split'"
              :headings="content.headings"
              :active-id="activeHeadingId"
              @navigate="markdownPreview?.scrollToHeading($event)"
            />
            <MarkdownPreview
              ref="markdownPreview"
              :html="content.html"
              @active-heading-change="activeHeadingId = $event"
            />
          </div>
        </div>
      </template>
      <template v-else-if="content?.kind === 'text' && markdownSession">
        <TextEditor
          v-if="markdownSession.mode === 'edit'"
          :key="`${file!.path}:${markdownSession.editorRevision}`"
          :model-value="markdownSession.source"
          @update:model-value="updateMarkdownSource($event)"
          @save="saveMarkdown"
        />
        <TextPreview v-else :content="content.content" :language="content.language" />
      </template>
      <PdfPreview v-else-if="content?.kind === 'pdf'" :data="content.data" />
      <el-result
        v-else-if="content?.kind === 'office-unavailable'"
        icon="warning"
        title="需要 LibreOffice"
        :sub-title="content.message"
      >
        <template #extra>
          <div class="office-actions">
            <el-button
              v-if="officeRuntime.supportsQuickInstall"
              type="primary"
              :loading="officeRuntime.installing"
              @click="installLibreOffice"
            >
              安装 LibreOffice
            </el-button>
            <el-button
              :icon="ExternalLink"
              :loading="openingDefaultApplication"
              @click="openFileWithDefaultApplication"
            >
              用系统默认程序打开
            </el-button>
            <el-button @click="openDownloadPage">官方下载</el-button>
            <el-button :loading="officeRuntime.checking" @click="retryOfficePreview">
              重新检测
            </el-button>
          </div>
          <p v-if="officeRuntime.error" class="office-error">{{ officeRuntime.error }}</p>
        </template>
      </el-result>
      <ImagePreview v-else-if="content?.kind === 'image'" :url="content.url" :alt="file?.name" />
      <el-result
        v-else-if="content?.kind === 'unsupported'"
        icon="warning"
        title="暂不支持预览"
        :sub-title="content.message"
      >
        <template #extra>
          <el-button
            type="primary"
            :icon="ExternalLink"
            :loading="openingDefaultApplication"
            @click="openFileWithDefaultApplication"
          >
            用系统默认程序打开
          </el-button>
        </template>
      </el-result>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { FileInfo, PreviewContent } from '../../types/file';
import MarkdownPreview from './MarkdownPreview.vue';
import MarkdownOutline from './MarkdownOutline.vue';
import MarkdownEditor from './MarkdownEditor.vue';
import MarkdownInstantEditor from './MarkdownInstantEditor.vue';
import ImagePreview from './ImagePreview.vue';
import PdfPreview from './PdfPreview.vue';
import TextPreview from './TextPreview.vue';
import TextEditor from './TextEditor.vue';
import { copyTextToClipboard, openWithDefaultApplication } from '../../api/system';
import { useOfficeRuntimeStore } from '../../stores/officeRuntime';
import { useMarkdownEditorStore } from '../../stores/markdownEditor';
import { usePreviewStore } from '../../stores/preview';
import { watchMarkdownSessionSource } from '../../composables/useMarkdownSessionSource';
import { extractMarkdownHeadings } from '../../services/preview/MarkdownRenderer';
import { formatJson } from '../../services/preview/jsonFormatting';
import { Columns2, ExternalLink, Eye, Pencil, PencilLine, RefreshCw, Save } from 'lucide-vue-next';
import { ElMessage, ElMessageBox } from 'element-plus';
import { computed, onBeforeUnmount, ref, watch } from 'vue';

const props = defineProps<{
  file: FileInfo | null;
  content: PreviewContent | null;
  loading: boolean;
  error: string;
}>();
const emit = defineEmits<{ retry: []; reloadMarkdown: [] }>();
const officeRuntime = useOfficeRuntimeStore();
const markdownEditor = useMarkdownEditorStore();
const preview = usePreviewStore();
const markdownPreview = ref<InstanceType<typeof MarkdownPreview> | null>(null);
const markdownInstantEditor = ref<InstanceType<typeof MarkdownInstantEditor> | null>(null);
const activeHeadingId = ref<string | null>(null);
const openingDefaultApplication = ref(false);
let markdownRenderTimer: ReturnType<typeof setTimeout> | null = null;
const markdownSession = computed(() =>
  props.file ? (markdownEditor.sessions[props.file.path] ?? null) : null,
);
const markdownHeadings = computed(() =>
  markdownSession.value ? extractMarkdownHeadings(markdownSession.value.source) : [],
);
const isMarkdown = computed(() => props.content?.kind === 'markdown');
const isJson = computed(() => props.file?.extension === 'json' && props.content?.kind === 'text');
const isEditableDocument = computed(
  () => props.file && ['md', 'markdown', 'txt', 'json'].includes(props.file.extension),
);
const preserveJsonEscapes = ref(false);
watch(
  () => props.file?.path,
  () => {
    preserveJsonEscapes.value = false;
  },
);
const syncInstantEditor = () => {
  const source = markdownInstantEditor.value?.syncCurrentValue();
  if (props.file && source != null && source !== markdownSession.value?.source)
    markdownEditor.updateSource(props.file.path, source);
};
defineExpose({ syncInstantEditor });

watchMarkdownSessionSource(
  () => props.file,
  () => {
    if (props.content?.kind === 'markdown') return props.content.source;
    if (props.content?.kind === 'text') return props.content.content;
    return null;
  },
  (file, source) => markdownEditor.ensureSession(file, source),
);

watch(
  () =>
    markdownSession.value
      ? {
          file: markdownSession.value.file,
          savedSource: markdownSession.value.savedSource,
        }
      : null,
  (value) => {
    if (!value || props.file?.path !== value.file.path) return;
    preview.updateFileMetadata(value.file);
    if (
      markdownSession.value?.mode === 'preview' &&
      preview.content?.kind === 'markdown' &&
      preview.content.source !== value.savedSource
    ) {
      void renderMarkdownPreview(value.savedSource);
    }
  },
);

watch(
  () => (props.content?.kind === 'markdown' ? (props.content.headings[0]?.id ?? null) : null),
  (headingId) => (activeHeadingId.value = headingId),
  { immediate: true },
);

watch(
  () => props.content?.kind,
  (kind) => {
    if (kind === 'office-unavailable') void officeRuntime.check();
  },
  { immediate: true },
);

const clearScheduledMarkdownRender = () => {
  if (markdownRenderTimer) clearTimeout(markdownRenderTimer);
  markdownRenderTimer = null;
};
const renderMarkdownPreview = (source: string) =>
  preview.renderMarkdownSource(source).catch((error) => {
    ElMessage.error(`Markdown 渲染失败：${error instanceof Error ? error.message : String(error)}`);
  });
const scheduleMarkdownPreview = (path: string, source: string) => {
  clearScheduledMarkdownRender();
  markdownRenderTimer = setTimeout(() => {
    markdownRenderTimer = null;
    if (props.file?.path !== path || markdownSession.value?.mode !== 'split') return;
    void renderMarkdownPreview(source);
  }, 180);
};
const updateMarkdownSource = (source: string) => {
  if (!props.file) return;
  markdownEditor.updateSource(props.file.path, source);
  if (markdownSession.value?.mode === 'split') scheduleMarkdownPreview(props.file.path, source);
};
const currentJsonSource = () =>
  markdownSession.value?.source ?? (props.content?.kind === 'text' ? props.content.content : '');
const updateJsonSource = (source: string) => {
  if (!props.file) return;
  markdownEditor.updateSource(props.file.path, source);
  preview.renderTextSource(source);
};
const formatJsonSource = (pretty: boolean) => {
  try {
    updateJsonSource(
      formatJson(currentJsonSource(), { pretty, preserveEscapes: preserveJsonEscapes.value }),
    );
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : String(error));
  }
};
const copyJsonSource = async () => {
  try {
    await copyTextToClipboard(currentJsonSource());
    ElMessage.success('JSON 已复制');
  } catch (error) {
    ElMessage.error(`复制失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
const setEditorMode = async (mode: 'preview' | 'edit' | 'split' | 'instant') => {
  if (!props.file || !markdownSession.value) return;
  syncInstantEditor();
  clearScheduledMarkdownRender();
  if (props.content?.kind === 'markdown' && mode !== 'edit' && mode !== 'instant')
    await renderMarkdownPreview(markdownSession.value.source);
  if (props.content?.kind === 'text' && mode === 'preview')
    preview.renderTextSource(markdownSession.value.source);
  markdownEditor.setMode(props.file.path, mode);
};
const saveMarkdown = async () => {
  if (!props.file || !markdownSession.value) return;
  syncInstantEditor();
  const { path } = props.file;
  const overwrite = markdownSession.value.externalChanged;
  if (overwrite) {
    try {
      await ElMessageBox.confirm('文件已在外部修改，保存将覆盖外部内容。', '确认覆盖保存', {
        confirmButtonText: '覆盖保存',
        cancelButtonText: '取消',
        type: 'warning',
      });
    } catch {
      return;
    }
    if (props.file?.path !== path) return;
  }
  try {
    const saved = await markdownEditor.save(path, overwrite);
    if (!saved) return;
    preview.updateFileMetadata(saved);
    ElMessage.success('已保存');
  } catch (error) {
    ElMessage.error(`保存失败：${error instanceof Error ? error.message : String(error)}`);
  }
};

const retryOfficePreview = async () => {
  if (await officeRuntime.check()) emit('retry');
};
const installLibreOffice = async () => {
  try {
    await officeRuntime.install();
    if (officeRuntime.installed) emit('retry');
  } catch {
    // 安装错误通过当前预览区呈现，用户可选择官网安装。
  }
};
const openDownloadPage = () => void officeRuntime.openDownloadPage();
const openFileWithDefaultApplication = async () => {
  if (!props.file || openingDefaultApplication.value) return;
  openingDefaultApplication.value = true;
  try {
    await openWithDefaultApplication(props.file.path);
    ElMessage.success('已使用系统默认程序打开');
  } catch (error) {
    ElMessage.error(`打开失败：${error instanceof Error ? error.message : String(error)}`);
  } finally {
    openingDefaultApplication.value = false;
  }
};

onBeforeUnmount(clearScheduledMarkdownRender);
</script>

<style scoped lang="scss">
.preview-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-width: 0;
}
.preview-header {
  align-items: center;
  border-bottom: 1px solid #e1e6ed;
  color: #3e4957;
  display: flex;
  font-size: 13px;
  font-weight: 600;
  height: 42px;
  justify-content: space-between;
  padding: 0 16px;
}
.preview-actions {
  align-items: center;
  display: flex;
  gap: 6px;
}
.preview-actions .el-button {
  height: 28px;
  width: 28px;
}
.json-tools {
  align-items: center;
  display: flex;
  gap: 4px;
  margin-right: 2px;
}
.json-tools .el-button {
  min-width: 44px;
  padding: 0 8px;
  width: auto;
}
.json-tools :deep(.el-checkbox) {
  margin: 0 2px 0 2px;
}
.save-status {
  color: #8b95a4;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}
.saved-status {
  color: #4d8b68;
}
.extension {
  color: #8b95a4;
  font-size: 11px;
  font-weight: 500;
  text-transform: uppercase;
}
.preview-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
.preview-body.markdown-preview-body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.preview-body.image-preview-body {
  display: flex;
  overflow: hidden;
}
.markdown-workbench {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
}
.markdown-preview-body > .markdown-instant-editor {
  flex: 1;
  min-height: 0;
}
.markdown-instant-layout {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
}
.markdown-instant-layout > .markdown-instant-editor {
  flex: 1;
  min-width: 0;
}
.markdown-split-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  min-width: 0;
}
.markdown-editor-pane {
  border-right: 1px solid #e1e6ed;
  min-height: 0;
  min-width: 0;
}
.markdown-layout {
  display: flex;
  flex: 1;
  min-height: 0;
  min-width: 0;
}
.markdown-layout > :last-child {
  flex: 1;
  min-width: 0;
}
@media (max-width: 1180px) {
  .markdown-split-layout {
    display: flex;
    flex-direction: column;
  }
  .markdown-editor-pane {
    border-bottom: 1px solid #e1e6ed;
    border-right: 0;
    flex: 0 0 48%;
  }
}
.markdown-conflict {
  align-items: center;
  background: #fff8e6;
  border-bottom: 1px solid #f3d38a;
  color: #8a5a00;
  display: flex;
  font-size: 13px;
  gap: 8px;
  padding: 7px 16px;
}
.office-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
}
.office-error {
  color: #b42318;
  font-size: 13px;
  margin: 12px 0 0;
}
</style>
