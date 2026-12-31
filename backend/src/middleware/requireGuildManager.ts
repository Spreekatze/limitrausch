import type { RequestHandler } from "express";
import { HttpError } from "../errors/httpError.js";
import {
  getDiscordUserGuilds,
  getValidDiscordAccessToken,
} from "../services/discordService.js";

const requireGuildManager: RequestHandler = async (req, res, next) => {
  const authUser = req.session.authUser;
  if (!authUser) {
    return next(new HttpError(401, "User is not logged in."));
  }

  const accessToken = await getValidDiscordAccessToken(req);
  if (!accessToken) {
    throw new HttpError(401, "Discord authorization required.");
  }

  const guildId = req.params.guildId;
  if (typeof guildId !== "string" || !/^\d{17,20}$/.test(guildId)) {
    return next(
      new HttpError(400, "Invalid or missing guildId at authorization."),
    );
  }

  try {
    const isManager = await isGuildOwnerOrAdmin(accessToken, guildId);

    if (!isManager) {
      return next(
        new HttpError(
          403,
          "User is not authorized to manage the settings of this server.",
        ),
      );
    }

    next();
  } catch (error: unknown) {
    next(error);
  }
};

async function isGuildOwnerOrAdmin(
  accessToken: string,
  guildId: string,
): Promise<boolean> {
  const guilds = await getDiscordUserGuilds(accessToken);
  const guild = guilds.find((entry) => entry.id === guildId);

  if (!guild) {
    return false;
  }

  return guild.owner || guild.permissions.has("Administrator");
}

export default requireGuildManager;
