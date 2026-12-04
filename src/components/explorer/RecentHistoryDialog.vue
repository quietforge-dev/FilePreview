<template>
  <el-dialog v-model="visible" :title="title" width="680px">
    <div v-loading="loading" class="history-list">
      <el-empty v-if="!loading && !items.length" :description="emptyText" />
      <div v-for="item in items" :key="item.path" class="history-item">
        <button class="history-item-open" type="button" @click="emit('select', item.path)">
          <span class="history-item-name">{{ item.name }}</span>
          <span class="history-item-path">{{ item.path }}</span>
        </button>
        <el-tooltip content="删除这条记录" placement="left">
          <el-button
            class="history-item-delete"
            text
            circle
            aria-label="删除这条记录"
            @click="emit('remove', item.path)"
          >
            <el-icon><Delete /></el-icon>
          </el-button>
        </el-tooltip>
      </div>
    </div>
    <template #footer>
      <div class="history-footer">
        <el-button :disabled="!items.length" @click="emit('clear')">清空记录</el-button>
        <el-button v-if="showOpenFolder" @click="emit('open-folder')">打开文件夹</el-button>
        <el-button @click="visible = false">关闭</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Delete } from '@element-plus/icons-vue';

type HistoryItem = { path: string; name: string };

const props = defineProps<{
  modelValue: boolean;
  title: string;
  items: HistoryItem[];
  loading: boolean;
  emptyText: string;
  showOpenFolder?: boolean;
}>();
const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  select: [path: string];
  'open-folder': [];
  clear: [];
  remove: [path: string];
}>();
const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});
</script>

<style scoped lang="scss">
.history-list {
  max-height: min(54vh, 520px);
  min-height: 110px;
  overflow: auto;
}
.history-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.history-item {
  border-bottom: 1px solid #edf0f4;
  align-items: center;
  display: flex;
  gap: 8px;
}
.history-item:hover,
.history-item:focus-within {
  background: #f5f8fc;
}
.history-item-open {
  background: transparent;
  border: 0;
  color: #344054;
  cursor: pointer;
  display: grid;
  flex: 1;
  font: inherit;
  gap: 4px;
  min-width: 0;
  padding: 11px 8px;
  text-align: left;
}
.history-item-delete {
  flex: none;
  margin-right: 8px;
}
.history-item-name {
  color: #1d4ed8;
  font-size: 13px;
  font-weight: 600;
}
.history-item-path {
  color: #8b95a4;
  font-family: Consolas, monospace;
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
