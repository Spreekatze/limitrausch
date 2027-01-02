import type { Request } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getDiscordUserGuilds,
  getCurrentDiscordUserGuilds,
  getValidDiscordAccessToken,
} from "../discordService.js";

function createRequest(
  session: Record<string, unknown>,
  sessionID = "session-1",
): Request {
  if (typeof session.reload !== "function") {
    session.reload = (callback: (error?: Error) => void) => callback();
  }
  return { session, sessionID } as unknown as Request;
}

describe("getValidDiscordAccessToken", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns an access token that is not near expiration", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_000);
    const request = createRequest({
      discordAccessToken: "access-token",
      discordTokenExpiresAt: 120_000,
    });
    await expect(getValidDiscordAccessToken(request)).resolves.toBe(
      "access-token",
    );
  });

  it("fetches current user guilds instead of trusting the session snapshot", async () => {
    const request = createRequest({
      discordAccessToken: "access-token",
      discordTokenExpiresAt: Date.now() + 3_600_000,
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          id: "12345678901234567",
          name: "Current Guild",
          icon: null,
          owner: false,
          permissions: 0,
        },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(getCurrentDiscordUserGuilds(request)).resolves.toMatchObject([
      {
        id: "12345678901234567",
        name: "Current Guild",
      },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://discord.com/api/users/@me/guilds",
      {
        headers: { Authorization: "Bearer access-token" },
      },
    );
  });

  it("fails closed when Discord cannot provide current guild membership", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 503 }),
    );

    await expect(getDiscordUserGuilds("access-token")).rejects.toMatchObject({
      status: 502,
      logContext: { upstreamStatus: 503 },
    });
  });

  it("requires authorization when the session has no access token", async () => {
    await expect(
      getValidDiscordAccessToken(createRequest({})),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("requires reauthorization when an expired token has no refresh token", async () => {
    vi.spyOn(Date, "now").mockReturnValue(10_000);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      getValidDiscordAccessToken(
        createRequest({
          discordAccessToken: "expired-token",
          discordTokenExpiresAt: 10_000,
        }),
      ),
    ).rejects.toMatchObject({
      status: 401,
      message: "Discord reauthorization required.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refreshes and saves a token that is expired or inside the refresh buffer", async () => {
    vi.spyOn(Date, "now").mockReturnValue(100_000);
    vi.stubEnv("DISCORD_CLIENT_ID", "client-id");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "client-secret");
    const session = {
      discordAccessToken: "old-access-token",
      discordRefreshToken: "old-refresh-token",
      discordTokenExpiresAt: 150_000,
      save: vi.fn((callback: (error?: Error) => void) => callback()),
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: "new-access-token",
        refresh_token: "new-refresh-token",
        expires_in: 3600,
        token_type: "Bearer",
        scope: "identify",
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      getValidDiscordAccessToken(createRequest(session)),
    ).resolves.toBe("new-access-token");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://discord.com/api/oauth2/token",
      expect.objectContaining({
        method: "POST",
        body: expect.any(URLSearchParams),
      }),
    );
    expect(session.discordAccessToken).toBe("new-access-token");
    expect(session.discordRefreshToken).toBe("new-refresh-token");
    expect(session.discordTokenExpiresAt).toBe(3_700_000);
    expect(session.save).toHaveBeenCalledOnce();
  });

  it("shares a single token refresh between requests for the same session", async () => {
    vi.spyOn(Date, "now").mockReturnValue(100_000);
    vi.stubEnv("DISCORD_CLIENT_ID", "client-id");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "client-secret");

    let persistedSession = {
      discordAccessToken: "expired-token",
      discordRefreshToken: "old-refresh-token",
      discordTokenExpiresAt: 100_000,
      authUser: { username: "newer-session-value" },
    };
    const createSession = () => {
      const session: Record<string, unknown> = {
        discordAccessToken: "expired-token",
        discordRefreshToken: "old-refresh-token",
        discordTokenExpiresAt: 100_000,
        authUser: { username: "stale-session-value" },
        reload: vi.fn((callback: (error?: Error) => void) => {
          Object.assign(session, persistedSession);
          callback();
        }),
        save: vi.fn((callback: (error?: Error) => void) => {
          persistedSession = {
            authUser: session.authUser as { username: string },
            discordAccessToken: session.discordAccessToken as string,
            discordRefreshToken: session.discordRefreshToken as string,
            discordTokenExpiresAt: session.discordTokenExpiresAt as number,
          };
          callback();
        }),
      };
      return session;
    };

    let releaseRefresh!: () => void;
    let signalRefreshStarted!: () => void;
    const refreshStarted = new Promise<void>((resolve) => {
      signalRefreshStarted = resolve;
    });
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    const fetchMock = vi.fn(async () => {
      signalRefreshStarted();
      await refreshGate;
      return {
        ok: true,
        json: async () => ({
          access_token: "new-access-token",
          refresh_token: "new-refresh-token",
          expires_in: 3600,
          token_type: "Bearer",
          scope: "identify",
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const firstRequest = getValidDiscordAccessToken(
      createRequest(createSession()),
    );
    await refreshStarted;
    const secondRequest = getValidDiscordAccessToken(
      createRequest(createSession()),
    );
    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledOnce();
    releaseRefresh();

    await expect(Promise.all([firstRequest, secondRequest])).resolves.toEqual([
      "new-access-token",
      "new-access-token",
    ]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(persistedSession).toEqual({
      discordAccessToken: "new-access-token",
      discordRefreshToken: "new-refresh-token",
      discordTokenExpiresAt: 3_700_000,
      authUser: { username: "newer-session-value" },
    });
  });

  it("releases the token refresh lock when Discord rejects the refresh", async () => {
    vi.spyOn(Date, "now").mockReturnValue(100_000);
    vi.stubEnv("DISCORD_CLIENT_ID", "client-id");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "client-secret");
    const session = {
      discordAccessToken: "expired-token",
      discordRefreshToken: "refresh-token",
      discordTokenExpiresAt: 100_000,
      save: vi.fn((callback: (error?: Error) => void) => callback()),
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: "new-access-token",
          refresh_token: "new-refresh-token",
          expires_in: 3600,
          token_type: "Bearer",
          scope: "identify",
        }),
      });
    vi.stubGlobal("fetch", fetchMock);
    const request = createRequest(session);

    await expect(getValidDiscordAccessToken(request)).rejects.toMatchObject({
      status: 502,
    });
    await expect(getValidDiscordAccessToken(request)).resolves.toBe(
      "new-access-token",
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(session.save).toHaveBeenCalledOnce();
  });

  it("rejects unsuccessful token refreshes with the upstream status", async () => {
    vi.spyOn(Date, "now").mockReturnValue(100_000);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 429 }),
    );

    await expect(
      getValidDiscordAccessToken(
        createRequest({
          discordAccessToken: "expired-token",
          discordRefreshToken: "refresh-token",
          discordTokenExpiresAt: 100_000,
        }),
      ),
    ).rejects.toMatchObject({
      status: 502,
      logContext: { upstreamStatus: 429 },
    });
  });

  it("rejects malformed refresh responses", async () => {
    vi.spyOn(Date, "now").mockReturnValue(100_000);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ access_token: "missing-fields" }),
      }),
    );

    await expect(
      getValidDiscordAccessToken(
        createRequest({
          discordAccessToken: "expired-token",
          discordRefreshToken: "refresh-token",
          discordTokenExpiresAt: 100_000,
        }),
      ),
    ).rejects.toMatchObject({ status: 502 });
  });

  it("updates session tokens but propagates session persistence errors", async () => {
    vi.spyOn(Date, "now").mockReturnValue(100_000);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          access_token: "new-access-token",
          refresh_token: "new-refresh-token",
          expires_in: 3600,
          token_type: "Bearer",
          scope: "identify",
        }),
      }),
    );
    const session = {
      discordAccessToken: "expired-token",
      discordRefreshToken: "refresh-token",
      discordTokenExpiresAt: 100_000,
      save: vi.fn((callback: (error?: Error) => void) =>
        callback(new Error("session store unavailable")),
      ),
    };

    await expect(
      getValidDiscordAccessToken(createRequest(session)),
    ).rejects.toThrow("session store unavailable");
    expect(session.discordAccessToken).toBe("new-access-token");
    expect(session.discordRefreshToken).toBe("new-refresh-token");
    expect(session.save).toHaveBeenCalledOnce();
  });
});
