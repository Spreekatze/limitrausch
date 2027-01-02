import "express-session";
import type { AuthUser } from "@limitrausch/contracts";

declare module "express-session" {
  interface SessionData {
    authUser?: AuthUser;
    discordOAuthStates?: string[];
    discordAccessToken?: string; // Store access token for discord data from user
    discordRefreshToken?: string;
    discordTokenExpiresAt?: number;
    discordUserDataFetchedAt?: number;
  }
}

//TODO: postgresql session store für dauerhafte login sessions
