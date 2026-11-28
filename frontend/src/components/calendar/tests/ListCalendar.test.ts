import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { describe, expect, it, vi } from 'vitest';
import { EVENT_TYPE, type Event } from '@limitrausch/contracts';
import messages from '@/i18n';
import CalendarHover from '../CalendarHover.vue';
import ListCalendar from '../ListCalendar.vue';

const routerMock = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('vue-router', () => ({
  useRouter: () => routerMock,
}));

const event: Event = {
  id: 8,
  lastUpdated: 123,
  title: 'The Unmaking',
  description: 'Clear attempt',
  eventType: EVENT_TYPE.TRIAL,
  startTime: 1_800_000_000,
  endTime: 1_800_003_600,
  isPublic: false,
  leader: { id: 'leader-1', name: 'Raid lead' },
  discordGuild: { id: 'guild-1', name: 'Aetheris' },
};
const day = new Date(event.startTime * 1000);
const displayedWeeks = [[day]];
const eventMap = new Map([[day.toDateString(), [event]]]);
const listStubs = [
  'QItem',
  'QItemSection',
  'QItemLabel',
  'QIcon',
  'QSeparator',
  'QCard',
  'QCardSection',
  'QImg',
];

function mountListCalendar(
  eventsByDay: ReadonlyMap<string, Event[]>,
  weeks: Date[][],
  locale = 'en-US',
) {
  return mount(ListCalendar, {
    props: { eventsByDay, displayedWeeks: weeks },
    global: {
      plugins: [createI18n({ legacy: false, locale, messages })],
      stubs: listStubs,
      renderStubDefaultSlot: true,
    },
  });
}

function mockHoverCardSize(element: Element) {
  return vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    width: 200,
    height: 100,
    top: 0,
    right: 200,
    bottom: 100,
    left: 0,
    toJSON: () => ({}),
  });
}

function setViewport(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
  });

  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    value: height,
  });
}

function resetViewport(
  originalInnerWidth: PropertyDescriptor | undefined,
  originalInnerHeight: PropertyDescriptor | undefined,
) {
  if (originalInnerWidth) {
    Object.defineProperty(window, 'innerWidth', originalInnerWidth);
  }

  if (originalInnerHeight) {
    Object.defineProperty(window, 'innerHeight', originalInnerHeight);
  }
}

describe('ListCalendar', () => {
  it.each([
    ['en-US', 'No events are currently planned.'],
    ['de-DE', 'Aktuell sind keine Events geplant.'],
  ])('shows the empty-list message in the %s locale', (locale, expectedMessage) => {
    const wrapper = mountListCalendar(new Map(), displayedWeeks, locale);

    expect(wrapper.text()).toContain(expectedMessage);
    expect(wrapper.find('.calendar-list').exists()).toBe(false);
  });

  it('groups events on separate days and renders each day heading once', () => {
    const secondDay = new Date(day);
    secondDay.setDate(secondDay.getDate() + 1);
    const secondEvent = {
      ...event,
      id: event.id + 1,
      title: 'The Second Unmaking',
      startTime: event.startTime + 86_400,
      endTime: event.endTime + 86_400,
    };
    const eventsByDay = new Map([
      [day.toDateString(), [event]],
      [secondDay.toDateString(), [secondEvent]],
    ]);
    const wrapper = mountListCalendar(eventsByDay, [[day, secondDay]]);

    expect(wrapper.findAll('.calendar-list__day')).toHaveLength(2);
    expect(wrapper.findAll('.calendar-list__item')).toHaveLength(2);
    expect(wrapper.text()).toContain('The Unmaking');
    expect(wrapper.text()).toContain('The Second Unmaking');
  });

  it('renders multiple events on one day under a single heading', () => {
    const secondEvent = { ...event, id: event.id + 1, title: 'The Second Unmaking' };
    const wrapper = mountListCalendar(
      new Map([[day.toDateString(), [event, secondEvent]]]),
      displayedWeeks,
    );

    expect(wrapper.findAll('.calendar-list__day')).toHaveLength(1);
    expect(wrapper.findAll('.calendar-list__item')).toHaveLength(2);
    expect(wrapper.text()).toContain('The Unmaking');
    expect(wrapper.text()).toContain('The Second Unmaking');
  });

  it('navigates to the selected event', async () => {
    routerMock.push.mockReset();
    const wrapper = mountListCalendar(eventMap, displayedWeeks);

    await wrapper.find('.calendar-list__item').trigger('click');
    expect(routerMock.push).toHaveBeenCalledWith({
      name: '/event',
      query: { id: event.id },
    });
  });

  it('shows the event hover component and hides it when the pointer leaves', async () => {
    const wrapper = mountListCalendar(eventMap, displayedWeeks);

    await wrapper.find('.calendar-list__item').trigger('mouseenter', {
      clientX: 100,
      clientY: 100,
    });

    const hover = wrapper.findComponent(CalendarHover);
    expect(hover.exists()).toBe(true);
    expect(hover.props('hoveredEvent')).toEqual(event);

    await wrapper.find('.calendar-list__item').trigger('mouseleave');
    expect(wrapper.findComponent(CalendarHover).exists()).toBe(false);
  });

  it('positions the hover card with the default offsets when there is enough space', async () => {
    const originalInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    const originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');

    try {
      setViewport(1024, 768);

      const wrapper = mountListCalendar(eventMap, displayedWeeks);

      await wrapper.find('.calendar-list__item').trigger('mouseenter', {
        clientX: 100,
        clientY: 100,
      });

      mockHoverCardSize(wrapper.find('.event-hover-card').element);

      await wrapper.find('.calendar-list__item').trigger('mousemove', {
        clientX: 100,
        clientY: 100,
      });

      const positionStyle = wrapper.find('.event-hover-card').attributes('style');

      expect(positionStyle).toContain('left: 170px');
      expect(positionStyle).toContain('top: 116px');
    } finally {
      resetViewport(originalInnerWidth, originalInnerHeight);
    }
  });

  it('keeps the hover card inside the right and bottom viewport boundaries', async () => {
    const originalInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    const originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');

    try {
      setViewport(1024, 768);
      const wrapper = mountListCalendar(eventMap, displayedWeeks);

      await wrapper.find('.calendar-list__item').trigger('mouseenter', {
        clientX: 100,
        clientY: 100,
      });

      mockHoverCardSize(wrapper.find('.event-hover-card').element);
      await wrapper.find('.calendar-list__item').trigger('mousemove', {
        clientX: 1000,
        clientY: 760,
      });

      const positionStyle = wrapper.find('.event-hover-card').attributes('style');
      expect(positionStyle).toContain('left: 730px');
      expect(positionStyle).toContain('top: 644px');
    } finally {
      resetViewport(originalInnerWidth, originalInnerHeight);
    }
  });

  it('keeps the hover card inside the left and top viewport boundaries', async () => {
    const originalInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    const originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');

    try {
      setViewport(300, 200);
      const wrapper = mountListCalendar(eventMap, displayedWeeks);

      await wrapper.find('.calendar-list__item').trigger('mouseenter', {
        clientX: 100,
        clientY: 100,
      });

      mockHoverCardSize(wrapper.find('.event-hover-card').element);
      await wrapper.find('.calendar-list__item').trigger('mousemove', {
        clientX: 150,
        clientY: 90,
      });

      const positionStyle = wrapper.find('.event-hover-card').attributes('style');

      expect(positionStyle).toContain('left: 12px');
      expect(positionStyle).toContain('top: 12px');
    } finally {
      resetViewport(originalInnerWidth, originalInnerHeight);
    }
  });
});
