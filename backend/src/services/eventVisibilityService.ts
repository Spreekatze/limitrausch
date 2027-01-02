import type { Request } from "express";
import type { Event } from "@limitrausch/contracts";
import { isEventManager } from "./managerService.js";
import { getCurrentDiscordUserGuilds } from "./discordService.js";

type ManagerRightsCache = Map<string, Promise<boolean>>;

async function getCurrentGuildIds(
  request: Request,
): Promise<Set<string> | undefined> {
  try {
    const guilds = await getCurrentDiscordUserGuilds(request);
    return new Set(guilds.map((guild) => guild.id));
  } catch (error: unknown) {
    request.log?.warn(
      { err: error, userId: request.session.authUser?.id },
      "Failed to verify current Discord guild membership for event response",
    );
    return undefined;
  }
}

async function hasEventManagementRightsForEvent(
  request: Request,
  event: Event,
  cache?: ManagerRightsCache,
): Promise<boolean> {
  const authUser = request.session.authUser;
  const guildId = event.discordGuild?.id;

  if (!authUser || !guildId) {
    return false;
  }

  let hasRights = cache?.get(guildId);
  if (!hasRights) {
    hasRights = isEventManager(authUser.id, guildId).catch((error: unknown) => {
      request.log?.warn(
        { err: error, guildId, userId: authUser.id },
        "Failed to verify event manager rights for event response",
      );
      return false;
    });
    cache?.set(guildId, hasRights);
  }

  return hasRights;
}

function canAccessEvent(
  event: Event,
  currentUserGuildIds?: ReadonlySet<string>,
): boolean {
  if (event.isPublic) {
    return true;
  }

  const guildId = event.discordGuild?.id;
  return Boolean(guildId && currentUserGuildIds?.has(guildId));
}

function hasProtectedData(event: Event): boolean {
  return Boolean(
    event.creator?.id ||
    event.leader?.id ||
    event.coLeaders?.some((user) => user.id) ||
    event.raidHelperId ||
    event.signUps?.some(
      (signUp) => signUp.name || signUp.userId || signUp.raidHelperId,
    ),
  );
}

function redactProtectedDataForNonManagers(
  event: Event,
  hasManagerRights: boolean,
): Event {
  if (hasManagerRights) {
    return event;
  }

  const visibleEvent = {
    ...event,
    creator: event.creator && { name: event.creator.name },
    leader: event.leader && { name: event.leader.name },
    coLeaders: event.coLeaders?.map(({ name }) => ({ name })),
    signUps: event.signUps?.map((signUp) => ({
      id: signUp.id,
      status: signUp.status,
      jobFirstPrio: signUp.jobFirstPrio,
      jobFlexSecondPrio: signUp.jobFlexSecondPrio,
    })),
  };
  delete visibleEvent.raidHelperId;
  return visibleEvent;
}

export async function getViewableEvent(
  request: Request,
  event: Event,
): Promise<Event | undefined> {
  const needsMembershipCheck =
    !event.isPublic && Boolean(request.session.authUser);
  const currentUserGuildIds = needsMembershipCheck
    ? await getCurrentGuildIds(request)
    : undefined;

  if (!canAccessEvent(event, currentUserGuildIds)) {
    return undefined;
  }

  const hasManagerRights = hasProtectedData(event)
    ? await hasEventManagementRightsForEvent(request, event)
    : false;

  return redactProtectedDataForNonManagers(event, hasManagerRights);
}

export async function getViewableEvents(
  request: Request,
  events: Event[],
): Promise<Event[]> {
  const managerRightsCache: ManagerRightsCache = new Map();
  const needsMembershipCheck =
    Boolean(request.session.authUser) &&
    events.some((event) => !event.isPublic);
  const currentUserGuildIds = needsMembershipCheck
    ? await getCurrentGuildIds(request)
    : undefined;
  const membershipCheckFailed =
    needsMembershipCheck && currentUserGuildIds === undefined;

  const visibleEvents = await Promise.all(
    events.map(async (event) => {
      if (!canAccessEvent(event, currentUserGuildIds)) {
        return undefined;
      }

      const hasManagerRights =
        !membershipCheckFailed && hasProtectedData(event)
          ? await hasEventManagementRightsForEvent(
              request,
              event,
              managerRightsCache,
            )
          : false;

      return redactProtectedDataForNonManagers(event, hasManagerRights);
    }),
  );

  return visibleEvents.filter((event): event is Event => event !== undefined);
}
