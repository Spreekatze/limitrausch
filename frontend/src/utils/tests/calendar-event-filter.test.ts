import { EVENT_TYPE, type Event } from '@limitrausch/contracts';
import { describe, expect, it } from 'vitest';
import {
  createCalendarEventFilters,
  filterCalendarEvents,
  getCalendarEventGuildOptions,
} from '../calendar-event-filter';

function createEvent(id: number, overrides: Partial<Event> = {}): Event {
  return {
    id,
    lastUpdated: 1,
    eventType: EVENT_TYPE.RAID,
    startTime: 100,
    endTime: 200,
    isPublic: false,
    ...overrides,
  };
}

const events: Event[] = [
  createEvent(1, {
    title: 'Alpha – Raid',
    discordGuild: { id: 'guild-a', name: 'Alpha' },
  }),
  createEvent(2, {
    title: 'Beta – Raid',
    startTime: 300,
    discordGuild: { id: 'guild-b', name: 'Beta' },
  }),
  createEvent(3, {
    title: 'SE-Event',
    startTime: 300,
  }),
  createEvent(4, {
    title: 'Alpha – Trial',
    eventType: EVENT_TYPE.TRIAL,
    startTime: 500,
    discordGuild: { id: 'guild-a', name: 'Alpha' },
  }),
  createEvent(5, {
    title: 'Unbenannter Server',
    startTime: 600,
    discordGuild: { id: 'guild-c' },
  }),
  createEvent(6, {
    title: 'Beta – Training',
    startTime: 700,
    discordGuild: { id: 'guild-b', name: 'Beta' },
  }),
];

describe('calendar event filters', () => {
  it('keeps all events when no criteria are selected', () => {
    expect(filterCalendarEvents(events, createCalendarEventFilters())).toEqual(events);
  });

  it('keeps every event from one selected guild and excludes other and unassigned events', () => {
    const filteredEvents = filterCalendarEvents(events, { guildIds: ['guild-a'] });

    expect(filteredEvents.map((event) => event.id)).toEqual([1, 4]);
  });

  it('combines multiple selected guilds while preserving the original event order', () => {
    const filteredEvents = filterCalendarEvents(events, {
      guildIds: ['guild-c', 'guild-b'],
    });

    expect(filteredEvents.map((event) => event.id)).toEqual([2, 5, 6]);
  });

  it('builds sorted, unique guild options with an id fallback for missing names', () => {
    const options = getCalendarEventGuildOptions([
      ...events,
      createEvent(7, { discordGuild: { id: 'guild-a', name: 'Alpha' } }),
    ]);

    expect(options).toEqual([
      { id: 'guild-a', name: 'Alpha' },
      { id: 'guild-b', name: 'Beta' },
      { id: 'guild-c', name: 'guild-c' },
    ]);
  });
});
