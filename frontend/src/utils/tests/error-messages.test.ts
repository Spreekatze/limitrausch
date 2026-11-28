import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/apiError';
import { getUserErrorMessage } from '../error-messages';

describe('user-facing error messages', () => {
  it.each([
    ['NOT_FOUND', 404, 'Die angeforderte Ressource wurde nicht gefunden.'],
    ['VALIDATION_ERROR', 400, 'Bitte überprüfe deine Eingaben.'],
  ] as const)(
    'uses the stable localized message for API error %s',
    (code, statusCode, expectedMessage) => {
      expect(getUserErrorMessage(new ApiError(code, statusCode))).toBe(expectedMessage);
    },
  );

  it.each([
    new Error('private details'),
    'failure',
    null,
    undefined,
    { code: 'NOT_FOUND', message: 'private details' },
  ])('does not expose arbitrary error details to users: %o', (error) => {
    expect(getUserErrorMessage(error)).toBe(
      'Es ist ein unerwarteter Fehler aufgetreten. Bitte versuche es erneut.',
    );
  });
});
