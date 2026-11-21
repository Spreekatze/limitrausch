import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { describe, expect, it } from 'vitest';
import { EVENT_TYPE, type Event } from '@limitrausch/contracts';
import { formatEventDay, formatEventTime } from '@/utils/calendar';
import { getGuildIconUrl } from '@/utils/discordGuild';
import CalendarHover from '../CalendarHover.vue';

const event: Event = {
  id: 8,
  lastUpdated: 123,
  title: 'The Unmaking',
  description: 'Clear attempt',
  eventType: EVENT_TYPE.TRIAL,
  startTime: 1_800_000_000,
  endTime: 1_800_003_600,
  isPublic: false,
  imageUrl: 'https://example.com/event.png',
  leader: { id: 'leader-1', name: 'Raid lead' },
  discordGuild: { id: 'guild-1', name: 'Aetheris', icon: 'guild-icon' },
};

const QIconStub = defineComponent({
  name: 'QIcon',
  props: { name: { type: String, default: undefined } },
  setup(props, { slots }) {
    return () => h('span', { 'data-icon-name': props.name }, slots.default?.());
  },
});
const QImgStub = defineComponent({
  name: 'QImg',
  props: {
    src: { type: String, default: undefined },
    alt: { type: String, default: undefined },
  },
  setup(props) {
    return () => h('img', { src: props.src, alt: props.alt });
  },
});
const global = {
  stubs: {
    QCard: true,
    QCardSection: true,
    QSeparator: true,
    QIcon: QIconStub,
    QImg: QImgStub,
  },
  renderStubDefaultSlot: true,
};

function mountCalendarHover(hoveredEvent: Event) {
  return mount(CalendarHover, {
    props: { hoveredEvent },
    global,
  });
}

describe('CalendarHover', () => {
  it('renders the event type and title in the card heading', () => {
    const wrapper = mountCalendarHover(event);

    expect(wrapper.find('.event-title').text()).toContain(String(EVENT_TYPE.TRIAL));
    expect(wrapper.find('.event-title').text()).toContain(event.title);
  });

  it('renders the guild name and its Discord icon URL', () => {
    const wrapper = mountCalendarHover(event);
    const guildIcon = wrapper.find('.event-server .server-icon');

    expect(wrapper.find('.event-server').text()).toContain('Aetheris');
    expect(guildIcon.attributes('data-icon-name')).toBe(
      getGuildIconUrl(event.discordGuild?.id, event.discordGuild?.icon),
    );
    expect(guildIcon.attributes('data-icon-name')).toBe(
      'img:https://cdn.discordapp.com/icons/guild-1/guild-icon.png?size=128',
    );
  });

  it('renders the formatted event date and start and end times', () => {
    const wrapper = mountCalendarHover(event);
    const dateText = wrapper.find('.event-date').text();

    expect(dateText).toContain(formatEventDay(event.startTime));
    expect(dateText).toContain(formatEventTime(event.startTime));
    expect(dateText).toContain(formatEventTime(event.endTime));
  });

  it('renders the leader, description, and event image', () => {
    const wrapper = mountCalendarHover(event);
    const image = wrapper.find('.event-image img');

    expect(wrapper.find('.event-leader').text()).toContain('Raid lead');
    expect(wrapper.find('.event-description').text()).toBe('Clear attempt');
    expect(image.attributes('src')).toBe(event.imageUrl);
    expect(image.attributes('alt')).toBe('Event image');
  });

  it('omits an undefined event type and uses the default guild icon when data is missing', () => {
    const eventWithoutOptionalData: Event = {
      ...event,
      eventType: EVENT_TYPE.UNDEFINED,
      title: 'Untyped event',
      leader: undefined,
      description: undefined,
      imageUrl: undefined,
      discordGuild: undefined,
    };
    const wrapper = mountCalendarHover(eventWithoutOptionalData);
    const guildIcon = wrapper.find('.event-server .server-icon');

    expect(wrapper.find('.event-title').text()).toBe('Untyped event');
    expect(wrapper.find('.event-server').text()).not.toContain('Aetheris');
    expect(guildIcon.attributes('data-icon-name')).toBe('img:~/assets/icons/xiv.png');
    expect(wrapper.find('.event-leader').text()).toBe('');
    expect(wrapper.find('.event-description').text()).toBe('');
    expect(wrapper.find('.event-image img').attributes('src')).toBeUndefined();
  });
});
