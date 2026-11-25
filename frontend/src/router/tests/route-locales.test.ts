import { describe, expect, it } from 'vitest';
import { addRouteAliases, getLocalizedPath } from '../route-locales';

describe('addRouteAliases', () => {
  it('appends the English alias to a string alias', () => {
    const route = { path: '/event-liste', alias: '/events-old', component: {} };

    expect(addRouteAliases([route])).toEqual([
      {
        path: '/event-liste',
        alias: ['/events-old', '/event-list'],
        component: route.component,
      },
    ]);
  });

  it('appends the English alias to existing aliases without replacing them', () => {
    const route = {
      path: '/event-liste',
      alias: ['/events-old', '/events-legacy'],
      component: {},
    };

    expect(addRouteAliases([route])[0]).toEqual({
      ...route,
      alias: ['/events-old', '/events-legacy', '/event-list'],
    });
  });

  it('adds an alias when the localized route has none', () => {
    const route = { path: '/gilden', component: {} };

    expect(addRouteAliases([route])[0]).toEqual({
      ...route,
      alias: ['/guilds'],
    });
  });

  it('leaves non-localized routes unchanged', () => {
    const route = { path: '/other', component: {} };

    expect(addRouteAliases([route])).toEqual([route]);
  });

  it('does not mutate the input routes or their existing aliases', () => {
    const routes = [
      {
        path: '/event-liste',
        alias: ['/events-old'],
        component: {},
      },
    ];

    const original = structuredClone(routes);

    addRouteAliases(routes);

    expect(routes).toEqual(original);
  });
});

const localizedPaths = [
  { german: '/ereignisse', english: '/events' },
  { german: '/profil', english: '/profile' },
  { german: '/übersicht', english: '/dashboard' },
  { german: '/gilden', english: '/guilds' },
  { german: '/event-liste', english: '/event-list' },
];

describe('getLocalizedPath', () => {
  it.each(localizedPaths)(
    'converts German path $german to English path $english',
    ({ german, english }) => {
      expect(getLocalizedPath(german, 'en')).toBe(english);
    },
  );

  it.each(localizedPaths)(
    'converts English path $english to German path $german',
    ({ german, english }) => {
      expect(getLocalizedPath(english, 'de')).toBe(german);
    },
  );

  it('preserves paths that are already in the requested language', () => {
    expect(getLocalizedPath('/events', 'en')).toBe('/events');
    expect(getLocalizedPath('/ereignisse', 'de')).toBe('/ereignisse');
  });

  it('accepts a trailing slash and returns the canonical localized path', () => {
    expect(getLocalizedPath('/event-liste/', 'en')).toBe('/event-list');
    expect(getLocalizedPath('/event-list/', 'de')).toBe('/event-liste');
  });

  it('returns an unmapped path unchanged for either language', () => {
    expect(getLocalizedPath('/not-translated', 'en')).toBe('/not-translated');
    expect(getLocalizedPath('/not-translated', 'de')).toBe('/not-translated');
  });

  it('requires a complete path match rather than translating a prefix', () => {
    expect(getLocalizedPath('/event-liste/archive', 'en')).toBe('/event-liste/archive');
    expect(getLocalizedPath('/event-list/archive', 'de')).toBe('/event-list/archive');
  });
});
