const storedImagePathPrefix = '/events/images/';

export function resolveEventImageUrl(imageUrl: string | undefined): string | undefined {
  if (!imageUrl?.startsWith(storedImagePathPrefix)) {
    return imageUrl;
  }

  const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
  return `${apiBaseUrl}${imageUrl}`;
}
