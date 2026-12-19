import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { storeEventImage } from "../eventImageUpload.js";

let imageDirectory: string;
let originalImageDirectory: string | undefined;

beforeEach(async () => {
  originalImageDirectory = process.env.EVENT_IMAGE_UPLOAD_DIR;
  imageDirectory = await mkdtemp(resolve(tmpdir(), "event-image-upload-"));
  process.env.EVENT_IMAGE_UPLOAD_DIR = imageDirectory;
});

afterEach(async () => {
  if (originalImageDirectory === undefined) {
    delete process.env.EVENT_IMAGE_UPLOAD_DIR;
  } else {
    process.env.EVENT_IMAGE_UPLOAD_DIR = originalImageDirectory;
  }
  await rm(imageDirectory, { recursive: true, force: true });
});

describe("storeEventImage", () => {
  it("normalizes a valid image to bounded, metadata-free WebP", async () => {
    const image = await sharp({
      create: {
        width: 3000,
        height: 1000,
        channels: 3,
        background: "#336699",
      },
    })
      .withMetadata({ density: 300 })
      .png()
      .toBuffer();

    const stored = await storeEventImage(image);
    const output = await readFile(resolve(imageDirectory, stored.filename));
    const metadata = await sharp(output).metadata();

    expect(stored.filename).toMatch(/^[0-9a-f-]+\.webp$/);
    expect(stored.imageUrl).toBe(`/events/images/${stored.filename}`);
    expect(metadata.format).toBe("webp");
    expect(metadata.width).toBe(2560);
    expect(metadata.height).toBe(853);
    expect(metadata.exif).toBeUndefined();
    expect(metadata.density).not.toBe(300);
  });

  it("rejects malformed, GIF, and oversized images", async () => {
    const malformedPng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const gif = Buffer.from("GIF89a");
    await expect(storeEventImage(malformedPng)).rejects.toMatchObject({
      status: 400,
    });
    await expect(storeEventImage(gif)).rejects.toMatchObject({
      status: 400,
    });

    const oversizedImage = await sharp({
      create: {
        width: 4500,
        height: 4500,
        channels: 3,
        background: "#ffffff",
      },
    })
      .png()
      .toBuffer();
    await expect(storeEventImage(oversizedImage)).rejects.toMatchObject({
      status: 400,
    });
    await expect(readdir(imageDirectory)).resolves.toEqual([]);
  });
});
