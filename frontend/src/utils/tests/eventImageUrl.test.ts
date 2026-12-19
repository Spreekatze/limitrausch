import { describe, expect, it } from 'vitest';
import { resolveEventImageUrl } from '../eventImageUrl';

describe('resolveEventImageUrl', () => {
  it('resolves server-stored event image paths through the API base URL', () => {
    expect(resolveEventImageUrl('/events/images/12345678-1234-1234-1234-123456789abc.png')).toBe(
      '/api/events/images/12345678-1234-1234-1234-123456789abc.png',
    );
  });

  it('leaves externally hosted image URLs unchanged', () => {
    expect(resolveEventImageUrl('https://example.test/event.png')).toBe(
      'https://example.test/event.png',
    );
    expect(resolveEventImageUrl(undefined)).toBeUndefined();
  });
});
