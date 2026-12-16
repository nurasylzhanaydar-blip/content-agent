import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const IMAGE_DIR = path.join(process.cwd(), "data", "images");

export function imagesEnabled() {
  return Boolean(process.env.OPENAI_API_KEY);
}

/**
 * Generates a square image for a post and stores it under data/images.
 * Returns the file name, or null when no image provider is configured.
 */
export async function generateImage(prompt: string): Promise<string | null> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;

  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-1",
      prompt,
      size: "1024x1024",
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

  fs.mkdirSync(IMAGE_DIR, { recursive: true });
  const file = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}.png`;
  fs.writeFileSync(path.join(IMAGE_DIR, file), Buffer.from(b64, "base64"));
  return file;
}

/** Resolves a stored image name to a path inside IMAGE_DIR, refusing anything else. */
export function imagePath(file: string): string | null {
  if (!/^[\w.-]+\.png$/.test(file)) return null;
  const full = path.join(IMAGE_DIR, file);
  return fs.existsSync(full) ? full : null;
}
