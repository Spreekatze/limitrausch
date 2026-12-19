import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, unlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_EVENT_IMAGE_SIZE = 8 * 1024 * 1024;
const defaultUploadDirectory = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../uploads/event-images",
);

const imageFormats = [
  {
    format: "png",
    matches: (image: Buffer) =>
      image.length >= 8 &&
      image
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  },
  {
    format: "jpeg",
    matches: (image: Buffer) =>
      image.length >= 3 &&
      image[0] === 0xff &&
      image[1] === 0xd8 &&
      image[2] === 0xff,
  },
  {
    format: "webp",
    matches: (image: Buffer) =>
      image.length >= 12 &&
      image.toString("ascii", 0, 4) === "RIFF" &&
      image.toString("ascii", 8, 12) === "WEBP",
  },
] as const;

export type EventImageFormat = (typeof imageFormats)[number]["format"];

export function getEventImageFormat(
  image: Buffer,
): EventImageFormat | undefined {
  if (image.length > MAX_EVENT_IMAGE_SIZE) {
    return undefined;
  }

  return imageFormats.find((format) => format.matches(image))?.format;
}

export async function saveEventImage(image: Buffer): Promise<string> {
  const filename = `${randomUUID()}.webp`;
  const directory = resolve(
    process.env.EVENT_IMAGE_UPLOAD_DIR ?? defaultUploadDirectory,
  );
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = await open(resolve(directory, filename), "wx", 0o600);
  try {
    await file.writeFile(image);
  } finally {
    await file.close();
  }
  return filename;
}

export async function deleteEventImage(filename: string): Promise<void> {
  const directory = resolve(
    process.env.EVENT_IMAGE_UPLOAD_DIR ?? defaultUploadDirectory,
  );
  await unlink(resolve(directory, filename));
}

export async function readEventImage(filename: string): Promise<Buffer> {
  const directory = resolve(
    process.env.EVENT_IMAGE_UPLOAD_DIR ?? defaultUploadDirectory,
  );
  return readFile(resolve(directory, filename));
}

export const eventImageContentTypes: Record<string, string> = {
  gif: "image/gif",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
