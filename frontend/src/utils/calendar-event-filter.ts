import type { Event } from '@limitrausch/contracts';

export interface CalendarEventFilters {
  guildIds: string[];
}

export interface CalendarEventGuildOption {
  id: string;
  name: string;
}

export function createCalendarEventFilters(): CalendarEventFilters {
  return { guildIds: [] };
}

export function getCalendarEventGuildOptions(events: readonly Event[]): CalendarEventGuildOption[] {
  const guilds = new Map<string, string>();
  for (const event of events) {
    const guild = event.discordGuild;
    if (guild) {
      guilds.set(guild.id, guild.name ?? guild.id);
    }
  }

  return [...guilds]
    .map(([id, name]) => ({ id, name }))
    .sort((first, second) => first.name.localeCompare(second.name));
}

export function filterCalendarEventsByUserFilter(
  events: readonly Event[],
  filters: CalendarEventFilters,
): Event[] {
  return events.filter((event) => matchesCalendarEventFilters(event, filters));
}

export function filterCalendarEventsByGuild(
  eventsByDay: ReadonlyMap<string, readonly Event[]>,
  guildId: string,
): Map<string, Event[]> {
  const filteredEventsByDay = new Map<string, Event[]>();

  for (const [day, dayEvents] of eventsByDay) {
    const guildEvents = dayEvents.filter((event) => event.discordGuild?.id === guildId);
    if (guildEvents.length > 0) {
      filteredEventsByDay.set(day, guildEvents);
    }
  }

  return filteredEventsByDay;
}

function matchesCalendarEventFilters(event: Event, filters: CalendarEventFilters): boolean {
  if (filters.guildIds.length > 0 && !filters.guildIds.includes(event.discordGuild?.id ?? '')) {
    return false;
  }

  return true;
}
