// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import WorkspaceSearchPanel from './WorkspaceSearchPanel.vue';

const stubs = {
  ElInput: {
    inheritAttrs: false,
    emits: ['keyup'],
    template: '<input v-bind="$attrs" @keyup="$emit(\'keyup\', $event)" />',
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

    await wrapper.get(`[aria-label="${ariaLabel}"]`).trigger('click');
    expect(wrapper.emitted('search')).toHaveLength(2);
  });
});
