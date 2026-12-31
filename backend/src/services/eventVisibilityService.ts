import type { Request } from "express";
import type { Event } from "@limitrausch/contracts";
import { isEventManager } from "./managerService.js";

type ManagerRightsCache = Map<string, Promise<boolean>>;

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

function canAccessEvent(request: Request, event: Event): boolean {
  if (event.isPublic) {
    return true;
  }

  const guildId = event.discordGuild?.id;
  return Boolean(
    request.session.authUser &&
      guildId &&
      request.session.authUser.userGuilds.some((guild) => guild.id === guildId),
  );
}

function redactParticipantIdentitiesForNonManagers(
  event: Event,
  hasManagerRights: boolean,
): Event {
  if (hasManagerRights) {
    return event;
  }

  return {
    ...event,
    signUps: event.signUps?.map((signUp) => ({
      id: signUp.id,
      status: signUp.status,
      jobFirstPrio: signUp.jobFirstPrio,
      jobFlexSecondPrio: signUp.jobFlexSecondPrio,
    })),
  };
}

export async function getViewableEvent(
  request: Request,
  event: Event,
): Promise<Event | undefined> {
  if (!canAccessEvent(request, event)) {
    return undefined;
  }

  const hasManagerRights = await hasEventManagementRightsForEvent(
    request,
    event,
  );

  return redactParticipantIdentitiesForNonManagers(event, hasManagerRights);
}

export async function getViewableEvents(
  request: Request,
  events: Event[],
): Promise<Event[]> {
  const managerRightsCache: ManagerRightsCache = new Map();

  const visibleEvents = await Promise.all(
    events.map(async (event) => {
      if (!canAccessEvent(request, event)) {
        return undefined;
      }

      const hasManagerRights = await hasEventManagementRightsForEvent(
        request,
        event,
        managerRightsCache,
      );

      return redactParticipantIdentitiesForNonManagers(
        event,
        hasManagerRights,
      );
    }),
  );

  return visibleEvents.filter((event): event is Event => event !== undefined);
}
