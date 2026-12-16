import fs from "node:fs";
import { isAuthed } from "@/lib/auth";
import { imagePath } from "@/lib/images";

export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  if (!(await isAuthed())) return new Response("Unauthorized", { status: 401 });
  const full = imagePath((await params).file);
  if (!full) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(fs.readFileSync(full)), {
    headers: { "Content-Type": full.endsWith(".jpg") ? "image/jpeg" : "image/png", "Cache-Control": "private, max-age=31536000, immutable" },
  });
}
