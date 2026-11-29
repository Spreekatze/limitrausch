import { defineComponent, h, nextTick } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { searchGuildMembers } from '@/api/events';
import GuildMemberSelect from '../GuildMemberSelect.vue';

const notifyMock = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('@/api/events', () => ({ searchGuildMembers: vi.fn() }));
vi.mock('@/composable/useNotify', () => ({
  useNotify: () => notifyMock,
}));

const QSelectStub = defineComponent({
  name: 'QSelect',
  props: {
    options: { type: Array, default: () => [] },
    loading: { type: Boolean, default: false },
    maxValues: { type: Number, default: undefined },
  },
  emits: ['filter', 'input-value', 'update:modelValue'],
  setup() {
    return () => h('div');
  },
});

const searchMock = vi.mocked(searchGuildMembers);
const baseProps = {
  modelValue: [],
  guildId: 'guild-1',
  label: 'Raidlead',
  placeholder: 'Search members',
};

type GuildMemberSelectTestProps = {
  modelValue: typeof baseProps.modelValue;
  guildId?: string;
  label: string;
  placeholder: string;
  limit?: number;
};

function mountGuildMemberSelect(props: GuildMemberSelectTestProps = baseProps) {
  return mount(GuildMemberSelect, {
    props,
    global: {
      stubs: {
        QSelect: QSelectStub,
        QChip: true,
        QSpinner: true,
        QItemSection: true,
        QItem: true,
      },
    },
  });
}

describe('GuildMemberSelect component', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('queries valid search terms and displays returned members', async () => {
    searchMock.mockResolvedValue([{ id: 'user-1', name: 'Alice' }]);
    const wrapper = mountGuildMemberSelect();
    const select = wrapper.findComponent(QSelectStub);
    const update = (callback: () => void) => callback();
    const abort = vi.fn();

    select.vm.$emit('filter', '  Alice  ', update, abort);
    await flushPromises();

    expect(searchMock).toHaveBeenCalledWith('guild-1', 'Alice', expect.any(AbortSignal));
    expect(select.props('options')).toEqual([{ id: 'user-1', name: 'Alice' }]);
    expect(select.props('loading')).toBe(false);
    expect(abort).not.toHaveBeenCalled();
  });

  it('allows the exact minimum query length', async () => {
    searchMock.mockResolvedValue([]);
    const wrapper = mountGuildMemberSelect();
    const select = wrapper.findComponent(QSelectStub);
    const abort = vi.fn();

    select.vm.$emit('filter', '  ab  ', (callback: () => void) => callback(), abort);
    await flushPromises();

    expect(searchMock).toHaveBeenCalledWith('guild-1', 'ab', expect.any(AbortSignal));
    expect(abort).not.toHaveBeenCalled();
    expect(select.props('loading')).toBe(false);
    expect(select.props('options')).toEqual([]);
  });

  it.each(['A', '   '])('skips and aborts a too-short query: %j', (query) => {
    const wrapper = mountGuildMemberSelect();
    const select = wrapper.findComponent(QSelectStub);
    const abort = vi.fn();

    select.vm.$emit('filter', query, (callback: () => void) => callback(), abort);

    expect(abort).toHaveBeenCalledOnce();
    expect(searchMock).not.toHaveBeenCalled();
    expect(select.props('loading')).toBe(false);
    expect(select.props('options')).toEqual([]);
  });

  it('aborts and skips a valid query when no guild is selected', () => {
    const wrapper = mountGuildMemberSelect({
      modelValue: baseProps.modelValue,
      label: baseProps.label,
      placeholder: baseProps.placeholder,
    });
    const select = wrapper.findComponent(QSelectStub);
    const abort = vi.fn();

    select.vm.$emit('filter', 'Alice', (callback: () => void) => callback(), abort);

    expect(abort).toHaveBeenCalledOnce();
    expect(searchMock).not.toHaveBeenCalled();
    expect(select.props('loading')).toBe(false);
  });

  it('cancels the in-flight search when its guild changes', async () => {
    let resolveSearch: ((value: { id: string; name: string }[]) => void) | undefined;
    searchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSearch = resolve;
        }),
    );
    const wrapper = mountGuildMemberSelect();
    const select = wrapper.findComponent(QSelectStub);

    select.vm.$emit('filter', 'Alice', (callback: () => void) => callback(), vi.fn());
    const signal = searchMock.mock.calls[0]?.[2];
    await nextTick();
    expect(select.props('loading')).toBe(true);

    await wrapper.setProps({ guildId: 'guild-2' });

    expect(signal?.aborted).toBe(true);
    expect(select.props('loading')).toBe(false);
    expect(select.props('options')).toEqual([]);

    resolveSearch?.([{ id: 'user-1', name: 'Alice' }]);
    await flushPromises();

    expect(select.props('options')).toEqual([]);
    expect(select.props('loading')).toBe(false);
  });

  it('aborts an in-flight search when the input changes and ignores its stale result', async () => {
    let resolveSearch: ((value: { id: string; name: string }[]) => void) | undefined;
    searchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSearch = resolve;
        }),
    );
    const wrapper = mountGuildMemberSelect();
    const select = wrapper.findComponent(QSelectStub);

    select.vm.$emit('filter', 'Alice', (callback: () => void) => callback(), vi.fn());
    const signal = searchMock.mock.calls[0]?.[2];
    select.vm.$emit('input-value', 'A');
    await nextTick();

    expect(signal?.aborted).toBe(true);
    expect(select.props('loading')).toBe(false);
    expect(select.props('options')).toEqual([]);

    resolveSearch?.([{ id: 'user-1', name: 'Alice' }]);
    await flushPromises();

    expect(select.props('options')).toEqual([]);
    expect(select.props('loading')).toBe(false);
  });

  it('notifies the user when member search fails', async () => {
    searchMock.mockRejectedValue(new Error('Discord unavailable'));
    const wrapper = mountGuildMemberSelect();

    wrapper
      .findComponent(QSelectStub)
      .vm.$emit('filter', 'Alice', (callback: () => void) => callback(), vi.fn());
    await flushPromises();

    expect(notifyMock.error).toHaveBeenCalledWith(expect.stringContaining('unerwarteter Fehler'));
    expect(wrapper.findComponent(QSelectStub).props('loading')).toBe(false);
    expect(wrapper.findComponent(QSelectStub).props('options')).toEqual([]);
  });

  it('normalizes a cleared selection to an empty array and forwards the limit', () => {
    const wrapper = mountGuildMemberSelect({ ...baseProps, limit: 3 });
    const select = wrapper.findComponent(QSelectStub);

    expect(select.props('maxValues')).toBe(3);

    select.vm.$emit('update:modelValue', null);

    expect(wrapper.emitted('update:modelValue')).toEqual([[[]]]);
  });

  it('emits a selected member list unchanged', () => {
    const wrapper = mountGuildMemberSelect();
    const members = [{ id: 'user-1', name: 'Alice' }];

    wrapper.findComponent(QSelectStub).vm.$emit('update:modelValue', members);

    expect(wrapper.emitted('update:modelValue')).toEqual([[members]]);
  });
});
