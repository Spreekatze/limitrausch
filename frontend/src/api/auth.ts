import { authStatusResponseSchema, type AuthStatusResponse } from '@limitrausch/contracts';
import { ApiError, handleApiError, readApiResponseJson } from './apiError';

export function beginDiscordLogin(): void {
  const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
  window.location.assign(`${apiBaseUrl}/auth/discord`);
}

export async function getLoginStatus(): Promise<AuthStatusResponse> {
  const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
  const response = await fetch(`${apiBaseUrl}/auth/me`, {
    credentials: 'include', // TODO: take proper care of CORS later
  });

  if (!response.ok) {
    await handleApiError(response);
  }

  const result = authStatusResponseSchema.safeParse(await readApiResponseJson(response));
  if (!result.success) {
    throw new ApiError('INVALID_API_RESPONSE', 502);
  }

  return result.data;
}

export async function logout(): Promise<void> {
  const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
  const response = await fetch(`${apiBaseUrl}/auth/logout`, {
    method: 'POST',
    credentials: 'include', // TODO: take proper care of CORS later
  });
  if (!response.ok) {
    await handleApiError(response);
  }

  const result = authStatusResponseSchema.safeParse(await readApiResponseJson(response));
  if (!result.success) {
    throw new ApiError('INVALID_API_RESPONSE', 502);
  }

  return;
}
