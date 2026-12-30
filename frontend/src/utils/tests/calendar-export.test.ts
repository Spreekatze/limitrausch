import { EVENT_DIFFICULTY, EVENT_TYPE, type Event } from '@limitrausch/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadWeeklyCalendarAsImage } from '../calendar-export';
import { formatEventTime } from '../calendar';

const styleValues: Record<string, string> = {
  '--calendar-export-font-family': 'Arial',
  '--calendar-export-gradient-start': '#111111',
  '--calendar-export-gradient-middle': '#222222',
  '--calendar-export-gradient-end': '#333333',
  '--calendar-export-title-start': '#444444',
  '--calendar-export-title-end': '#555555',
  '--calendar-export-title-outline': '#666666',
  '--calendar-export-title-shadow': '#777777',
  '--calendar-export-panel-shadow': '#888888',
  '--calendar-export-surface': '#999999',
  '--calendar-export-text': '#aaaaaa',
  '--calendar-export-text-muted': '#bbbbbb',
  '--calendar-export-difficulty-1': '#cccccc',
  '--calendar-export-difficulty-2': '#dddddd',
  '--calendar-export-difficulty-3': '#eeeeee',
  '--calendar-export-difficulty-4': '#ffffff',
};

const exportNow = new Date(2026, 10, 2, 12);
const weekDays = Array.from({ length: 7 }, (_, index) => new Date(2026, 10, 2 + index));
const guildName = 'Aetheris Community';

const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
const originalStyleValues = new Map(
  Object.keys(styleValues).map((name) => [
    name,
    document.documentElement.style.getPropertyValue(name),
  ]),
);

const gradient = { addColorStop: vi.fn() } as unknown as CanvasGradient;
const fillText = vi.fn();
const scaleContext = vi.fn();
const measureText = vi.fn((text: string) => ({ width: text.length }));
const canvasToDataUrl = vi.fn((type?: string) =>
  type === 'image/png' ? 'data:image/png;base64,calendar' : '',
);
const measuringContext = { measureText } as unknown as CanvasRenderingContext2D;
const context = {
  scale: scaleContext,
  createLinearGradient: vi.fn(() => gradient),
  fillRect: vi.fn(),
  drawImage: vi.fn(),
  save: vi.fn(),
  restore: vi.fn(),
  beginPath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  quadraticCurveTo: vi.fn(),
  closePath: vi.fn(),
  fill: vi.fn(),
  translate: vi.fn(),
  rotate: vi.fn(),
  strokeText: vi.fn(),
  fillText,
} as unknown as CanvasRenderingContext2D;

const event = {
  id: 1,
  lastUpdated: 1,
  eventType: EVENT_TYPE.RAID,
  startTime: Math.floor(exportNow.getTime() / 1000) + 3600,
  endTime: Math.floor(exportNow.getTime() / 1000) + 7200,
  eventContent: 'M1S',
  eventGoal: 'Clear',
  eventDifficulty: EVENT_DIFFICULTY.EASY,
  isPublic: false,
} satisfies Event;

describe('downloadWeeklyCalendarAsImage', () => {
  let clickedDownloads: Array<{ download: string; href: string }>;
  let requestedContexts: CanvasRenderingContext2D[];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(exportNow);
    clickedDownloads = [];
    requestedContexts = [];

    vi.clearAllMocks();
    measureText.mockReset();

    for (const [name, value] of Object.entries(styleValues)) {
      document.documentElement.style.setProperty(name, value);
    }

    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { load: vi.fn().mockResolvedValue([]) },
    });

    vi.stubGlobal(
      'Image',
      class {
        src = '';
        width = 300;
        height = 100;
        naturalWidth = 300;
        naturalHeight = 100;

        decode() {
          return Promise.resolve();
        }
      },
    );

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      const requestedContext = requestedContexts.length === 0 ? measuringContext : context;
      requestedContexts.push(requestedContext);
      return requestedContext;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(canvasToDataUrl);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clickedDownloads.push({ download: this.download, href: this.href });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    if (originalFonts) {
      Object.defineProperty(document, 'fonts', originalFonts);
    } else {
      Reflect.deleteProperty(document, 'fonts');
    }
    for (const [name, value] of originalStyleValues) {
      if (value) {
        document.documentElement.style.setProperty(name, value);
      } else {
        document.documentElement.style.removeProperty(name);
      }
    }
  });

  it('exports seven consecutive days with the correct week period', async () => {
    await downloadWeeklyCalendarAsImage(weekDays, new Map(), guildName);
    const weekdays = [
      'Montag',
      'Dienstag',
      'Mittwoch',
      'Donnerstag',
      'Freitag',
      'Samstag',
      'Sonntag',
    ];

    const renderedWeekdays = fillText.mock.calls
      .map(([text]) => text)
      .filter((text) => weekdays.includes(text));

    expect(fillText).toHaveBeenCalledWith(
      '02.11. - 08.11.',
      expect.any(Number),
      expect.any(Number),
    );

    expect(renderedWeekdays).toEqual(weekdays);
    expect(fillText.mock.calls.filter(([text]) => text === 'Keine Events')).toHaveLength(7);
    expect(canvasToDataUrl).toHaveBeenCalledExactlyOnceWith('image/png');

    expect(clickedDownloads).toEqual([
      {
        download: 'Aetheris-Community-week-2026-11-02.png',
        href: 'data:image/png;base64,calendar',
      },
    ]);
  });

  it('replaces unsafe characters and repeated whitespace in the server filename', async () => {
    await downloadWeeklyCalendarAsImage(weekDays, new Map(), '  Aetheris / Community  ');

    expect(clickedDownloads[0]?.download).toBe('Aetheris-Community-week-2026-11-02.png');
  });

  it('omits a server name that cannot produce a filename', async () => {
    await downloadWeeklyCalendarAsImage(weekDays, new Map(), ' / ? ');

    expect(clickedDownloads).toEqual([
      {
        download: 'week-2026-11-02.png',
        href: 'data:image/png;base64,calendar',
      },
    ]);
  });

  it('uses separate measuring and drawing canvas contexts', async () => {
    const multiWordEvent: Event = { ...event, eventGoal: 'First attempt long' };
    await downloadWeeklyCalendarAsImage(
      weekDays,
      new Map([[weekDays[0]!.toDateString(), [multiWordEvent]]]),
      guildName,
    );

    expect(requestedContexts).toEqual([measuringContext, context]);
    expect(measureText).toHaveBeenCalled();
    expect(scaleContext).toHaveBeenCalledOnce();
    expect(fillText).toHaveBeenCalled();
  });

  it('renders events on their matching days with correct times and titles', async () => {
    const secondEvent: Event = {
      ...event,
      id: 2,
      eventContent: 'M2S',
      eventGoal: 'Practice',
      startTime: event.startTime + 2 * 60 * 60,
      endTime: event.endTime + 2 * 60 * 60,
    };
    const thirdEvent: Event = {
      ...event,
      id: 3,
      eventContent: 'M3S',
      eventGoal: 'Kill',
      startTime:
        new Date(
          weekDays[2]!.getFullYear(),
          weekDays[2]!.getMonth(),
          weekDays[2]!.getDate(),
          18,
        ).getTime() / 1000,
      endTime:
        new Date(
          weekDays[2]!.getFullYear(),
          weekDays[2]!.getMonth(),
          weekDays[2]!.getDate(),
          20,
        ).getTime() / 1000,
    };

    await downloadWeeklyCalendarAsImage(
      weekDays,
      new Map([
        [weekDays[0]!.toDateString(), [event, secondEvent]],
        [weekDays[2]!.toDateString(), [thirdEvent]],
      ]),
      guildName,
    );

    const relevantTexts = fillText.mock.calls
      .map(([text]) => text)
      .filter((text) =>
        [
          'Montag',
          'Dienstag',
          'Mittwoch',
          'Donnerstag',
          'M1S',
          'Clear',
          'M2S',
          'Practice',
          'M3S',
          'Kill',
        ].includes(text),
      );

    expect(relevantTexts).toEqual([
      'Montag',
      'M1S',
      'Clear',
      'M2S',
      'Practice',
      'Dienstag',
      'Mittwoch',
      'M3S',
      'Kill',
      'Donnerstag',
    ]);

    expect(fillText).toHaveBeenCalledWith(
      `${formatEventTime(event.startTime)} - ${formatEventTime(event.endTime)}`,
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    );
    expect(fillText).toHaveBeenCalledWith(
      `${formatEventTime(secondEvent.startTime)} - ${formatEventTime(secondEvent.endTime)}`,
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    );
    expect(fillText).toHaveBeenCalledWith(
      `${formatEventTime(thirdEvent.startTime)} - ${formatEventTime(thirdEvent.endTime)}`,
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    );
    expect(fillText.mock.calls.filter(([text]) => text === 'Keine Events')).toHaveLength(5);
  });

  it.each([
    {
      label: 'fits within the column',
      characterWidth: 1,
      expectedLines: ['First attempt long'],
    },
    {
      label: 'exceeds the column width',
      characterWidth: 20,
      expectedLines: ['First', 'attempt', 'long'],
    },
  ])('renders an event title that $label', async ({ characterWidth, expectedLines }) => {
    measureText.mockImplementation((text: string) => ({
      width: text.length * characterWidth,
    }));

    const longTitleEvent: Event = {
      ...event,
      eventGoal: 'First attempt long',
    };

    await downloadWeeklyCalendarAsImage(
      weekDays,
      new Map([[weekDays[0]!.toDateString(), [longTitleEvent]]]),
      guildName,
    );

    const renderedLines = fillText.mock.calls
      .map(([text]) => text)
      .filter((text) => ['First attempt long', 'First', 'attempt', 'long'].includes(text));

    expect(renderedLines).toEqual(expectedLines);
  });

  it('rejects an empty week instead of generating an invalid filename', async () => {
    await expect(downloadWeeklyCalendarAsImage([], new Map(), guildName)).rejects.toThrow(
      'Die aktuelle Woche konnte nicht ermittelt werden.',
    );
    expect(clickedDownloads).toHaveLength(0);
    expect(canvasToDataUrl).not.toHaveBeenCalled();
  });

  it.each([
    { label: 'measuring', failOnCall: 1 },
    { label: 'rendering', failOnCall: 2 },
  ])('reports an unavailable $label canvas', async ({ failOnCall }) => {
    const getContextMock = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');

    if (failOnCall === 2) {
      getContextMock.mockReturnValueOnce(measuringContext);
    }

    getContextMock.mockReturnValueOnce(null);

    await expect(downloadWeeklyCalendarAsImage(weekDays, new Map(), guildName)).rejects.toThrow(
      'Canvas ist in diesem Browser nicht verfügbar.',
    );

    expect(getContextMock).toHaveBeenCalledTimes(failOnCall);
    expect(canvasToDataUrl).not.toHaveBeenCalled();
    expect(clickedDownloads).toHaveLength(0);
  });

  it('rejects export when a required CSS variable is missing', async () => {
    document.documentElement.style.removeProperty('--calendar-export-gradient-middle');

    await expect(downloadWeeklyCalendarAsImage(weekDays, new Map(), guildName)).rejects.toThrow(
      'Theme-Farbe --calendar-export-gradient-middle ist nicht definiert.',
    );

    expect(canvasToDataUrl).not.toHaveBeenCalled();
    expect(clickedDownloads).toHaveLength(0);
  });

  it('propagates image decoding errors without downloading a broken image', async () => {
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        decode() {
          return Promise.reject(new Error('Image decode failed'));
        }
      },
    );

    await expect(downloadWeeklyCalendarAsImage(weekDays, new Map(), guildName)).rejects.toThrow(
      'Image decode failed',
    );

    expect(canvasToDataUrl).not.toHaveBeenCalled();
    expect(clickedDownloads).toHaveLength(0);
  });
});
