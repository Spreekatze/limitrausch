import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEventOnGuild, getEventById, updateEventById } from '@/api/events';
import { API_ERROR_CODES, type Event } from '@limitrausch/contracts';
import EventEditor from '../eventEditor.vue';
import { ApiError } from '@/api/apiError';

const mocks = vi.hoisted(() => {
  const route: {
    params: { mode: string };
    query: { serverId?: string; eventId?: string | undefined };
  } = {
    params: { mode: 'neu' },
    query: { serverId: 'guild-1' },
  };

  return {
    route,
    router: { back: vi.fn(), push: vi.fn(), replace: vi.fn() },
    notify: { error: vi.fn(), warning: vi.fn() },
  };
});

vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => mocks.router,
}));
vi.mock('vue-i18n', () => ({
  useI18n: () => ({ locale: { value: 'de-DE' } }),
}));
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: () => ({
    user: {
      id: 'user-1',
      username: 'Alice',
      userGuilds: [
        {
          id: 'guild-1',
          name: 'Test Guild',
          icon: null,
          hasEventManagingRights: true,
          isAdminOrOwner: false,
          botIsPresent: true,
        },
      ],
    },
  }),
}));
vi.mock('@/composable/useNotify', () => ({
  useNotify: () => mocks.notify,
}));
vi.mock('@/api/events', () => ({
  createEventOnGuild: vi.fn(),
  getEventById: vi.fn(),
  updateEventById: vi.fn(),
}));

const FormStub = defineComponent({
  name: 'QForm',
  emits: ['submit'],
  setup(_props, { emit, slots }) {
    return () =>
      h(
        'form',
        {
          onSubmit: (event: SubmitEvent) => {
            event.preventDefault();
            emit('submit');
          },
        },
        slots.default?.(),
      );
  },
});

function controlStub(name: string) {
  return defineComponent({
    name,
    props: { label: String, modelValue: [String, Number] },
    emits: ['update:modelValue'],
    setup(props, { slots }) {
      return () => h('div', { 'data-label': props.label }, slots.default?.());
    },
  });
}

const InputStub = controlStub('QInput');
const SelectStub = controlStub('QSelect');
const ToggleStub = defineComponent({
  name: 'QToggle',
  props: { modelValue: Boolean, label: String },
  emits: ['update:modelValue'],
  setup(props, { slots }) {
    return () =>
      h(
        'button',
        {
          type: 'button',
          'data-label': props.label,
          'aria-pressed': String(props.modelValue),
          onClick: () => {},
        },
        slots.default?.(),
      );
  },
});
const DateStub = defineComponent({
  name: 'QDate',
  props: { modelValue: String },
  emits: ['update:modelValue'],
  setup() {
    return () => h('div');
  },
});
const PopupStub = defineComponent({
  name: 'QPopupProxy',
  setup(_props, { slots }) {
    return () => h('div', slots.default?.());
  },
});

const stubs = {
  QBtn: true,
  QCard: true,
  QCardSection: true,
  QAvatar: true,
  QIcon: true,
  GuildSelect: true,
  GuildMemberSelect: true,
  QForm: FormStub,
  QSelect: SelectStub,
  QInput: InputStub,
  QToggle: ToggleStub,
  QDate: DateStub,
  QPopupProxy: PopupStub,
};

function mountEditor() {
  return mount(EventEditor, {
    global: { stubs, renderStubDefaultSlot: true },
  });
}

function findInput(wrapper: ReturnType<typeof mountEditor>, label: string) {
  const input = wrapper
    .findAllComponents(InputStub)
    .find((input) => input.props('label') === label);

  if (!input) {
    throw new Error(`Input "${label}" not found`);
  }

  return input;
}

const event: Event = {
  id: 42,
  lastUpdated: 123,
  title: 'Existing event',
  eventType: 1,
  startTime: 1_800_000_000,
  endTime: 1_800_003_600,
  isPublic: false,
  discordGuild: { id: 'guild-1', name: 'Test Guild' },
};

enableAutoUnmount(afterEach);

function fillCreationForm(wrapper: ReturnType<typeof mountEditor>) {
  wrapper
    .findAllComponents(SelectStub)
    .find((select) => select.props('label') === 'Event-Typ *')
    ?.vm.$emit('update:modelValue', 1);

  findInput(wrapper, 'Titel').vm.$emit('update:modelValue', 'Savage prog');
  findInput(wrapper, 'Startzeit').vm.$emit('update:modelValue', '19:00');
  findInput(wrapper, 'Endzeit').vm.$emit('update:modelValue', '20:00');

  wrapper.findComponent(DateStub).vm.$emit('update:modelValue', '2026-11-03');
}

describe('EventEditor', () => {
  afterEach(() => {
    mocks.route.params.mode = 'neu';
    mocks.route.query = { serverId: 'guild-1', eventId: undefined };
    vi.resetAllMocks();
  });

  it('shows the creation form', async () => {
    const wrapper = mountEditor();
    await flushPromises();

    expect(wrapper.findComponent(FormStub).exists()).toBe(true);
  });

  it('loads an event for editing', async () => {
    mocks.route.params.mode = 'bearbeiten';
    mocks.route.query.eventId = '42';
    vi.mocked(getEventById).mockResolvedValue(event);

    const wrapper = mountEditor();
    await flushPromises();

    expect(getEventById).toHaveBeenCalledWith('42');
    expect(wrapper.findComponent(FormStub).exists()).toBe(true);
  });

  it.each([['0'], [undefined], ['-1']])('aborts for an invalid edit ID: %s', async (eventId) => {
    mocks.route.params.mode = 'bearbeiten';
    mocks.route.query.eventId = eventId;

    mountEditor();
    await flushPromises();

    expect(getEventById).not.toHaveBeenCalled();
    expect(mocks.router.replace).toHaveBeenCalledWith(
      expect.objectContaining({ path: '/event/neu' }),
    );
  });

  it('returns to creation when the event is not found', async () => {
    mocks.route.params.mode = 'bearbeiten';
    mocks.route.query.eventId = '42';
    vi.mocked(getEventById).mockRejectedValue(new ApiError(API_ERROR_CODES.NOT_FOUND, 404));

    mountEditor();
    await flushPromises();

    expect(getEventById).toHaveBeenCalledExactlyOnceWith('42');
    expect(mocks.notify.error).not.toHaveBeenCalled();
    expect(mocks.notify.warning).toHaveBeenCalledOnce();
    expect(mocks.router.replace).toHaveBeenCalledWith(
      expect.objectContaining({ path: '/event/neu' }),
    );
  });

  it.each([
    { creator: { name: 'Creator' } },
    { leader: { name: 'Leader' } },
    { coLeaders: [{ name: 'Co-Leader' }] },
  ])('rejects incomplete identities before showing the form: %j', async (identity) => {
    mocks.route.params.mode = 'bearbeiten';
    mocks.route.query.eventId = '42';
    vi.mocked(getEventById).mockResolvedValue({ ...event, ...identity });

    const wrapper = mountEditor();
    await flushPromises();

    expect(mocks.notify.error).toHaveBeenCalledOnce();
    expect(wrapper.findComponent(FormStub).exists()).toBe(false);
  });

  it('shows a general loading error', async () => {
    mocks.route.params.mode = 'bearbeiten';
    mocks.route.query.eventId = '42';
    vi.mocked(getEventById).mockRejectedValue(new Error('network failure'));

    mountEditor();
    await flushPromises();

    expect(getEventById).toHaveBeenCalledWith('42');
    expect(mocks.notify.error).toHaveBeenCalledOnce();
    expect(mocks.router.replace).not.toHaveBeenCalled();
  });

  it('creates a new event', async () => {
    vi.mocked(createEventOnGuild).mockResolvedValue({
      postedEvents: [event],
    });

    const wrapper = mountEditor();

    fillCreationForm(wrapper);
    wrapper.findComponent(ToggleStub).vm.$emit('update:modelValue', true);

    wrapper.findComponent(FormStub).vm.$emit('submit');
    await flushPromises();

    expect(createEventOnGuild).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: 'Savage prog', isPublic: true }),
      'guild-1',
    );
    expect(mocks.router.push).toHaveBeenCalledExactlyOnceWith({
      name: '/event-list',
      query: { serverId: 'guild-1' },
    });
    expect(mocks.notify.error).not.toHaveBeenCalled();
  });

  it('handles an event creation error', async () => {
    vi.mocked(createEventOnGuild).mockRejectedValue(new Error('create failed'));

    const wrapper = mountEditor();

    fillCreationForm(wrapper);

    wrapper.findComponent(FormStub).vm.$emit('submit');
    await flushPromises();

    expect(createEventOnGuild).toHaveBeenCalledOnce();
    expect(mocks.notify.error).toHaveBeenCalledOnce();
    expect(mocks.router.push).not.toHaveBeenCalled();
  });

  it('updates an existing event', async () => {
    mocks.route.params.mode = 'bearbeiten';
    mocks.route.query.eventId = '42';
    vi.mocked(getEventById).mockResolvedValue(event);
    vi.mocked(updateEventById).mockResolvedValue(event);

    const wrapper = mountEditor();
    await flushPromises();

    findInput(wrapper, 'Titel').vm.$emit('update:modelValue', 'Updated event');
    wrapper.findComponent(FormStub).vm.$emit('submit');
    await flushPromises();

    expect(updateEventById).toHaveBeenCalledExactlyOnceWith(
      event.id,
      expect.objectContaining({ title: 'Updated event' }),
    );
    expect(mocks.router.push).toHaveBeenCalledExactlyOnceWith({
      name: '/event-list',
      query: { serverId: 'guild-1' },
    });
    expect(mocks.notify.error).not.toHaveBeenCalled();
  });

  it('handles an event update error', async () => {
    mocks.route.params.mode = 'bearbeiten';
    mocks.route.query.eventId = '42';
    vi.mocked(getEventById).mockResolvedValue(event);
    vi.mocked(updateEventById).mockRejectedValue(new Error('update failed'));

    const wrapper = mountEditor();
    await flushPromises();

    findInput(wrapper, 'Titel').vm.$emit('update:modelValue', 'Updated event');
    wrapper.findComponent(FormStub).vm.$emit('submit');
    await flushPromises();

    expect(updateEventById).toHaveBeenCalledOnce();
    expect(mocks.notify.error).toHaveBeenCalledOnce();
    expect(mocks.router.push).not.toHaveBeenCalled();
  });
});
