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

export function filterCalendarEvents(
  events: readonly Event[],
  filters: CalendarEventFilters,
): Event[] {
  return events.filter((event) => matchesCalendarEventFilters(event, filters));
}

function matchesCalendarEventFilters(event: Event, filters: CalendarEventFilters): boolean {
  if (filters.guildIds.length > 0 && !filters.guildIds.includes(event.discordGuild?.id ?? '')) {
    return false;
  }

  return true;
}
