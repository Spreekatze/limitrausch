import express from "express";
import crypto from "crypto";
import {
  authStatusResponseSchema,
  authUserSchema,
  discordOAuthUserSchema,
  type AuthUser,
} from "@limitrausch/contracts";
import { HttpError } from "../errors/httpError.js";
import { mapGuildDataToUserGuild } from "../mapping/guildMapping.js";
import { getGuilds } from "../discordBot/guildService.js";
import { discordTokenResponseSchema } from "../types/discordSchema.js";
import {
  getDiscordUserGuilds,
  getValidDiscordAccessToken,
} from "../services/discordService.js";
import {
  reloadSession,
  reloadSessionIfPresent,
  saveSession,
  withSessionLock,
} from "../services/sessionLockService.js";

const router = express.Router();
const MAX_PENDING_LOGINS = 5;
const AUTH_USER_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

async function fetchAuthUser(
  accessToken: string,
  previousUser?: AuthUser,
): Promise<AuthUser> {
  const userResponse = await fetch("https://discord.com/api/users/@me", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!userResponse.ok) {
    throw new HttpError(502, "Discord OAuth user request failed.", {
      upstreamStatus: userResponse.status,
    });
  }

  const discordOAuthUserResult = discordOAuthUserSchema.safeParse(
    await userResponse.json(),
  );
  if (!discordOAuthUserResult.success) {
    throw new HttpError(502, "Discord returned invalid user data.");
  }

  const discordOAuthUser = discordOAuthUserResult.data;

  const [discordUserGuilds, botGuilds] = await Promise.all([
    getDiscordUserGuilds(accessToken),
    getGuilds(),
  ]);
  const botGuildIds = new Set(botGuilds.map((guild) => guild.id));
  const userGuilds = await Promise.all(
    discordUserGuilds.map((guild) =>
      mapGuildDataToUserGuild(discordOAuthUser.id, guild, botGuildIds),
    ),
  );

  // Get whitelist for admin users
  const whitelist = process.env.DISCORD_USER_ID_WHITELIST?.split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  return authUserSchema.parse({
    id: discordOAuthUser.id,
    username: discordOAuthUser.global_name,
    avatar: discordOAuthUser.avatar,
    preferences: previousUser?.preferences,
    isAdmin: Boolean(whitelist?.includes(discordOAuthUser.id)),
    userGuilds,
  });
}

router.get("/discord", async (request, response, next) => {
  try {
    const redirectUrl = await withSessionLock(request, async () => {
      await reloadSessionIfPresent(request);

      // User is already logged in, redirect to home page
      if (request.session.authUser) {
        return "/";
      }

      const clientId = process.env.DISCORD_CLIENT_ID;
      if (!clientId) {
        throw new HttpError(500, "Discord OAuth is not configured.");
      }

      // Generate a random state parameter for CSRF protection
      const state = crypto.randomBytes(32).toString("hex");
      const pending = request.session.discordOAuthStates ?? [];
      request.session.discordOAuthStates = [...pending, state].slice(
        -MAX_PENDING_LOGINS,
      );

      // Redirect the user to Discord's OAuth2 authorization page
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: process.env.DISCORD_REDIRECT_URI!,
        response_type: "code",
        scope: "identify guilds",
        state,
      });
      await saveSession(request);
      return `https://discord.com/api/oauth2/authorize?${params.toString()}`;
    });

    response.redirect(redirectUrl);
  } catch (error: unknown) {
    next(error);
  }
});

router.get("/discord/callback", async (request, response, next) => {
  try {
    const frontendUrl = await withSessionLock(request, async () => {
      await reloadSession(request);

      const code = request.query.code as string;
      if (!code) {
        throw new HttpError(400, "Missing authorization code.");
      }

      const state = request.query.state;
      const pending = request.session.discordOAuthStates;
      if (typeof state !== "string" || !pending?.includes(state)) {
        throw new HttpError(400, "Invalid OAuth state parameter.");
      }
      const remaining = pending.filter((value) => value !== state);
      if (remaining.length) {
        request.session.discordOAuthStates = remaining;
      } else {
        delete request.session.discordOAuthStates;
      }
      await saveSession(request);

      const configuredFrontendUrl = process.env.FRONTEND_URL;
      if (request.session.authUser) {
        if (!configuredFrontendUrl)
          throw new HttpError(500, "Frontend URL is not configured.");
        return configuredFrontendUrl;
      }

      const tokenResponse = await fetch(
        "https://discord.com/api/oauth2/token",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            client_id: process.env.DISCORD_CLIENT_ID!,
            client_secret: process.env.DISCORD_CLIENT_SECRET!,
            grant_type: "authorization_code",
            code,
            redirect_uri: process.env.DISCORD_REDIRECT_URI!,
          }),
        },
      );
      if (!tokenResponse.ok) {
        throw new HttpError(502, "Discord OAuth token request failed.", {
          upstreamStatus: tokenResponse.status,
        });
      }
      const tokenResult = await tokenResponse.json();
      const tokenParsed = discordTokenResponseSchema.safeParse(tokenResult);
      if (!tokenParsed.success) {
        throw new HttpError(502, "Discord returned an invalid token.");
      }
      const tokenData = tokenParsed.data;

      //TODO: fetch preferences and get them in the session.authuser
      const authUser = await fetchAuthUser(tokenData.access_token);
      if (!configuredFrontendUrl) {
        throw new HttpError(500, "Frontend URL is not configured.");
      }

      request.session.authUser = authUser;
      request.session.discordUserDataFetchedAt = Date.now();

      request.session.discordAccessToken = tokenData.access_token;
      request.session.discordRefreshToken = tokenData.refresh_token;
      request.session.discordTokenExpiresAt =
        Date.now() + tokenData.expires_in * 1000;

      await saveSession(request);
      return configuredFrontendUrl;
    });

    response.redirect(`${frontendUrl}/dashboard`);
  } catch (error: unknown) {
    next(error);
  }
});

router.get("/me", async (request, response, next) => {
  if (!request.session.authUser) {
    response.json(
      authStatusResponseSchema.parse({ loggedIn: false, user: null }),
    );
    return;
  }

  try {
    let user = request.session.authUser;
    const isStale =
      !request.session.discordUserDataFetchedAt ||
      Date.now() - request.session.discordUserDataFetchedAt >=
        AUTH_USER_REFRESH_INTERVAL_MS;

    if (isStale) {
      const accessToken = await getValidDiscordAccessToken(request);
      user = await withSessionLock(request, async () => {
        await reloadSession(request);
        const currentUser = request.session.authUser;
        if (!currentUser) {
          throw new HttpError(401, "Discord authorization required.");
        }

        const currentUserDataFetchedAt =
          request.session.discordUserDataFetchedAt;
        if (
          currentUserDataFetchedAt &&
          Date.now() - currentUserDataFetchedAt < AUTH_USER_REFRESH_INTERVAL_MS
        ) {
          return currentUser;
        }

        const refreshedUser = await fetchAuthUser(accessToken, currentUser);
        request.session.authUser = refreshedUser;
        request.session.discordUserDataFetchedAt = Date.now();
        await saveSession(request);
        return refreshedUser;
      });
    }

    response.json(
      authStatusResponseSchema.parse({
        loggedIn: true,
        user,
      }),
    );
  } catch (error: unknown) {
    next(error);
  }
});

router.post("/logout", async (request, response, next) => {
  try {
    await withSessionLock(
      request,
      () =>
        new Promise<void>((resolve, reject) => {
          request.session.destroy((error) => {
            if (error) reject(error);
            else resolve();
          });
        }),
    );
    response.clearCookie("connect.sid"); // Clear the session cookie
    response.json(
      authStatusResponseSchema.parse({
        loggedIn: false,
        user: null,
      }),
    );
  } catch (error: unknown) {
    next(error);
  }
});

//TODO: think about expiration of access token, refresh and revoke token

export default router;
