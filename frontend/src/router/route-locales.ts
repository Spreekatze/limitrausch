import type { RouteRecordRaw } from 'vue-router';

const routeAliases: Record<string, string> = {
  '/ereignisse': '/events',
  '/profil': '/profile',
  '/übersicht': '/dashboard',
  '/gilden': '/guilds',
  '/event-liste': '/event-list',
};

export function addRouteAliases(routes: RouteRecordRaw[]): RouteRecordRaw[] {
  return routes.flatMap((route) => {
    const englishPath = routeAliases[route.path];

    if (!englishPath) {
      return [route];
    }

    let existingAliases: string[];

    if (Array.isArray(route.alias)) {
      existingAliases = route.alias;
    } else if (route.alias) {
      existingAliases = [route.alias];
    } else {
      existingAliases = [];
    }

    return {
      ...route,
      alias: [...existingAliases, englishPath],
    };
  });
}

export function getLocalizedPath(path: string, language: 'de' | 'en'): string {
  const entries = Object.entries(routeAliases);

  for (const [germanPath, englishPath] of entries) {
    const sourcePath = language === 'en' ? germanPath : englishPath;
    const targetPath = language === 'en' ? englishPath : germanPath;
    const segments = sourcePath
      .split('/')
      .map((segment) => (segment.startsWith(':') ? '([^/]+)' : segment));
    const match = path.match(new RegExp(`^${segments.join('/')}/?$`));

    if (match) {
      let parameterIndex = 1;
      return targetPath.replace(/:[^/]+/g, () => match[parameterIndex++] ?? '');
    }
  }

  return path;
}
