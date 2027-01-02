import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import {
  API_ERROR_CODES,
  EVENT_TYPE,
  eventSchema,
  JOBS,
  JOB_ID,
  STATUS_TYPE,
  type Event,
} from "@limitrausch/contracts";
import {
  addEvent,
  deleteEventById,
  getEventById,
  getEvents,
  updateEventById,
} from "../../store/eventStore.js";
import { getDiscordGuildManagerRoles } from "../../store/guildStore.js";
import {
  getGuildMemberInfo,
  searchGuildMembers,
} from "../../discordBot/guildService.js";
import { getCurrentDiscordUserGuilds } from "../../services/discordService.js";
import { authGuildSchema } from "../../types/guildSchema.js";
import errorHandler from "../../errors/errorHandler.js";
import eventRoutes from "../events.js";
import {
  attachTestSessions,
  createAuthenticatedFetch,
  createTestSessionCookie,
  httpFetch,
} from "./sessionTestUtils.js";

vi.mock("../../store/eventStore.js", () => ({
  addEvent: vi.fn(),
  deleteEventById: vi.fn(),
  getEventById: vi.fn(),
  getEvents: vi.fn(),
  updateEventById: vi.fn(),
}));
vi.mock("../../store/guildStore.js", () => ({
  addDiscordGuild: vi.fn(),
  getDiscordGuildManagerRoles: vi.fn(),
}));
vi.mock("../../discordBot/guildService.js", () => ({
  getGuildMemberInfo: vi.fn(),
  searchGuildMembers: vi.fn(),
}));
vi.mock("../../services/discordService.js", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../services/discordService.js")
  >()),
  getCurrentDiscordUserGuilds: vi.fn(),
}));

const mocks = {
  addEvent: vi.mocked(addEvent),
  deleteEventById: vi.mocked(deleteEventById),
  getEventById: vi.mocked(getEventById),
  getEvents: vi.mocked(getEvents),
  getDiscordGuildManagerRoles: vi.mocked(getDiscordGuildManagerRoles),
  getGuildMemberInfo: vi.mocked(getGuildMemberInfo),
  getCurrentDiscordUserGuilds: vi.mocked(getCurrentDiscordUserGuilds),
  searchGuildMembers: vi.mocked(searchGuildMembers),
  updateEventById: vi.mocked(updateEventById),
};

const guild = {
  id: "12345678901234567",
  name: "Test guild",
  icon: null,
  hasEventManagingRights: true,
  isAdminOrOwner: false,
  botIsPresent: true,
};
const guildB = {
  ...guild,
  id: "22345678901234567",
  name: "Other guild",
};
const currentGuild = authGuildSchema.parse({
  id: guild.id,
  name: guild.name,
  icon: guild.icon,
  owner: false,
  permissions: 0,
});
const authUser = {
  id: "user-1",
  username: "Alice",
  avatar: "avatar",
  userGuilds: [guild],
};
const event = {
  id: 1,
  lastUpdated: 123,
  title: "Test event",
  eventType: EVENT_TYPE.TRIAL,
  startTime: 100,
  endTime: 200,
  isPublic: false,
  discordGuild: { id: guild.id, name: guild.name },
} satisfies Event;
const paladinJob = JOBS.find((job) => job.id === JOB_ID.PLD)!;

const app = express();
app.use((request, _response, next) => {
  request.log = { warn: vi.fn(), error: vi.fn() } as never;
  next();
});
attachTestSessions(app);
app.use("/events", eventRoutes);
app.use(errorHandler);

let server: ReturnType<typeof app.listen>;
let baseUrl: string;
let sessionCookie: string;
let authenticatedFetch: ReturnType<typeof createAuthenticatedFetch>;

beforeAll(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/events`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

beforeEach(async () => {
  vi.resetAllMocks();
  mocks.getGuildMemberInfo.mockResolvedValue({
    userId: authUser.id,
    guildId: guild.id,
    roleIds: ["manager-role"],
    isOwner: false,
    isAdmin: false,
  });
  mocks.getEventById.mockResolvedValue(event);
  mocks.getEvents.mockResolvedValue([event]);
  mocks.addEvent.mockImplementation(async (createEvent) => ({
    ...event,
    id: 2,
    lastUpdated: 200,
    title: createEvent.title,
    signUps: [],
  }));
  mocks.updateEventById.mockResolvedValue(event);
  mocks.deleteEventById.mockResolvedValue(true);
  mocks.getDiscordGuildManagerRoles.mockResolvedValue(["manager-role"]);
  mocks.getCurrentDiscordUserGuilds.mockResolvedValue([currentGuild]);
  mocks.searchGuildMembers.mockResolvedValue([
    { id: "member-1", name: "Member" },
  ]);
  sessionCookie = await createTestSessionCookie(baseUrl, { authUser });
  authenticatedFetch = createAuthenticatedFetch(sessionCookie);
});

describe("events HTTP routes", () => {
  const namedEvent = {
    ...event,
    isPublic: true,
    creator: { name: "Creator" },
    leader: { name: "Leader" },
    coLeaders: [{ name: "First" }, { name: "Second" }],
  };
  const identifiedEvent = {
    ...namedEvent,
    creator: { name: "Creator", id: "creator-id" },
    leader: { name: "Leader", id: "leader-id" },
    coLeaders: [
      { name: "First", id: "first-id" },
      { name: "Second", id: "second-id" },
    ],
    raidHelperId: "raid-helper-event",
  };

  it("keeps names but hides organizer and Raid-Helper IDs in both read routes", async () => {
    mocks.getEventById.mockResolvedValue(identifiedEvent);
    mocks.getEvents.mockResolvedValue([identifiedEvent]);
    mocks.getDiscordGuildManagerRoles.mockResolvedValue([]);

    for (const fetchEvent of [httpFetch, authenticatedFetch]) {
      const detail = await fetchEvent(baseUrl + "/1");
      const list = await fetchEvent(baseUrl);
      expect(await detail.json()).toEqual(namedEvent);
      expect(await list.json()).toEqual({ postedEvents: [namedEvent] });
    }
    expect(eventSchema.parse(namedEvent)).toEqual(namedEvent);
  });

  it("preserves protected IDs for managers even when events have no signups", async () => {
    const events = [
      { ...event, creator: identifiedEvent.creator },
      { ...event, leader: identifiedEvent.leader },
      { ...event, coLeaders: identifiedEvent.coLeaders },
      { ...event, raidHelperId: identifiedEvent.raidHelperId },
    ];
    mocks.getEvents.mockResolvedValue(events);
    const list = await authenticatedFetch(baseUrl);
    expect(await list.json()).toEqual({ postedEvents: events });
    expect(mocks.getGuildMemberInfo).toHaveBeenCalledOnce();
    mocks.getEventById.mockResolvedValue(identifiedEvent);
    const detail = await authenticatedFetch(baseUrl + "/1");
    expect(await detail.json()).toEqual(identifiedEvent);
  });

  it("hides organizer and Raid-Helper IDs when Discord checks fail", async () => {
    mocks.getEvents.mockResolvedValue([event, identifiedEvent]);
    mocks.getCurrentDiscordUserGuilds.mockRejectedValueOnce(
      new Error("offline"),
    );
    const list = await authenticatedFetch(baseUrl);
    expect(await list.json()).toEqual({ postedEvents: [namedEvent] });
    mocks.getEventById.mockResolvedValue(identifiedEvent);
    mocks.getGuildMemberInfo.mockRejectedValueOnce(new Error("offline"));
    const detail = await authenticatedFetch(baseUrl + "/1");
    expect(await detail.json()).toEqual(namedEvent);
  });

  it("does not check manager rights for event lists without protected data", async () => {
    const response = await authenticatedFetch(`${baseUrl}?guildId=${guild.id}`);

    expect(response.status).toBe(200);
    expect(mocks.getCurrentDiscordUserGuilds).toHaveBeenCalledOnce();
    expect(mocks.getGuildMemberInfo).not.toHaveBeenCalled();
    expect(mocks.getDiscordGuildManagerRoles).not.toHaveBeenCalled();
  });

  const anonymousSignUp = {
    id: 21,
    status: STATUS_TYPE.BENCH,
    jobFirstPrio: paladinJob,
    jobFlexSecondPrio: [],
  };
  const publicEvent = {
    ...event,
    isPublic: true,
    signUps: [{ ...anonymousSignUp, userId: "signup-user-21", name: "Bob" }],
  } satisfies Event;
  const secondEvent = { ...publicEvent, id: 2 };
  const redactedEvent = { ...publicEvent, signUps: [anonymousSignUp] };

  it("skips manager checks for a single event with empty signups", async () => {
    const emptyEvent = { ...event, signUps: [] };
    mocks.getEventById.mockResolvedValue(emptyEvent);

    const response = await authenticatedFetch(baseUrl + "/1");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(emptyEvent);
    expect(mocks.getCurrentDiscordUserGuilds).toHaveBeenCalledOnce();
    expect(mocks.getGuildMemberInfo).not.toHaveBeenCalled();
    expect(mocks.getDiscordGuildManagerRoles).not.toHaveBeenCalled();
  });

  it("skips manager checks for signups without identities", async () => {
    mocks.getEvents.mockResolvedValue([redactedEvent]);

    const response = await authenticatedFetch(baseUrl);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ postedEvents: [redactedEvent] });
    expect(mocks.getGuildMemberInfo).not.toHaveBeenCalled();
    expect(mocks.getDiscordGuildManagerRoles).not.toHaveBeenCalled();
  });

  it("checks manager rights independently for each guild", async () => {
    const otherEvent = {
      ...secondEvent,
      discordGuild: { id: guildB.id, name: guildB.name },
    };
    mocks.getEvents.mockResolvedValue([publicEvent, otherEvent]);
    mocks.getDiscordGuildManagerRoles.mockImplementation(async (guildId) =>
      guildId === guild.id ? ["manager-role"] : [],
    );

    const response = await authenticatedFetch(baseUrl);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      postedEvents: [
        publicEvent,
        { ...otherEvent, signUps: [anonymousSignUp] },
      ],
    });
    expect(mocks.getGuildMemberInfo).toHaveBeenCalledTimes(2);
    expect(mocks.getGuildMemberInfo).toHaveBeenCalledWith(
      guild.id,
      authUser.id,
    );
    expect(mocks.getGuildMemberInfo).toHaveBeenCalledWith(
      guildB.id,
      authUser.id,
    );
  });

  it("checks manager rights again after roles change between requests", async () => {
    mocks.getEvents.mockResolvedValue([publicEvent]);
    const first = await authenticatedFetch(baseUrl);
    expect(await first.json()).toEqual({ postedEvents: [publicEvent] });

    mocks.getDiscordGuildManagerRoles.mockResolvedValue([]);
    const second = await authenticatedFetch(baseUrl);

    expect(await second.json()).toEqual({ postedEvents: [redactedEvent] });
    expect(mocks.getGuildMemberInfo).toHaveBeenCalledTimes(2);
    expect(mocks.getDiscordGuildManagerRoles).toHaveBeenCalledTimes(2);
  });

  it("shares a failed manager lookup and redacts both events in the guild", async () => {
    mocks.getEvents.mockResolvedValue([publicEvent, secondEvent]);
    mocks.getGuildMemberInfo.mockRejectedValueOnce(new Error("Discord failed"));

    const response = await authenticatedFetch(baseUrl);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      postedEvents: [redactedEvent, { ...redactedEvent, id: secondEvent.id }],
    });
    expect(mocks.getGuildMemberInfo).toHaveBeenCalledOnce();
    expect(mocks.getDiscordGuildManagerRoles).not.toHaveBeenCalled();
  });

  it("reuses manager rights checks for events in the same guild within a request", async () => {
    mocks.getEvents.mockResolvedValue([publicEvent, secondEvent]);

    const response = await authenticatedFetch(`${baseUrl}?guildId=${guild.id}`);

    expect(response.status).toBe(200);
    expect(mocks.getGuildMemberInfo).toHaveBeenCalledOnce();
    expect(mocks.getDiscordGuildManagerRoles).toHaveBeenCalledOnce();
    expect(mocks.getCurrentDiscordUserGuilds).not.toHaveBeenCalled();
  });

  it("hides participant names and identifiers from unauthenticated event responses", async () => {
    const eventWithParticipants = {
      ...event,
      isPublic: true,
      creator: { id: "creator-1", name: "Creator" },
      leader: { id: "leader-1", name: "Leader" },
      coLeaders: [{ id: "coleader-1", name: "Co-Leader" }],
      signUps: [
        {
          id: 10,
          raidHelperId: "raidhelper-1",
          userId: "signup-user-1",
          name: "Signup User",
          status: STATUS_TYPE.BENCH,
          jobFirstPrio: paladinJob,
          jobFlexSecondPrio: [],
        },
      ],
    } satisfies Event;
    mocks.getEventById.mockResolvedValue(eventWithParticipants);
    mocks.getEvents.mockResolvedValue([eventWithParticipants]);

    const singleResponse = await httpFetch(`${baseUrl}/1`);
    expect(singleResponse.status).toBe(200);
    const singleEvent = (await singleResponse.json()) as Event;
    expect(singleEvent.creator).toEqual({ name: "Creator" });
    expect(singleEvent.leader).toEqual({ name: "Leader" });
    expect(singleEvent.coLeaders).toEqual([{ name: "Co-Leader" }]);
    expect(singleEvent.signUps).toEqual([
      {
        id: 10,
        status: STATUS_TYPE.BENCH,
        jobFirstPrio: paladinJob,
        jobFlexSecondPrio: [],
      },
    ]);

    const listResponse = await httpFetch(`${baseUrl}?guildId=${guild.id}`);
    expect(listResponse.status).toBe(200);
    const listEvent = ((await listResponse.json()) as { postedEvents: Event[] })
      .postedEvents[0];
    expect(listEvent.creator).toEqual({ name: "Creator" });
    expect(listEvent.leader).toEqual({ name: "Leader" });
    expect(listEvent.signUps).toEqual([
      {
        id: 10,
        status: STATUS_TYPE.BENCH,
        jobFirstPrio: paladinJob,
        jobFlexSecondPrio: [],
      },
    ]);
  });

  it("hides participant details for authenticated users without event-manager rights", async () => {
    mocks.getGuildMemberInfo.mockResolvedValue({
      userId: authUser.id,
      guildId: guild.id,
      roleIds: [],
      isOwner: false,
      isAdmin: false,
    });
    mocks.getEventById.mockResolvedValue({
      ...event,
      isPublic: true,
      leader: { id: "leader-1", name: "Leader" },
      signUps: [
        {
          id: 11,
          userId: "signup-user-1",
          name: "Signup User",
          status: STATUS_TYPE.BENCH,
          jobFirstPrio: paladinJob,
          jobFlexSecondPrio: [],
        },
      ],
    });
    const nonManagerCookie = await createTestSessionCookie(baseUrl, {
      authUser,
    });

    const response = await authenticatedFetch(
      `${baseUrl}/1`,
      {},
      nonManagerCookie,
    );
    expect(response.status).toBe(200);
    const visibleEvent = (await response.json()) as Event;
    expect(visibleEvent.leader).toEqual({ name: "Leader" });
    expect(visibleEvent.signUps).toEqual([
      {
        id: 11,
        status: STATUS_TYPE.BENCH,
        jobFirstPrio: paladinJob,
        jobFlexSecondPrio: [],
      },
    ]);
  });

  it("redacts participant identities when the manager-rights lookup fails", async () => {
    mocks.getGuildMemberInfo.mockRejectedValue(
      new Error("Discord member lookup failed"),
    );
    const privateEvent = {
      ...event,
      isPublic: false,
      leader: { id: "leader-1", name: "Leader" },
      signUps: [
        {
          id: 14,
          raidHelperId: "raidhelper-14",
          userId: "signup-user-14",
          name: "Signup User",
          status: STATUS_TYPE.BENCH,
          jobFirstPrio: paladinJob,
          jobFlexSecondPrio: [],
        },
      ],
    } satisfies Event;
    mocks.getEventById.mockResolvedValue(privateEvent);
    mocks.getEvents.mockResolvedValue([privateEvent]);

    const singleResponse = await authenticatedFetch(`${baseUrl}/1`);
    expect(singleResponse.status).toBe(200);
    const singleEvent = (await singleResponse.json()) as Event;
    expect(singleEvent.signUps).toEqual([
      {
        id: 14,
        status: STATUS_TYPE.BENCH,
        jobFirstPrio: paladinJob,
        jobFlexSecondPrio: [],
      },
    ]);

    const listResponse = await authenticatedFetch(
      `${baseUrl}?guildId=${guild.id}`,
    );
    expect(listResponse.status).toBe(200);
    const listEvent = ((await listResponse.json()) as { postedEvents: Event[] })
      .postedEvents[0];
    expect(listEvent.signUps).toEqual(singleEvent.signUps);
  });

  it("keeps public events but excludes private events and redacts identities when membership lookup fails", async () => {
    const publicEvent = {
      ...event,
      id: 15,
      isPublic: true,
      signUps: [
        {
          id: 15,
          raidHelperId: "raidhelper-15",
          userId: "signup-user-15",
          name: "Public Signup",
          status: STATUS_TYPE.BENCH,
          jobFirstPrio: paladinJob,
          jobFlexSecondPrio: [],
        },
      ],
    } satisfies Event;
    const privateEvent = {
      ...event,
      id: 16,
      isPublic: false,
      signUps: [
        {
          id: 16,
          raidHelperId: "raidhelper-16",
          userId: "signup-user-16",
          name: "Private Signup",
          status: STATUS_TYPE.BENCH,
          jobFirstPrio: paladinJob,
          jobFlexSecondPrio: [],
        },
      ],
    } satisfies Event;
    mocks.getEvents.mockResolvedValue([privateEvent, publicEvent]);
    mocks.getEventById.mockResolvedValue(privateEvent);
    mocks.getCurrentDiscordUserGuilds.mockRejectedValue(
      new Error("Discord membership lookup failed"),
    );

    const listResponse = await authenticatedFetch(
      `${baseUrl}?guildId=${guild.id}`,
    );
    expect(listResponse.status).toBe(200);
    const listedEvents = (await listResponse.json()) as {
      postedEvents: Event[];
    };
    expect(listedEvents.postedEvents.map(({ id }) => id)).toEqual([
      publicEvent.id,
    ]);
    expect(listedEvents.postedEvents[0].signUps).toEqual([
      {
        id: 15,
        status: STATUS_TYPE.BENCH,
        jobFirstPrio: paladinJob,
        jobFlexSecondPrio: [],
      },
    ]);

    const singleResponse = await authenticatedFetch(`${baseUrl}/16`);
    expect(singleResponse.status).toBe(403);
    expect(mocks.getGuildMemberInfo).not.toHaveBeenCalled();
  });

  it("allows private events for guild members without exposing participant identities", async () => {
    mocks.getGuildMemberInfo.mockResolvedValue({
      userId: authUser.id,
      guildId: guild.id,
      roleIds: [],
      isOwner: false,
      isAdmin: false,
    });
    const privateEvent = {
      ...event,
      isPublic: false,
      signUps: [
        {
          id: 11,
          userId: "signup-user-1",
          name: "Signup User",
          status: STATUS_TYPE.BENCH,
          jobFirstPrio: paladinJob,
          jobFlexSecondPrio: [],
        },
      ],
    } satisfies Event;
    mocks.getEventById.mockResolvedValue(privateEvent);
    mocks.getEvents.mockResolvedValue([privateEvent]);

    const unauthenticated = await httpFetch(`${baseUrl}/1`);
    expect(unauthenticated.status).toBe(403);
    expect(await unauthenticated.json()).toEqual({
      error: { code: API_ERROR_CODES.INSUFFICIENT_PERMISSIONS },
    });

    const memberCookie = await createTestSessionCookie(baseUrl, {
      authUser: { ...authUser, userGuilds: [] },
    });
    const memberResponse = await authenticatedFetch(
      `${baseUrl}/1`,
      {},
      memberCookie,
    );
    expect(memberResponse.status).toBe(200);
    const memberEvent = (await memberResponse.json()) as Event;
    expect(memberEvent.signUps).toEqual([
      {
        id: 11,
        status: STATUS_TYPE.BENCH,
        jobFirstPrio: paladinJob,
        jobFlexSecondPrio: [],
      },
    ]);

    const nonMemberCookie = await createTestSessionCookie(baseUrl, {
      authUser,
    });
    mocks.getCurrentDiscordUserGuilds.mockResolvedValue([]);
    const nonMemberResponse = await authenticatedFetch(
      `${baseUrl}/1`,
      {},
      nonMemberCookie,
    );
    expect(nonMemberResponse.status).toBe(403);
    expect(await nonMemberResponse.json()).toEqual({
      error: { code: API_ERROR_CODES.INSUFFICIENT_PERMISSIONS },
    });

    const nonMemberListResponse = await authenticatedFetch(
      `${baseUrl}?guildId=${guild.id}`,
      {},
      nonMemberCookie,
    );
    expect(nonMemberListResponse.status).toBe(200);
    expect(await nonMemberListResponse.json()).toEqual({ postedEvents: [] });
  });

  it("allows event managers to view private events with participant names and jobs", async () => {
    const privateEvent = {
      ...event,
      id: 12,
      isPublic: false,
      leader: { id: "leader-1", name: "Leader" },
      signUps: [
        {
          id: 12,
          userId: "signup-user-1",
          name: "Signup User",
          status: STATUS_TYPE.BENCH,
          jobFirstPrio: paladinJob,
          jobFlexSecondPrio: [],
        },
      ],
    } satisfies Event;
    mocks.getEventById.mockResolvedValue(privateEvent);
    mocks.getEvents.mockResolvedValue([privateEvent]);

    const privateResponse = await authenticatedFetch(`${baseUrl}/12`);
    expect(privateResponse.status).toBe(200);
    expect(await privateResponse.json()).toEqual(privateEvent);

    const listResponse = await authenticatedFetch(
      `${baseUrl}?guildId=${guild.id}`,
    );
    expect(listResponse.status).toBe(200);
    expect(await listResponse.json()).toEqual({
      postedEvents: [privateEvent],
    });
  });

  it("allows event managers to view public events with participant names and jobs", async () => {
    const publicEvent = {
      ...event,
      id: 13,
      isPublic: true,
      leader: { id: "leader-1", name: "Leader" },
      signUps: [
        {
          id: 13,
          userId: "signup-user-1",
          name: "Signup User",
          status: STATUS_TYPE.BENCH,
          jobFirstPrio: paladinJob,
          jobFlexSecondPrio: [],
        },
      ],
    } satisfies Event;
    mocks.getEventById.mockResolvedValue(publicEvent);
    mocks.getEvents.mockResolvedValue([publicEvent]);

    const publicResponse = await authenticatedFetch(`${baseUrl}/13`);
    expect(publicResponse.status).toBe(200);
    expect(await publicResponse.json()).toEqual(publicEvent);

    const listResponse = await authenticatedFetch(
      `${baseUrl}?guildId=${guild.id}`,
    );
    expect(listResponse.status).toBe(200);
    expect(await listResponse.json()).toEqual({
      postedEvents: [publicEvent],
    });
  });

  it("returns events for the requested guild", async () => {
    const response = await authenticatedFetch(`${baseUrl}?guildId=${guild.id}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ postedEvents: [event] });
    expect(mocks.getEvents).toHaveBeenCalledWith(guild.id);
  });

  it("returns a single event and rejects invalid or missing IDs", async () => {
    const found = await authenticatedFetch(`${baseUrl}/1`);
    expect(found.status).toBe(200);
    expect(await found.json()).toEqual(event);

    const invalid = await authenticatedFetch(`${baseUrl}/0`);
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({
      error: { code: "VALIDATION_ERROR" },
    });

    mocks.getEventById.mockResolvedValueOnce(undefined);
    const missing = await authenticatedFetch(`${baseUrl}/999`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({
      error: { code: "NOT_FOUND" },
    });
  });

  it("creates a valid event after authorization and rejects invalid payloads", async () => {
    const created = await authenticatedFetch(`${baseUrl}/${guild.id}/new`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "New event",
        eventType: 1,
        startTime: 300,
        endTime: 400,
        isPublic: false,
        discordGuild: { id: guild.id, name: guild.name },
      }),
    });

    expect(created.status).toBe(201);
    expect((await created.json()).postedEvents[0]).toMatchObject({
      id: 2,
      title: "New event",
    });
    expect(mocks.addEvent).toHaveBeenCalledWith(
      expect.objectContaining({ title: "New event" }),
      guild,
    );

    const invalid = await authenticatedFetch(`${baseUrl}/${guild.id}/new`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Missing required fields" }),
    });
    expect(invalid.status).toBe(400);
    expect(mocks.addEvent).toHaveBeenCalledOnce();

    const invalidTimeRange = await authenticatedFetch(
      `${baseUrl}/${guild.id}/new`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "Invalid time range",
          eventType: 1,
          startTime: 400,
          endTime: 400,
          isPublic: false,
          discordGuild: { id: guild.id, name: guild.name },
        }),
      },
    );
    expect(invalidTimeRange.status).toBe(400);
    expect(mocks.addEvent).toHaveBeenCalledOnce();
  });

  it("does not allow users without event-manager rights to create events", async () => {
    mocks.getGuildMemberInfo.mockResolvedValueOnce({
      userId: authUser.id,
      guildId: guild.id,
      roleIds: [],
      isOwner: false,
      isAdmin: false,
    });

    const response = await authenticatedFetch(`${baseUrl}/${guild.id}/new`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "New event",
        eventType: 1,
        startTime: 300,
        endTime: 400,
        isPublic: false,
        discordGuild: { id: guild.id, name: guild.name },
      }),
    });

    expect(response.status).toBe(403);
    expect(mocks.addEvent).not.toHaveBeenCalled();
  });

  it("does not let a Guild B manager edit or delete a Guild A event", async () => {
    const guildBCookie = await createTestSessionCookie(baseUrl, {
      authUser: { ...authUser, userGuilds: [guildB] },
    });
    const guildAManagerRole = "guild-a-manager";
    const guildBManagerRole = "guild-b-manager";
    mocks.getGuildMemberInfo.mockImplementation(async (guildId, userId) => ({
      userId,
      guildId,
      roleIds: guildId === guildB.id ? [guildBManagerRole] : [],
      isOwner: false,
      isAdmin: false,
    }));
    mocks.getDiscordGuildManagerRoles.mockImplementation(async (guildId) =>
      guildId === guildB.id ? [guildBManagerRole] : [guildAManagerRole],
    );

    const createdInGuildB = await authenticatedFetch(
      `${baseUrl}/${guildB.id}/new`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "Guild B event",
          eventType: 1,
          startTime: 300,
          endTime: 400,
          isPublic: false,
          discordGuild: { id: guildB.id, name: guildB.name },
        }),
      },
      guildBCookie,
    );
    expect(createdInGuildB.status).toBe(201);
    expect(mocks.getGuildMemberInfo).toHaveBeenCalledWith(
      guildB.id,
      authUser.id,
    );

    mocks.getGuildMemberInfo.mockClear();
    mocks.getDiscordGuildManagerRoles.mockClear();
    mocks.addEvent.mockClear();

    const update = await authenticatedFetch(
      `${baseUrl}/1`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Unauthorized update" }),
      },
      guildBCookie,
    );
    const remove = await authenticatedFetch(
      `${baseUrl}/1`,
      { method: "DELETE" },
      guildBCookie,
    );

    expect(update.status).toBe(403);
    expect(await update.json()).toEqual({
      error: { code: API_ERROR_CODES.INSUFFICIENT_PERMISSIONS },
    });
    expect(remove.status).toBe(403);
    expect(await remove.json()).toEqual({
      error: { code: API_ERROR_CODES.INSUFFICIENT_PERMISSIONS },
    });
    expect(mocks.getGuildMemberInfo).toHaveBeenCalledWith(
      guild.id,
      authUser.id,
    );
    expect(mocks.getDiscordGuildManagerRoles).toHaveBeenCalledWith(guild.id);
    expect(mocks.addEvent).not.toHaveBeenCalled();
    expect(mocks.updateEventById).not.toHaveBeenCalled();
    expect(mocks.deleteEventById).not.toHaveBeenCalled();
  });

  it("does not let a user without manager rights edit or delete an event", async () => {
    mocks.getGuildMemberInfo.mockResolvedValue({
      userId: authUser.id,
      guildId: guild.id,
      roleIds: [],
      isOwner: false,
      isAdmin: false,
    });
    const nonManagerCookie = await createTestSessionCookie(baseUrl, {
      authUser: {
        ...authUser,
        userGuilds: [{ ...guild, hasEventManagingRights: false }],
      },
    });

    const update = await authenticatedFetch(
      `${baseUrl}/1`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Unauthorized update" }),
      },
      nonManagerCookie,
    );
    const remove = await authenticatedFetch(
      `${baseUrl}/1`,
      { method: "DELETE" },
      nonManagerCookie,
    );

    expect(update.status).toBe(403);
    expect(remove.status).toBe(403);
    expect(mocks.updateEventById).not.toHaveBeenCalled();
    expect(mocks.deleteEventById).not.toHaveBeenCalled();
  });

  it("returns an internal error when fetching the user's guild membership fails", async () => {
    mocks.getGuildMemberInfo.mockRejectedValueOnce(
      new Error("Discord API unavailable"),
    );

    const response = await authenticatedFetch(`${baseUrl}/1`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Updated title" }),
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: API_ERROR_CODES.INTERNAL_SERVER_ERROR },
    });
    expect(mocks.updateEventById).not.toHaveBeenCalled();
  });

  it("returns an internal error when the event store cannot load an event for authorization", async () => {
    mocks.getEventById.mockRejectedValueOnce(new Error("Database unavailable"));

    const response = await authenticatedFetch(`${baseUrl}/1`, {
      method: "DELETE",
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: API_ERROR_CODES.INTERNAL_SERVER_ERROR },
    });
    expect(mocks.deleteEventById).not.toHaveBeenCalled();
  });

  it("returns an internal error when saving an event update fails", async () => {
    mocks.updateEventById.mockRejectedValueOnce(
      new Error("Database unavailable"),
    );

    const response = await authenticatedFetch(`${baseUrl}/1`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Updated title" }),
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: API_ERROR_CODES.INTERNAL_SERVER_ERROR },
    });
    expect(mocks.updateEventById).toHaveBeenCalledOnce();
  });

  it("returns an internal error when deleting an event fails", async () => {
    mocks.deleteEventById.mockRejectedValueOnce(
      new Error("Database unavailable"),
    );

    const response = await authenticatedFetch(`${baseUrl}/1`, {
      method: "DELETE",
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: API_ERROR_CODES.INTERNAL_SERVER_ERROR },
    });
    expect(mocks.deleteEventById).toHaveBeenCalledWith(event.id);
  });

  it("rejects unauthenticated event creation before checking guild roles", async () => {
    const response = await httpFetch(`${baseUrl}/${guild.id}/new`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "New event",
        eventType: 1,
        startTime: 300,
        endTime: 400,
        isPublic: false,
        discordGuild: { id: guild.id, name: guild.name },
      }),
    });

    expect(response.status).toBe(401);
    expect(mocks.getGuildMemberInfo).not.toHaveBeenCalled();
    expect(mocks.addEvent).not.toHaveBeenCalled();
  });

  it("updates existing events and handles invalid or missing updates", async () => {
    const updated = await authenticatedFetch(`${baseUrl}/1`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Updated title" }),
    });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toEqual(event);
    expect(mocks.updateEventById).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ title: "Updated title" }),
    );

    const invalidRange = await authenticatedFetch(`${baseUrl}/1`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ startTime: 201, endTime: 201 }),
    });
    expect(invalidRange.status).toBe(400);
    expect(mocks.updateEventById).toHaveBeenCalledOnce();

    mocks.updateEventById.mockResolvedValueOnce(undefined);
    const missingUpdate = await authenticatedFetch(`${baseUrl}/1`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Missing" }),
    });
    expect(missingUpdate.status).toBe(404);
  });

  it("deletes existing events and handles missing events", async () => {
    const deleted = await authenticatedFetch(`${baseUrl}/1`, {
      method: "DELETE",
    });
    expect(deleted.status).toBe(204);
    expect(mocks.deleteEventById).toHaveBeenCalledWith(1);
    mocks.deleteEventById.mockResolvedValueOnce(false);
    const missingDelete = await authenticatedFetch(`${baseUrl}/1`, {
      method: "DELETE",
    });
    expect(missingDelete.status).toBe(404);
  });

  it("validates and authorizes guild member searches", async () => {
    const result = await authenticatedFetch(
      `${baseUrl}/${guild.id}/members?query=%20Alice%20`,
    );

    expect(result.status).toBe(200);
    expect(await result.json()).toEqual([{ id: "member-1", name: "Member" }]);
    expect(mocks.getDiscordGuildManagerRoles).toHaveBeenCalledWith(guild.id);
    expect(mocks.searchGuildMembers).toHaveBeenCalledWith(guild.id, "Alice", [
      "manager-role",
    ]);

    const invalid = await authenticatedFetch(
      `${baseUrl}/${guild.id}/members?query=a`,
    );
    expect(invalid.status).toBe(400);
  });

  it("rejects unauthenticated member searches before checking guild roles", async () => {
    const response = await httpFetch(
      `${baseUrl}/${guild.id}/members?query=Alice`,
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: API_ERROR_CODES.UNAUTHORIZED },
    });
    expect(mocks.getGuildMemberInfo).not.toHaveBeenCalled();
    expect(mocks.getDiscordGuildManagerRoles).not.toHaveBeenCalled();
    expect(mocks.searchGuildMembers).not.toHaveBeenCalled();
  });

  it("converts malformed JSON request bodies into a validation response", async () => {
    const response = await authenticatedFetch(`${baseUrl}/${guild.id}/new`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{invalid",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "VALIDATION_ERROR" },
    });
  });
});
