import { EVENT_DIFFICULTY, EVENT_TYPE, type Event } from '@limitrausch/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatEventDay,
  formatEventTime,
  formatEventTitle,
  getEventColor,
  getEventTitle,
  getMonthlyCalendarStartDate,
  isCurrentMonth,
  isToday,
} from '../calendar';

const now = new Date(2026, 10, 3, 12);
const nowInSeconds = Math.floor(now.getTime() / 1000);

function createEvent(overrides: Partial<Event> = {}): Event {
  return {
    id: 1,
    lastUpdated: 1,
    eventType: EVENT_TYPE.RAID,
    startTime: nowInSeconds + 3600,
    endTime: nowInSeconds + 7200,
    isPublic: false,
    ...overrides,
  };
}

describe('event formatting', () => {
  it('formats a Unix timestamp as a local hour and minute', () => {
    const timestamp = new Date(2026, 10, 3, 17, 8).getTime() / 1000;

    expect(formatEventTime(timestamp)).toBe(
      new Date(timestamp * 1000).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    );
  });

  it('ignores seconds when formatting an event time', () => {
    const first = new Date(2026, 10, 3, 17, 8, 0).getTime() / 1000;
    const second = new Date(2026, 10, 3, 17, 8, 59).getTime() / 1000;

    expect(formatEventTime(first)).toBe(formatEventTime(second));
  });

  it('formats a Unix timestamp as a local two-digit day and month', () => {
    const timestamp = new Date(2026, 0, 5, 12).getTime() / 1000;

    expect(formatEventDay(timestamp)).toBe(
      new Date(timestamp * 1000).toLocaleDateString([], {
        day: '2-digit',
        month: '2-digit',
      }),
    );
  });

  it('ignores the time of day when formatting an event day', () => {
    const first = new Date(2026, 0, 5, 0, 0).getTime() / 1000;
    const second = new Date(2026, 0, 5, 23, 59).getTime() / 1000;

    expect(formatEventDay(first)).toBe(formatEventDay(second));
  });

  // TODO: remove the tests around the "-" format when switching to new system on aetheris discord
  it('splits a title at each hyphen and trims each part', () => {
    expect(formatEventTitle(' Trial - Enuo - Hard ')).toEqual(['Trial', 'Enuo', 'Hard']);
  });

  it('preserves empty parts around leading, trailing, and repeated hyphens', () => {
    expect(formatEventTitle(' - Enuo--Hard - ')).toEqual(['', 'Enuo', '', 'Hard', '']);
  });

  it('returns a single trimmed part when the title contains no hyphen', () => {
    expect(formatEventTitle(' Enuo ')).toEqual(['Enuo']);
  });
  // remove till here

  it('returns one empty part for an empty title', () => {
    expect(formatEventTitle('')).toEqual(['']);
  });

  it('prefers an explicit title over generated event content and goal', () => {
    expect(
      getEventTitle(
        createEvent({
          title: 'Custom title',
          eventContent: 'M1S',
          eventGoal: 'Clear',
        }),
      ),
    ).toBe('Custom title');
  });

  it('uses the explicit title for an undefined event type', () => {
    expect(
      getEventTitle(
        createEvent({
          eventType: EVENT_TYPE.UNDEFINED,
          title: 'Manual event',
          eventContent: 'ignored content',
          eventGoal: 'ignored goal',
        }),
      ),
    ).toBe('Manual event');
  });

  it('returns an empty title for an undefined event without a title', () => {
    expect(
      getEventTitle(
        createEvent({
          eventType: EVENT_TYPE.UNDEFINED,
          eventContent: 'ignored content',
          eventGoal: 'ignored goal',
        }),
      ),
    ).toBe('');
  });

  it('joins content and goal with a separator', () => {
    expect(getEventTitle(createEvent({ eventContent: 'M1S', eventGoal: 'Clear' }))).toBe(
      'M1S - Clear',
    );
  });

  it('returns content as title when no goal is provided', () => {
    expect(getEventTitle(createEvent({ eventContent: 'M1S' }))).toBe('M1S');
  });

  it('returns goal as title when no content is provided', () => {
    expect(getEventTitle(createEvent({ eventGoal: 'Clear' }))).toBe('Clear');
  });

  it('returns an empty string as title when neither content, goal, nor title is provided', () => {
    expect(getEventTitle(createEvent())).toBe('');
  });

  it('treats an empty explicit title as absent for a defined event type', () => {
    expect(
      getEventTitle(
        createEvent({
          title: '',
          eventContent: 'M1S',
        }),
      ),
    ).toBe('M1S');
  });
});

describe('getEventColor', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });

  afterEach(() => vi.useRealTimers());

  it('marks an event as archived when its end time is before now', () => {
    expect(getEventColor(createEvent({ endTime: nowInSeconds - 1 }))).toBe('archived');
  });

  it('does not mark an event as archived when its end time is exactly now', () => {
    expect(getEventColor(createEvent({ endTime: nowInSeconds }))).toBe('difficulty-unknown');
  });

  it('returns the event difficulty when the event has one', () => {
    expect(
      getEventColor(
        createEvent({
          eventDifficulty: EVENT_DIFFICULTY.HARD,
          discordGuild: { id: 'guild', textChannelId: '1408186147896819822' },
        }),
      ),
    ).toBe(String(EVENT_DIFFICULTY.HARD));
  });

  //TODO: remove this once aetheris switches to new system
  it.each([
    ['1408186147896819822', EVENT_DIFFICULTY.EASY],
    ['1408186073208852700', EVENT_DIFFICULTY.NORMAL],
    ['1408186117039067227', EVENT_DIFFICULTY.HARD],
  ])('uses the difficulty associated with channel %s', (textChannelId, difficulty) => {
    expect(getEventColor(createEvent({ discordGuild: { id: 'guild', textChannelId } }))).toBe(
      `difficulty-${difficulty}`,
    );
  });

  it('returns unknown difficulty when the event has no guild data', () => {
    expect(getEventColor(createEvent())).toBe('difficulty-unknown');
  });

  // TODO: remove this once aetheris switches to new system
  it('returns unknown difficulty for an unmapped text channel', () => {
    expect(
      getEventColor(createEvent({ discordGuild: { id: 'guild', textChannelId: 'unmapped' } })),
    ).toBe('difficulty-unknown');
  });

  it('prioritizes expiry over an explicit difficulty and mapped channel', () => {
    expect(
      getEventColor(
        createEvent({
          endTime: nowInSeconds - 1,
          eventDifficulty: EVENT_DIFFICULTY.NORMAL,
          discordGuild: { id: 'guild', textChannelId: '1408186117039067227' },
        }),
      ),
    ).toBe('archived');
  });
});

describe('calendar date helpers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });

  afterEach(() => vi.useRealTimers());

  it.each([
    ['first day of the current month', new Date(2026, 10, 1), true],
    ['last day of the current month', new Date(2026, 10, 30, 23, 59), true],
    ['previous month', new Date(2026, 9, 31), false],
    ['next month', new Date(2026, 11, 1), false],
    ['same month in another year', new Date(2025, 10, 3), false],
  ])('returns %s correctly', (_label, date, expected) => {
    expect(isCurrentMonth(date)).toBe(expected);
  });

  it('checks the month against the displayed calendar date', () => {
    expect(isCurrentMonth(new Date(2026, 11, 1), new Date(2026, 11, 15))).toBe(true);
    expect(isCurrentMonth(new Date(2026, 10, 30), new Date(2026, 11, 15))).toBe(false);
  });

  it.each([
    { label: 'start of today', date: new Date(2026, 10, 3, 0, 0), expected: true },
    { label: 'end of today', date: new Date(2026, 10, 3, 23, 59), expected: true },
    { label: 'another day', date: new Date(2026, 10, 4), expected: false },
    { label: 'another year', date: new Date(2025, 10, 3), expected: false },
    { label: 'another month', date: new Date(2026, 9, 3), expected: false },
  ])('returns $expected for $label', ({ date, expected }) => {
    expect(isToday(date)).toBe(expected);
  });

  it.each([
    { weekday: 'Monday', month: 5, expected: new Date(2026, 5, 1) },
    { weekday: 'Tuesday', month: 8, expected: new Date(2026, 7, 31) },
    { weekday: 'Wednesday', month: 3, expected: new Date(2026, 2, 30) },
    { weekday: 'Thursday', month: 0, expected: new Date(2025, 11, 29) },
    { weekday: 'Friday', month: 4, expected: new Date(2026, 3, 27) },
    { weekday: 'Saturday', month: 7, expected: new Date(2026, 6, 27) },
    { weekday: 'Sunday', month: 10, expected: new Date(2026, 9, 26) },
  ])('calculates the calendar start when the month begins on a $weekday', ({ month, expected }) => {
    vi.setSystemTime(new Date(2026, month, 15, 12));

    expect(getMonthlyCalendarStartDate()).toEqual(expected);
  });
});
