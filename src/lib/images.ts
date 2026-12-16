import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { withAgent } from "./agents";

export const IMAGE_DIR = path.join(process.cwd(), "data", "images");

/** IMAGE_PROVIDER: "openai" (paid, needs OPENAI_API_KEY), "pollinations" (free, no key) or "none". */
export function imageProvider(): "openai" | "pollinations" | "none" {
  const forced = process.env.IMAGE_PROVIDER?.toLowerCase();
  if (forced === "openai" || forced === "pollinations" || forced === "none") return forced;
  return process.env.OPENAI_API_KEY ? "openai" : "pollinations";
}

export function imagesEnabled() {
  return imageProvider() !== "none";
}

function save(bytes: Buffer, ext: "png" | "jpg"): string {
  fs.mkdirSync(IMAGE_DIR, { recursive: true });
  const file = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${ext}`;
  fs.writeFileSync(path.join(IMAGE_DIR, file), bytes);
  return file;
}

/** Free image service, no key needed. Slower and simpler than paid models. */
async function generatePollinations(prompt: string, size: ImageSize): Promise<string> {
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 1500))}?width=${size.width}&height=${size.height}&nologo=true&seed=${crypto.randomInt(1_000_000)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Тегін сурет қызметі жауап бермеді (${res.status}). Кейінірек қайталаңыз.`);
  const type = res.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) throw new Error("Тегін сурет қызметі сурет қайтармады. Кейінірек қайталаңыз.");
  const file = save(Buffer.from(await res.arrayBuffer()), type.includes("png") ? "png" : "jpg");
  // Remember the public address: Instagram accepts images only by URL.
  fs.writeFileSync(path.join(IMAGE_DIR, `${file}.url`), url);
  return file;
}

/** The public URL of a stored image, if it came from a public service. */
export function remoteImageUrl(file: string | null): string | null {
  if (!file || !imagePath(file)) return null;
  const side = path.join(IMAGE_DIR, `${file}.url`);
  return fs.existsSync(side) ? fs.readFileSync(side, "utf8").trim() : null;
}

export type ImageSize = { width: number; height: number };
const SQUARE: ImageSize = { width: 1024, height: 1024 };

/**
 * Generates a square image for a post and stores it under data/images.
 * Returns the file name, or null when no image provider is configured.
 */
export function generateImage(prompt: string, size: ImageSize = SQUARE): Promise<string | null> {
  if (imageProvider() === "none") return Promise.resolve(null);
  return withAgent("artist", prompt.slice(0, 80), () => generateImageRaw(prompt, size));
}

async function generateImageRaw(prompt: string, size: ImageSize): Promise<string | null> {
  const provider = imageProvider();
  if (provider === "none") return null;
  if (provider === "pollinations") return generatePollinations(prompt, size);
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("OPENAI_API_KEY орнатылмаған.");

  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-1",
      prompt,
      size: size.height > size.width ? "1024x1536" : "1024x1024",
      n: 1,
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Сурет жасалмады (${res.status}): ${body.slice(0, 300)}`);
  }
  const json = (await res.json()) as { data?: { b64_json?: string }[] };
  const b64 = json.data?.[0]?.b64_json;
  if (!b64) throw new Error("Сурет қызметі бос жауап қайтарды.");

  return save(Buffer.from(b64, "base64"), "png");
}

/** Resolves a stored image name to a path inside IMAGE_DIR, refusing anything else. */
export function imagePath(file: string): string | null {
  if (!/^[\w-]+\.(png|jpg)$/.test(file)) return null;
  const full = path.join(IMAGE_DIR, file);
  return fs.existsSync(full) ? full : null;
}
