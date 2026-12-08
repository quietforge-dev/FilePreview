// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import WorkspaceSearchPanel from './WorkspaceSearchPanel.vue';

const stubs = {
  ElInput: {
    inheritAttrs: false,
    props: ['modelValue', 'disabled', 'placeholder'],
    emits: ['keyup'],
    template:
      '<div class="el-input"><input :value="modelValue" :disabled="disabled" :placeholder="placeholder" @keyup="$emit(\'keyup\', $event)" /><div class="el-input__suffix"><slot name="suffix" /></div></div>',
  },
  ElButton: {
    inheritAttrs: false,
    props: ['disabled', 'icon'],
    emits: ['click'],
    template:
      '<button v-bind="$attrs" :disabled="disabled" @click="$emit(\'click\', $event)"><slot /></button>',
  },
  ElTooltip: { template: '<span><slot /></span>' },
  ElRadioGroup: { template: '<div><slot /></div>' },
  ElRadioButton: { template: '<button type="button"><slot /></button>' },
  ElIcon: { template: '<span><slot /></span>' },
};

const createPanel = (mode: 'name' | 'content') =>
  mount(WorkspaceSearchPanel, {
    props: {
      workspaceReady: true,
      mode,
      query: 'needle',
      nameResults: [],
      contentResults: [],
      loading: false,
      error: '',
      searched: false,
      currentFileAvailable: false,
    },
    global: {
      stubs: { ...stubs, ElAlert: true, ElEmpty: true },
      directives: { loading: {} },
    },
  });

describe('WorkspaceSearchPanel', () => {
  it.each([
    ['name', '搜索名称'],
    ['content', '搜索文件内容'],
  ] as const)('%s mode searches on Enter and button click', async (mode, ariaLabel) => {
    const wrapper = createPanel(mode);

    await wrapper.find('input').trigger('keyup', { key: 'Enter' });
    expect(wrapper.emitted('search')).toHaveLength(1);

    const searchButton = wrapper.get('.el-input__suffix [aria-label="' + ariaLabel + '"]');
    expect(searchButton.classes()).toContain('search-submit-button');
    await searchButton.trigger('click');
    expect(wrapper.emitted('search')).toHaveLength(2);
  });
});
