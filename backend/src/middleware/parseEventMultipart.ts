import type { RequestHandler } from "express";
import multer from "multer";
import { HttpError } from "../errors/httpError.js";
import { MAX_EVENT_IMAGE_SIZE } from "../services/eventImageStorage.js";

const uploadEventMultipart = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_EVENT_IMAGE_SIZE,
    files: 1,
    fields: 1,
    fieldSize: 1024 * 1024,
    parts: 2,
  },
}).single("image");

const parseEventMultipart: RequestHandler = (request, response, next) => {
  uploadEventMultipart(request, response, (error) => {
    if (error instanceof multer.MulterError) {
      const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      next(new HttpError(status, "Invalid event image upload"));
      return;
    }

    if (error) {
      next(error);
      return;
    }

    if (request.is("multipart/form-data")) {
      const eventPayload = request.body?.event;
      if (typeof eventPayload !== "string") {
        next(new HttpError(400, "Invalid event data"));
        return;
      }

      try {
        request.body = JSON.parse(eventPayload);
      } catch {
        next(new HttpError(400, "Invalid event data"));
        return;
      }
    }

    next();
  });
};

export default parseEventMultipart;
