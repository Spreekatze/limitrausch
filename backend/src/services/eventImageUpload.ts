import type { Logger } from "pino";
import sharp from "sharp";
import { HttpError } from "../errors/httpError.js";
import {
  deleteEventImage,
  getEventImageFormat,
  MAX_EVENT_IMAGE_SIZE,
  saveEventImage,
} from "./eventImageStorage.js";

const maxInputPixels = 20_000_000;
const maxOutputDimension = 2560;

async function normalizeEventImage(image: Buffer): Promise<Buffer> {
  const inputFormat = getEventImageFormat(image);
  if (!inputFormat) {
    throw new HttpError(400, "Unsupported image format");
  }

  try {
    const pipeline = sharp(image, {
      failOn: "warning",
      limitInputPixels: maxInputPixels,
      sequentialRead: true,
    });
    const metadata = await pipeline.metadata();
    if (metadata.format !== inputFormat) {
      throw new HttpError(400, "Image contents do not match its format");
    }

    if (!metadata.width || !metadata.height) {
      throw new HttpError(400, "Image dimensions could not be read");
    }

    if (metadata.pages && metadata.pages > 1) {
      throw new HttpError(400, "Animated images are not supported");
    }

    if (metadata.width * metadata.height > maxInputPixels) {
      throw new HttpError(400, "Image dimensions exceed the supported limit");
    }

    const { data } = await pipeline
      .rotate()
      .resize({
        width: maxOutputDimension,
        height: maxOutputDimension,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82, effort: 4, smartSubsample: true })
      .toBuffer({ resolveWithObject: true });

    if (data.length > MAX_EVENT_IMAGE_SIZE) {
      throw new HttpError(413, "Processed image exceeds the size limit");
    }

    return data;
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }

    throw new HttpError(400, "Image is invalid or could not be decoded", {
      err: error,
    });
  }
}

export async function storeEventImage(image: Buffer): Promise<{
  filename: string;
  imageUrl: string;
}> {
  const normalizedImage = await normalizeEventImage(image);
  const filename = await saveEventImage(normalizedImage);
  return {
    filename,
    imageUrl: `/events/images/${filename}`,
  };
}

export async function removeEventImageAfterSaveFailure(
  filename: string | undefined,
  logger: Pick<Logger, "error">,
): Promise<void> {
  if (!filename) return;

  try {
    await deleteEventImage(filename);
  } catch (error) {
    logger.error(
      { filename, err: error },
      "Failed to remove event image after event save failure",
    );
  }
}
