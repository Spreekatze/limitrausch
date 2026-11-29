import { defineComponent, h, nextTick } from 'vue';
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import GuildSelect from '../GuildSelect.vue';

const QSelectStub = defineComponent({
  name: 'QSelect',
  props: {
    modelValue: { type: Object, default: null },
    options: { type: Array, default: () => [] },
  },
  emits: ['filter', 'update:modelValue'],
  setup(_props, { expose }) {
    expose({});
    return () => h('div');
  },
});

const guilds = [
  {
    id: 'guild-1',
    name: 'Aetheris',
    icon: null,
    hasEventManagingRights: true,
    isAdminOrOwner: false,
    botIsPresent: true,
  },
  {
    id: 'guild-2',
    name: 'Raiders',
    icon: 'icon',
    hasEventManagingRights: true,
    isAdminOrOwner: true,
    botIsPresent: true,
  },
];

function mountGuildSelect(guildList = guilds) {
  return mount(GuildSelect, {
    props: { modelValue: null, guilds: guildList },
    global: {
      stubs: {
        QSelect: QSelectStub,
        QIcon: true,
        QItem: true,
        QItemSection: true,
        QItemLabel: true,
      },
    },
  });
}

describe('GuildSelect component', () => {
  it('filters guilds by a trimmed, case-insensitive name', async () => {
    const wrapper = mountGuildSelect();
    const select = wrapper.findComponent(QSelectStub);
    select.vm.$emit('filter', '  AETH ', (callback: () => void) => callback());
    await nextTick();

    expect(select.props('options')).toEqual([guilds[0]]);
  });

  it('returns no guilds when the search does not match', async () => {
    const wrapper = mountGuildSelect();
    const select = wrapper.findComponent(QSelectStub);

    select.vm.$emit('filter', 'missing guild', (callback: () => void) => callback());
    await nextTick();

    expect(select.props('options')).toEqual([]);
  });

  it('restores all guilds for an empty or whitespace-only search', async () => {
    const wrapper = mountGuildSelect();
    const select = wrapper.findComponent(QSelectStub);

    select.vm.$emit('filter', 'Raid', (callback: () => void) => callback());
    await nextTick();
    expect(select.props('options')).toEqual([guilds[1]]);

    select.vm.$emit('filter', '   ', (callback: () => void) => callback());
    await nextTick();
    expect(select.props('options')).toEqual(guilds);
  });

  it('emits the selected guild and clears the search filter', async () => {
    const wrapper = mountGuildSelect();
    const select = wrapper.findComponent(QSelectStub);
    select.vm.$emit('filter', 'Raid', (callback: () => void) => callback());
    await nextTick();

    select.vm.$emit('update:modelValue', guilds[1]);
    await nextTick();

    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([guilds[1]]);
    expect(select.props('options')).toEqual(guilds);
  });

  it('emits null when the current guild is cleared', () => {
    const wrapper = mountGuildSelect();

    wrapper.findComponent(QSelectStub).vm.$emit('update:modelValue', null);

    expect(wrapper.emitted('update:modelValue')).toEqual([[null]]);
  });

  it('supports an empty guild list and keeps it empty while filtering', async () => {
    const wrapper = mountGuildSelect([]);
    const select = wrapper.findComponent(QSelectStub);

    expect(select.props('options')).toEqual([]);

    select.vm.$emit('filter', 'Aetheris', (callback: () => void) => callback());
    await nextTick();

    expect(select.props('options')).toEqual([]);
  });
});
