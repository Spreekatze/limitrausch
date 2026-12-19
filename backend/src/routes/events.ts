import express from "express";
import {
  addEvent,
  deleteEventById,
  getEventById,
  getEvents,
  updateEventById,
} from "../store/eventStore.js";
import {
  CreateEvent,
  createEventSchema,
  Event,
  updateEventSchema,
} from "@limitrausch/contracts";
import requireEventManager from "../middleware/requireEventManager.js";
import { HttpError } from "../errors/httpError.js";
import raidhelperRoutes from "./raidhelper.js";
import { searchGuildMembers } from "../discordBot/guildService.js";
import { getDiscordGuildManagerRoles } from "../store/guildStore.js";
import { guildMemberSearchQuerySchema } from "../types/eventSchema.js";
import {
  eventImageContentTypes,
  readEventImage,
} from "../services/eventImageStorage.js";
import {
  removeEventImageAfterSaveFailure,
  storeEventImage,
} from "../services/eventImageUpload.js";
import parseEventMultipart from "../middleware/parseEventMultipart.js";

const router = express.Router();

router.use("/raid-helper", raidhelperRoutes);

router.get("/images/:filename", async (request, response, next) => {
  const filename = request.params.filename;
  if (
    typeof filename !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:gif|jpg|png|webp)$/.test(
      filename,
    )
  ) {
    return next(new HttpError(404, "Event image not found"));
  }

  const contentType = eventImageContentTypes[filename.split(".").pop() ?? ""];
  if (!contentType) {
    return next(new HttpError(404, "Event image not found"));
  }

  try {
    const image = await readEventImage(filename);
    response
      .set("X-Content-Type-Options", "nosniff")
      .set("Content-Security-Policy", "default-src 'none'; sandbox")
      .set("Cache-Control", "public, max-age=31536000, immutable")
      .type(contentType)
      .send(image);
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return next(new HttpError(404, "Event image not found"));
    }
    next(error);
  }
});

// Get (request) a single event by id
router.get("/:eventId", async (request, response, next) => {
  const id = Number(request.params.eventId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return next(new HttpError(400, "Invalid event id"));
  }

  const event = await getEventById(id);
  if (!event) {
    return next(new HttpError(404, "Event not found"));
  }

  response.json(event);
});

// Get all events by guild (optional)
router.get("/", async (request, response) => {
  const guildId = request.query.guildId
    ? String(request.query.guildId)
    : undefined;

  const events = await getEvents(guildId);
  response.json({ postedEvents: events });
});

// Create an event
router.post(
  "/:guildId/new",
  requireEventManager,
  parseEventMultipart,
  async (request, response, next) => {
    const result = createEventSchema.safeParse(request.body);
    if (!result.success) {
      return next(
        new HttpError(400, "Invalid event data", {}, result.error.issues),
      );
    }

    let imageFilename: string | undefined;
    const event: CreateEvent = { ...result.data };
    if (event.discordGuild?.id !== request.params.guildId) {
      return next(new HttpError(400, "Event guild does not match request"));
    }

    if (request.file) {
      try {
        const storedImage = await storeEventImage(request.file.buffer);
        imageFilename = storedImage.filename;
        event.imageUrl = storedImage.imageUrl;
      } catch (error) {
        return next(error);
      }
    }

    const guild = request.session.authUser?.manageableGuilds.find(
      (item) => item.id === event.discordGuild?.id,
    );

    try {
      const createdEvent = await addEvent(event, guild);
      // TODO: probably this should be a redirect
      response.status(201).json({ postedEvents: [createdEvent] });
    } catch (error) {
      await removeEventImageAfterSaveFailure(imageFilename, request.log);
      next(error);
    }
  },
);

// Edit (Update) a single event by id
router.patch(
  "/:eventId",
  requireEventManager,
  parseEventMultipart,
  async (request, response, next) => {
    const id = Number(request.params.eventId);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return next(new HttpError(400, "Invalid event id"));
    }

    const result = updateEventSchema.safeParse({
      ...request.body,
    });

    if (!result.success) {
      return next(
        new HttpError(400, "Invalid event data", {}, result.error.issues),
      );
    }

    let imageFilename: string | undefined;
    const update = { ...result.data };

    if (request.file) {
      try {
        const storedImage = await storeEventImage(request.file.buffer);
        imageFilename = storedImage.filename;
        update.imageUrl = storedImage.imageUrl;
      } catch (error) {
        return next(error);
      }
    }

    let updatedEvent: Event | undefined;
    try {
      updatedEvent = await updateEventById(id, update);
    } catch (error) {
      await removeEventImageAfterSaveFailure(imageFilename, request.log);
      return next(error);
    }

    if (!updatedEvent) {
      await removeEventImageAfterSaveFailure(imageFilename, request.log);
      return next(new HttpError(404, "Event not found"));
    }

    response.json(updatedEvent);
  },
);

// Delete a single event by id
router.delete(
  "/:eventId",
  requireEventManager,
  async (request, response, next) => {
    const id = Number(request.params.eventId);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return next(new HttpError(400, "Invalid event id"));
    }
    const deleted = await deleteEventById(id);
    if (!deleted) {
      return next(new HttpError(404, "Event not found"));
    }
    response.status(204).send();
  },
);

// Get members of a guild
router.get(
  "/:guildId/members",
  requireEventManager,
  async (request, response, next) => {
    const queryResult = guildMemberSearchQuerySchema.safeParse(
      request.query.query,
    );
    if (!queryResult.success) {
      return next(
        new HttpError(
          400,
          "Invalid member search query",
          {},
          queryResult.error.issues,
        ),
      );
    }

    const guildId = request.params.guildId;
    if (typeof guildId !== "string") {
      return next(new HttpError(400, "Invalid guild id"));
    }

    const allowedRoleIds = await getDiscordGuildManagerRoles(guildId);
    const members = await searchGuildMembers(
      guildId,
      queryResult.data,
      allowedRoleIds,
    );
    response.json(members);
  },
);

//TODO: delete by server id
export default router;
