import type { Request } from "express";
import { authGuildSchema, type AuthGuild } from "../types/guildSchema.js";
import { HttpError } from "../errors/httpError.js";
import { discordTokenResponseSchema } from "../types/discordSchema.js";
import {
  reloadSession,
  saveSession,
  withSessionLock,
} from "./sessionLockService.js";

const DISCORD_TOKEN_URL = "https://discord.com/api/oauth2/token";
const DISCORD_USER_GUILDS_URL = "https://discord.com/api/users/@me/guilds";
const TOKEN_REFRESH_BUFFER_MS = 60_000; // in milliseconds

export async function getDiscordUserGuilds(
  accessToken: string,
): Promise<AuthGuild[]> {
  const response = await fetch(DISCORD_USER_GUILDS_URL, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new HttpError(
      response.status === 401 ? 401 : 502,
      "Discord OAuth user guild request failed.",
      { upstreamStatus: response.status },
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new HttpError(502, "Discord returned invalid guild data.");
  }

  const result = authGuildSchema.array().safeParse(data);
  if (!result.success) {
    throw new HttpError(502, "Discord returned invalid guild data.");
  }

  return result.data;
}

export async function getCurrentDiscordUserGuilds(
  request: Request,
): Promise<AuthGuild[]> {
  const accessToken = await getValidDiscordAccessToken(request);
  return getDiscordUserGuilds(accessToken);
}

export async function getValidDiscordAccessToken(
  request: Request,
): Promise<string> {
  const session = request.session;

  if (!session.discordAccessToken || !session.discordTokenExpiresAt) {
    throw new HttpError(401, "Discord authorization required.");
  }

  if (Date.now() < session.discordTokenExpiresAt - TOKEN_REFRESH_BUFFER_MS) {
    return session.discordAccessToken;
  }

  return withSessionLock(request, () => refreshDiscordAccessToken(request));
}

async function refreshDiscordAccessToken(request: Request): Promise<string> {
  await reloadSession(request);
  const currentSession = request.session;

  if (
    !currentSession.discordAccessToken ||
    !currentSession.discordTokenExpiresAt
  ) {
    throw new HttpError(401, "Discord authorization required.");
  }

  if (
    Date.now() <
    currentSession.discordTokenExpiresAt - TOKEN_REFRESH_BUFFER_MS
  ) {
    return currentSession.discordAccessToken;
  }

  if (!currentSession.discordRefreshToken) {
    throw new HttpError(401, "Discord reauthorization required.");
  }

  const response = await fetch(DISCORD_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID!,
      client_secret: process.env.DISCORD_CLIENT_SECRET!,
      grant_type: "refresh_token",
      refresh_token: currentSession.discordRefreshToken,
    }),
  });

  if (!response.ok) {
    throw new HttpError(502, "Discord token refresh failed.", {
      upstreamStatus: response.status,
    });
  }

  const data = await response.json();
  const parsed = discordTokenResponseSchema.safeParse(data);

  if (!parsed.success) {
    throw new HttpError(502, "Discord returned an invalid token.");
  }

  const tokenData = parsed.data;

  currentSession.discordAccessToken = tokenData.access_token;
  currentSession.discordRefreshToken = tokenData.refresh_token;
  currentSession.discordTokenExpiresAt =
    Date.now() + tokenData.expires_in * 1000;

  await saveSession(request);
  return tokenData.access_token;
}
