import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { EVENT_TYPE, type Event } from '@limitrausch/contracts';
import CalendarHover from '../CalendarHover.vue';
import CalendarGrid from '../CalendarGrid.vue';

const routerMock = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('vue-router', () => ({
  useRouter: () => routerMock,
}));

const day = new Date(2026, 10, 14, 12);
const event: Event = {
  id: 8,
  lastUpdated: 123,
  title: 'The Unmaking',
  description: 'Clear attempt',
  eventType: EVENT_TYPE.TRIAL,
  startTime: Math.floor(day.getTime() / 1000),
  endTime: Math.floor(day.getTime() / 1000) + 3600,
  isPublic: false,
  leader: { id: 'leader-1', name: 'Raid lead' },
  discordGuild: { id: 'guild-1', name: 'Aetheris' },
};
const eventsByDay = new Map([[day.toDateString(), [event]]]);
const displayedWeeks = [[day]];
const global = {
  stubs: ['QCard', 'QCardSection', 'QCardActions', 'QIcon', 'QSeparator', 'QImg'],
  renderStubDefaultSlot: true,
};

function mountCalendarGrid(viewMonthly = true) {
  return mount(CalendarGrid, {
    props: { eventsByDay, displayedWeeks, viewMonthly, currentDate: day },
    global,
  });
}

describe('CalendarGrid', () => {
  it('renders the event in its day and uses the monthly event-list height', () => {
    const wrapper = mountCalendarGrid();

    expect(wrapper.find('.calendar-table').classes()).not.toContain('calendar-table--weekly');
    expect(wrapper.findAll('.calendar-day')).toHaveLength(1);
    expect(wrapper.find('.calendar-event').text()).toContain('The Unmaking');
    expect(wrapper.find('.calendar-event-list').attributes('style')).toContain('max-height: 200px');
  });

  it('uses the weekly class and event-list height for the weekly view', () => {
    const wrapper = mountCalendarGrid(false);

    expect(wrapper.find('.calendar-table').classes()).toContain('calendar-table--weekly');
    expect(wrapper.find('.calendar-event-list').attributes('style')).toContain('max-height: 500px');
  });

  it('renders exactly the Monday-to-Sunday dates supplied for the weekly view', () => {
    const week = Array.from({ length: 7 }, (_, index) => new Date(2026, 9, 26 + index, 12));
    const outsideMonthDay = new Date(2026, 9, 31, 12);
    const currentDate = new Date(2026, 10, 1, 12);
    const wrapper = mount(CalendarGrid, {
      props: {
        eventsByDay: new Map([[outsideMonthDay.toDateString(), [event]]]),
        displayedWeeks: [week],
        viewMonthly: false,
        currentDate,
      },
      global,
    });

    expect(wrapper.findAll('tbody tr')).toHaveLength(1);
    expect(wrapper.findAll('.calendar-day')).toHaveLength(7);
    expect(wrapper.findAll('.calendar-day__number').map((dayNumber) => dayNumber.text())).toEqual([
      '26',
      '27',
      '28',
      '29',
      '30',
      '31',
      '1',
    ]);
    expect(
      wrapper.findAll('.calendar-day').every((calendarDay) => {
        return (
          !calendarDay.classes().includes('calendar-day--inactive') &&
          !calendarDay.classes().includes('calendar-day--scroll-disabled')
        );
      }),
    ).toBe(true);
    expect(wrapper.find('.calendar-event').classes()).not.toContain('calendar-event--inactive');
    expect(wrapper.findAll('thead th').map((weekday) => weekday.text())).toEqual([
      'Montag',
      'Dienstag',
      'Mittwoch',
      'Donnerstag',
      'Freitag',
      'Samstag',
      'Sonntag',
    ]);
  });

  it('disables scroll controls for days outside the displayed month', async () => {
    const outsideDay = new Date(2026, 9, 31, 12);
    const wrapper = mount(CalendarGrid, {
      props: {
        eventsByDay: new Map(),
        displayedWeeks: [[outsideDay]],
        viewMonthly: true,
        currentDate: day,
      },
      global,
    });
    const eventList = wrapper.find('.calendar-event-list');
    Object.defineProperties(eventList.element, {
      scrollTop: { configurable: true, writable: true, value: 0 },
      clientHeight: { configurable: true, value: 100 },
      scrollHeight: { configurable: true, value: 300 },
    });
    const scrollBy = vi.fn();
    Object.defineProperty(eventList.element, 'scrollBy', { configurable: true, value: scrollBy });

    await eventList.trigger('scroll');

    const downIndicator = wrapper.find('.scroll-indicator--bottom');
    expect(downIndicator.attributes('aria-disabled')).toBe('true');
    expect(downIndicator.classes()).toContain('scroll-indicator--disabled');
    await downIndicator.trigger('click');
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('shows the selected event in the hover component and navigates to it on click', async () => {
    routerMock.push.mockReset();
    const wrapper = mountCalendarGrid();

    await wrapper.find('.calendar-event').trigger('mouseenter', {
      clientX: 100,
      clientY: 100,
    });

    const hover = wrapper.findComponent(CalendarHover);
    expect(hover.exists()).toBe(true);
    expect(hover.props('hoveredEvent')).toEqual(event);

    await wrapper.find('.calendar-event').trigger('click');
    expect(routerMock.push).toHaveBeenCalledWith({
      name: '/event',
      query: { id: event.id },
    });
    // Positioning of the hover component is tested in CalendarHover.test.ts

    await wrapper.find('.calendar-event').trigger('mouseleave');
    expect(wrapper.findComponent(CalendarHover).exists()).toBe(false);
  });

  it('updates and uses the event-list scroll indicators', async () => {
    const wrapper = mountCalendarGrid();
    const eventList = wrapper.find('.calendar-event-list').element as HTMLElement;
    Object.defineProperties(eventList, {
      scrollTop: { configurable: true, writable: true, value: 0 },
      clientHeight: { configurable: true, value: 100 },
      scrollHeight: { configurable: true, value: 300 },
    });
    const scrollBy = vi.fn();
    Object.defineProperty(eventList, 'scrollBy', { configurable: true, value: scrollBy });

    await wrapper.find('.calendar-event-list').trigger('scroll');
    expect(wrapper.find('.scroll-indicator--top').exists()).toBe(false);
    expect(wrapper.find('.scroll-indicator--bottom').exists()).toBe(true);

    eventList.scrollTop = 10;
    await wrapper.find('.calendar-event-list').trigger('scroll');
    expect(wrapper.find('.scroll-indicator--top').exists()).toBe(true);
    expect(wrapper.find('.scroll-indicator--bottom').exists()).toBe(true);

    await wrapper.find('.scroll-indicator--bottom').trigger('click');
    expect(scrollBy).toHaveBeenCalledWith({ top: 80, behavior: 'smooth' });

    eventList.scrollTop = 200;
    await wrapper.find('.calendar-event-list').trigger('scroll');
    expect(wrapper.find('.scroll-indicator--top').exists()).toBe(true);
    expect(wrapper.find('.scroll-indicator--bottom').exists()).toBe(false);
  });
});
