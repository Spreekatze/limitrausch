import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { AuthUser } from "@limitrausch/contracts";
import errorHandler from "../../errors/errorHandler.js";
import authRoutes from "../auth.js";
import { getGuilds } from "../../discordBot/guildService.js";
import {
  attachTestSessions,
  createTestSessionCookie,
  getSessionCookie,
  httpFetch,
  readTestSession,
} from "./sessionTestUtils.js";

const authUser: AuthUser = {
  id: "user-1",
  username: "Alice",
  avatar: "avatar",
  userGuilds: [],
};
vi.mock("../../discordBot/guildService.js", () => ({
  getGuilds: vi.fn(),
}));

const getGuildsMock = vi.mocked(getGuilds);

const authRequestWaiters = new Map<string, Array<() => void>>();

function waitForAuthRequest(key: string): Promise<void> {
  return new Promise((resolve) => {
    const waiters = authRequestWaiters.get(key) ?? [];
    waiters.push(resolve);
    authRequestWaiters.set(key, waiters);
  });
}

const app = express();
app.use((request, _response, next) => {
  request.log = { warn: vi.fn(), error: vi.fn() } as never;
  next();
});
attachTestSessions(app);
app.use("/auth", (request, _response, next) => {
  const key = `${request.method} ${request.path}`;
  const waiters = authRequestWaiters.get(key);
  const resolve = waiters?.shift();
  if (waiters?.length === 0) {
    authRequestWaiters.delete(key);
  }
  resolve?.();
  next();
});
app.use("/auth", authRoutes);
app.use(errorHandler);

let server: ReturnType<typeof app.listen>;
let baseUrl: string;

beforeAll(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/auth`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("authentication HTTP routes", () => {
  it("returns the current logged-out or logged-in status", async () => {
    const guestResponse = await httpFetch(`${baseUrl}/me`);
    expect(guestResponse.status).toBe(200);
    expect(await guestResponse.json()).toEqual({ loggedIn: false, user: null });

    const cookie = await createTestSessionCookie(baseUrl, {
      authUser,
      discordAccessToken: "access-token",
      discordTokenExpiresAt: Date.now() + 3_600_000,
      discordUserDataFetchedAt: Date.now(),
    });
    const loggedInResponse = await httpFetch(`${baseUrl}/me`, {
      headers: { cookie },
    });
    expect(await loggedInResponse.json()).toEqual({
      loggedIn: true,
      user: authUser,
    });
  });

  it("starts Discord OAuth and stores a CSRF state in the session", async () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "client-id");
    vi.stubEnv("DISCORD_REDIRECT_URI", "https://example.test/callback");

    const response = await httpFetch(`${baseUrl}/discord`, {
      redirect: "manual",
    });
    const authorizationUrl = new URL(response.headers.get("location")!);
    const cookie = getSessionCookie(response);

    expect(response.status).toBe(302);
    expect(authorizationUrl.origin).toBe("https://discord.com");
    expect(authorizationUrl.searchParams.get("client_id")).toBe("client-id");
    expect(authorizationUrl.searchParams.get("redirect_uri")).toBe(
      "https://example.test/callback",
    );
    expect(authorizationUrl.searchParams.get("scope")).toBe("identify guilds");
    const sessionData = await readTestSession(baseUrl, cookie);
    expect(sessionData.discordOAuthStates).toEqual([
      authorizationUrl.searchParams.get("state"),
    ]);
    expect(authorizationUrl.searchParams.get("state")).toHaveLength(64);
    vi.unstubAllEnvs();
  });

  it("keeps parallel login states independent and consumes each only once", async () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "client-id");
    vi.stubEnv("DISCORD_REDIRECT_URI", "https://example.test/callback");
    const cookie = await createTestSessionCookie(baseUrl, {
      discordOAuthStates: [],
    });
    const start = async () => {
      const response = await httpFetch(baseUrl + "/discord", {
        headers: { cookie },
        redirect: "manual",
      });
      return new URL(response.headers.get("location")!).searchParams.get(
        "state",
      );
    };
    const [first, second] = await Promise.all([start(), start()]);
    expect(first).not.toBe(second);
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    vi.stubGlobal("fetch", fetchMock);
    const finish = (state: string | null) =>
      httpFetch(baseUrl + "/discord/callback?code=test&state=" + state, {
        headers: { cookie },
        redirect: "manual",
      });
    expect((await finish(first)).status).toBe(502);
    expect((await finish(first)).status).toBe(400);
    expect((await finish(second)).status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("drops the oldest pending login when starting a sixth one", async () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "client-id");
    vi.stubEnv("DISCORD_REDIRECT_URI", "https://example.test/callback");
    const cookie = await createTestSessionCookie(baseUrl, {
      discordOAuthStates: ["a", "b", "c", "d", "e"],
    });
    const response = await httpFetch(baseUrl + "/discord", {
      headers: { cookie },
      redirect: "manual",
    });
    const state = new URL(response.headers.get("location")!).searchParams.get(
      "state",
    );
    expect((await readTestSession(baseUrl, cookie)).discordOAuthStates).toEqual(
      ["b", "c", "d", "e", state],
    );
  });

  it("redirects already authenticated users away from the OAuth flow", async () => {
    const cookie = await createTestSessionCookie(baseUrl, { authUser });

    const response = await httpFetch(`${baseUrl}/discord`, {
      headers: { cookie },
      redirect: "manual",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/");
  });

  it("rejects missing authorization codes and invalid OAuth state without network calls", async () => {
    const cookie = await createTestSessionCookie(baseUrl, {
      discordOAuthStates: ["expected-state"],
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const missingCode = await httpFetch(
      `${baseUrl}/discord/callback?state=expected-state`,
      { headers: { cookie } },
    );
    expect(missingCode.status).toBe(400);

    const invalidState = await httpFetch(
      `${baseUrl}/discord/callback?code=oauth-code&state=wrong-state`,
      { headers: { cookie } },
    );
    expect(invalidState.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("completes OAuth, stores validated identity and tokens, then redirects", async () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "client-id");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "client-secret");
    vi.stubEnv("DISCORD_REDIRECT_URI", "https://example.test/callback");
    vi.stubEnv("FRONTEND_URL", "https://app.example.test");
    const cookie = await createTestSessionCookie(baseUrl, {
      discordOAuthStates: ["expected-state", "second-state"],
    });
    getGuildsMock.mockResolvedValue([]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: "access-token",
          refresh_token: "refresh-token",
          expires_in: 3600,
          token_type: "Bearer",
          scope: "identify guilds",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "user-1",
          username: "alice",
          global_name: "Alice",
          avatar: "avatar",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [],
      });
    vi.stubGlobal("fetch", fetchMock);

    const response = await httpFetch(
      `${baseUrl}/discord/callback?code=oauth-code&state=expected-state`,
      { headers: { cookie }, redirect: "manual" },
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://app.example.test/dashboard",
    );
    const sessionData = await readTestSession(baseUrl, cookie);
    expect(sessionData.authUser).toEqual({
      id: "user-1",
      username: "Alice",
      avatar: "avatar",
      userGuilds: [],
    });
    expect(sessionData.discordOAuthStates).toEqual(["second-state"]);
    const second = await httpFetch(
      baseUrl + "/discord/callback?code=other&state=second-state",
      { headers: { cookie }, redirect: "manual" },
    );
    expect(second.headers.get("location")).toBe(
      "https://app.example.test/dashboard",
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(
      (await readTestSession(baseUrl, cookie)).discordOAuthStates,
    ).toBeUndefined();
    expect(sessionData.discordAccessToken).toBe("access-token");
    expect(sessionData.discordRefreshToken).toBe("refresh-token");
    expect(sessionData.discordTokenExpiresAt).toBeGreaterThan(Date.now());
    expect(sessionData.discordUserDataFetchedAt).toBeGreaterThan(
      Date.now() - 1000,
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(getGuildsMock).toHaveBeenCalledOnce();
  });

  it("refreshes stale user and guild data from Discord", async () => {
    const cookie = await createTestSessionCookie(baseUrl, {
      authUser,
      discordAccessToken: "access-token",
      discordTokenExpiresAt: Date.now() + 3_600_000,
      discordUserDataFetchedAt: Date.now() - 6 * 60 * 1000,
    });
    getGuildsMock.mockResolvedValue([]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          id: "user-1",
          username: "alice-new",
          global_name: "Alice Updated",
          avatar: "new-avatar",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [],
      });
    vi.stubGlobal("fetch", fetchMock);

    const response = await httpFetch(`${baseUrl}/me`, {
      headers: { cookie },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      loggedIn: true,
      user: {
        id: "user-1",
        username: "Alice Updated",
        avatar: "new-avatar",
        userGuilds: [],
      },
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://discord.com/api/users/@me",
      {
        headers: {
          Authorization: "Bearer access-token",
        },
      },
    );

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://discord.com/api/users/@me/guilds",
      {
        headers: {
          Authorization: "Bearer access-token",
        },
      },
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const sessionData = await readTestSession(baseUrl, cookie);
    expect(sessionData.discordUserDataFetchedAt).toBeGreaterThan(
      Date.now() - 1000,
    );
  });

  it("shares a single in-flight auth snapshot refresh between parallel requests", async () => {
    const cookie = await createTestSessionCookie(baseUrl, {
      authUser,
      discordAccessToken: "access-token",
      discordTokenExpiresAt: Date.now() + 3_600_000,
      discordUserDataFetchedAt: Date.now() - 6 * 60 * 1000,
    });
    getGuildsMock.mockResolvedValue([]);

    let releaseUserLookup!: () => void;
    let signalUserLookupStarted!: () => void;
    const userLookupStarted = new Promise<void>((resolve) => {
      signalUserLookupStarted = resolve;
    });
    const userLookupGate = new Promise<void>((resolve) => {
      releaseUserLookup = resolve;
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "https://discord.com/api/users/@me") {
        signalUserLookupStarted();
        await userLookupGate;
        return {
          ok: true,
          json: async () => ({
            id: "user-1",
            username: "alice-new",
            global_name: "Alice Updated",
            avatar: "new-avatar",
          }),
        };
      }

      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal("fetch", fetchMock);

    const firstRequest = httpFetch(`${baseUrl}/me`, {
      headers: { cookie },
    });
    await userLookupStarted;

    const secondRequestReachedRoute = waitForAuthRequest("GET /me");
    const secondRequest = httpFetch(`${baseUrl}/me`, {
      headers: { cookie },
    });
    await secondRequestReachedRoute;
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(fetchMock).toHaveBeenCalledOnce();
    releaseUserLookup();

    const responses = await Promise.all([firstRequest, secondRequest]);
    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getGuildsMock).toHaveBeenCalledOnce();
    expect(await responses[1].json()).toEqual({
      loggedIn: true,
      user: {
        id: "user-1",
        username: "Alice Updated",
        avatar: "new-avatar",
        userGuilds: [],
      },
    });
  });

  it("releases the snapshot lock after a refresh fails so a waiting request can retry", async () => {
    const cookie = await createTestSessionCookie(baseUrl, {
      authUser,
      discordAccessToken: "access-token",
      discordTokenExpiresAt: Date.now() + 3_600_000,
      discordUserDataFetchedAt: Date.now() - 6 * 60 * 1000,
    });
    getGuildsMock.mockResolvedValue([]);

    let releaseUserLookup!: () => void;
    let signalUserLookupStarted!: () => void;
    const userLookupStarted = new Promise<void>((resolve) => {
      signalUserLookupStarted = resolve;
    });
    const userLookupGate = new Promise<void>((resolve) => {
      releaseUserLookup = resolve;
    });
    let userLookupCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "https://discord.com/api/users/@me") {
        userLookupCount += 1;
        if (userLookupCount === 1) {
          signalUserLookupStarted();
          await userLookupGate;
          return { ok: false, status: 503 };
        }
        return {
          ok: true,
          json: async () => ({
            id: "user-1",
            username: "alice-new",
            global_name: "Alice Updated",
            avatar: "new-avatar",
          }),
        };
      }

      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal("fetch", fetchMock);

    const firstRequest = httpFetch(`${baseUrl}/me`, {
      headers: { cookie },
    });
    await userLookupStarted;

    const secondRequestReachedRoute = waitForAuthRequest("GET /me");
    const secondRequest = httpFetch(`${baseUrl}/me`, {
      headers: { cookie },
    });
    await secondRequestReachedRoute;
    await new Promise<void>((resolve) => setImmediate(resolve));
    releaseUserLookup();

    const responses = await Promise.all([firstRequest, secondRequest]);
    expect(responses.map(({ status }) => status)).toEqual([502, 200]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(getGuildsMock).toHaveBeenCalledOnce();
  });

  it("does not restore the session when logout waits for an auth refresh", async () => {
    const cookie = await createTestSessionCookie(baseUrl, {
      authUser,
      discordAccessToken: "access-token",
      discordTokenExpiresAt: Date.now() + 3_600_000,
      discordUserDataFetchedAt: Date.now() - 6 * 60 * 1000,
    });
    getGuildsMock.mockResolvedValue([]);

    let releaseUserLookup!: () => void;
    let signalUserLookupStarted!: () => void;
    const userLookupStarted = new Promise<void>((resolve) => {
      signalUserLookupStarted = resolve;
    });
    const userLookupGate = new Promise<void>((resolve) => {
      releaseUserLookup = resolve;
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "https://discord.com/api/users/@me") {
        signalUserLookupStarted();
        await userLookupGate;
        return {
          ok: true,
          json: async () => ({
            id: "user-1",
            username: "alice-new",
            global_name: "Alice Updated",
            avatar: "new-avatar",
          }),
        };
      }

      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal("fetch", fetchMock);

    const refreshRequest = httpFetch(`${baseUrl}/me`, {
      headers: { cookie },
    });
    await userLookupStarted;

    const logoutReachedRoute = waitForAuthRequest("POST /logout");
    const logoutRequest = httpFetch(`${baseUrl}/logout`, {
      method: "POST",
      headers: { cookie },
    });
    await logoutReachedRoute;
    await new Promise<void>((resolve) => setImmediate(resolve));

    let logoutCompleted = false;
    void logoutRequest.then(() => {
      logoutCompleted = true;
    });
    expect(logoutCompleted).toBe(false);

    releaseUserLookup();
    const [refreshResponse, logoutResponse] = await Promise.all([
      refreshRequest,
      logoutRequest,
    ]);

    expect(refreshResponse.status).toBe(200);
    expect(logoutResponse.status).toBe(200);
    expect(await readTestSession(baseUrl, cookie)).not.toHaveProperty(
      "authUser",
    );
    const afterLogout = await httpFetch(`${baseUrl}/me`, {
      headers: { cookie },
    });
    expect(await afterLogout.json()).toEqual({ loggedIn: false, user: null });
  });

  it("stops OAuth when Discord rejects token exchange", async () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "client-id");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "client-secret");
    vi.stubEnv("DISCORD_REDIRECT_URI", "https://example.test/callback");
    const cookie = await createTestSessionCookie(baseUrl, {
      discordOAuthStates: ["expected-state"],
    });
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    vi.stubGlobal("fetch", fetchMock);

    const response = await httpFetch(
      `${baseUrl}/discord/callback?code=oauth-code&state=expected-state`,
      { headers: { cookie } },
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: { code: "UPSTREAM_ERROR" },
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(await readTestSession(baseUrl, cookie)).not.toHaveProperty(
      "authUser",
    );
  });

  it("stops OAuth when the token response is invalid", async () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "client-id");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "client-secret");
    vi.stubEnv("DISCORD_REDIRECT_URI", "https://example.test/callback");
    const cookie = await createTestSessionCookie(baseUrl, {
      discordOAuthStates: ["expected-state"],
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: "access-token" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await httpFetch(
      `${baseUrl}/discord/callback?code=oauth-code&state=expected-state`,
      { headers: { cookie } },
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: { code: "UPSTREAM_ERROR" },
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(getGuildsMock).not.toHaveBeenCalled();
    expect(await readTestSession(baseUrl, cookie)).not.toHaveProperty(
      "authUser",
    );
  });

  it("stops OAuth when Discord rejects the user lookup", async () => {
    vi.stubEnv("DISCORD_CLIENT_ID", "client-id");
    vi.stubEnv("DISCORD_CLIENT_SECRET", "client-secret");
    vi.stubEnv("DISCORD_REDIRECT_URI", "https://example.test/callback");
    const cookie = await createTestSessionCookie(baseUrl, {
      discordOAuthStates: ["expected-state"],
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: "access-token",
          refresh_token: "refresh-token",
          expires_in: 3600,
          token_type: "Bearer",
          scope: "identify guilds",
        }),
      })
      .mockResolvedValueOnce({ ok: false, status: 401 });
    vi.stubGlobal("fetch", fetchMock);

    const response = await httpFetch(
      `${baseUrl}/discord/callback?code=oauth-code&state=expected-state`,
      { headers: { cookie } },
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: { code: "UPSTREAM_ERROR" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getGuildsMock).not.toHaveBeenCalled();
    expect(await readTestSession(baseUrl, cookie)).not.toHaveProperty(
      "authUser",
    );
  });

  it("destroys the session and returns logged-out status on logout", async () => {
    const cookie = await createTestSessionCookie(baseUrl, {
      authUser,
      discordAccessToken: "access-token",
      discordTokenExpiresAt: Date.now() + 3_600_000,
      discordUserDataFetchedAt: Date.now(),
    });
    const headers = { cookie };
    const loggedInResponse = await httpFetch(`${baseUrl}/me`, {
      headers,
    });
    expect(await loggedInResponse.json()).toEqual({
      loggedIn: true,
      user: authUser,
    });

    const getLogoutResponse = await httpFetch(`${baseUrl}/logout`, {
      headers,
    });
    expect(getLogoutResponse.status).toBe(404);
    const stillLoggedInResponse = await httpFetch(`${baseUrl}/me`, { headers });
    expect(await stillLoggedInResponse.json()).toEqual({
      loggedIn: true,
      user: authUser,
    });

    const response = await httpFetch(`${baseUrl}/logout`, {
      method: "POST",
      headers,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ loggedIn: false, user: null });
    expect(response.headers.get("set-cookie")).toMatch(/connect\.sid=;/);

    const afterLogoutResponse = await httpFetch(`${baseUrl}/me`, {
      headers,
    });
    expect(await afterLogoutResponse.json()).toEqual({
      loggedIn: false,
      user: null,
    });
  });
});
