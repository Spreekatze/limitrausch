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

const router = express.Router();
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

function saveSession(request: express.Request): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.save((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

router.get("/discord", (request, response) => {
  // User is already logged in, redirect to home page
  if (request.session.authUser) {
    response.redirect("/");
    return;
  }

  const clientId = process.env.DISCORD_CLIENT_ID;
  if (!clientId) {
    throw new HttpError(500, "Discord OAuth is not configured.");
  }

  const state = crypto.randomBytes(32).toString("hex"); // Generate a random state parameter for CSRF protection
  request.session.discordOAuthState = state; // Store the state in the session for later verification

  // Redirect the user to Discord's OAuth2 authorization page
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: process.env.DISCORD_REDIRECT_URI!,
    response_type: "code",
    scope: "identify guilds",
    state: state,
  });
  const discordAuthUrl = `https://discord.com/api/oauth2/authorize?${params.toString()}`;
  response.redirect(discordAuthUrl);
});

router.get("/discord/callback", async (request, response, next) => {
  // Handle the callback from Discord after user authorization
  const code = request.query.code as string;
  if (!code) {
    throw new HttpError(400, "Missing authorization code.");
  }
  // Verify the state parameter to prevent CSRF attacks
  const state = request.query.state;
  const expectedState = request.session.discordOAuthState;

  if (typeof state !== "string" || !expectedState || state !== expectedState) {
    throw new HttpError(400, "Invalid OAuth state parameter.");
  }
  delete request.session.discordOAuthState; // Clear the state from the session after verification

  // Exchange the authorization code for an access token
  const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID!,
      client_secret: process.env.DISCORD_CLIENT_SECRET!,
      grant_type: "authorization_code",
      code: code,
      redirect_uri: process.env.DISCORD_REDIRECT_URI!,
    }),
  });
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
  request.session.authUser = await fetchAuthUser(tokenData.access_token);
  request.session.discordUserDataFetchedAt = Date.now();

  const frontendUrl = process.env.FRONTEND_URL;
  if (!frontendUrl) {
    throw new HttpError(500, "Frontend URL is not configured.");
  }

  // Save access token
  request.session.discordAccessToken = tokenData.access_token;
  request.session.discordRefreshToken = tokenData.refresh_token;
  request.session.discordTokenExpiresAt =
    Date.now() + tokenData.expires_in * 1000;

  request.session.save((error) => {
    if (error) {
      next(error);
      return;
    }
    response.redirect(`${frontendUrl}/dashboard`);
  });
});

router.get("/me", async (request, response, next) => {
  if (!request.session.authUser) {
    response.json(
      authStatusResponseSchema.parse({ loggedIn: false, user: null }),
    );
    return;
  }

  try {
    const isStale =
      !request.session.discordUserDataFetchedAt ||
      Date.now() - request.session.discordUserDataFetchedAt >=
        AUTH_USER_REFRESH_INTERVAL_MS;

    if (isStale) {
      const accessToken = await getValidDiscordAccessToken(request);
      request.session.authUser = await fetchAuthUser(
        accessToken,
        request.session.authUser,
      );
      request.session.discordUserDataFetchedAt = Date.now();
      await saveSession(request);
    }

    response.json(
      authStatusResponseSchema.parse({
        loggedIn: true,
        user: request.session.authUser,
      }),
    );
  } catch (error: unknown) {
    next(error);
  }
});

router.post("/logout", (request, response, next) => {
  request.session.destroy((error) => {
    if (error) {
      next(error);
      return;
    }
    response.clearCookie("connect.sid"); // Clear the session cookie
    response.json(
      authStatusResponseSchema.parse({
        loggedIn: false,
        user: null,
      }),
    );
  });
});

//TODO: think about expiration of access token, refresh and revoke token

export default router;
