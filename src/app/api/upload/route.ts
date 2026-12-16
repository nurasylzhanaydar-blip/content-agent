import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { isAuthed } from "@/lib/auth";
import { FOLDERS, ensureFolders } from "@/lib/folders";
import { freeName } from "@/lib/laptop";
import { VIDEO_EXTS } from "@/lib/video";
import { DOC_EXTS } from "@/lib/docs";
import { dispatchQueue, watchFolders } from "@/lib/office";
import { logRun } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Upload from the browser (this laptop, a phone or another computer on the same network).
 * The file is streamed straight to disk, so even large videos work, and the agents start at once.
 * POST /api/upload?name=<file name>&kind=auto|video|docs  (body: the file)
 */
export async function POST(req: Request) {
  if (!(await isAuthed())) return new Response("Unauthorized", { status: 401 });
  const url = new URL(req.url);
  const original = path.basename(url.searchParams.get("name") ?? "");
  const kind = url.searchParams.get("kind") ?? "auto";
  const ext = path.extname(original).toLowerCase();
  const isVideo = VIDEO_EXTS.includes(ext);
  const isDoc = DOC_EXTS.includes(ext);
  const dir = kind === "video" ? (isVideo ? FOLDERS.videoIn : null) : kind === "docs" ? (isDoc ? FOLDERS.docsIn : null) : isVideo ? FOLDERS.videoIn : isDoc ? FOLDERS.docsIn : null;
  if (!original || !dir || !req.body) {
    return Response.json({ error: `«${original || "файл"}» қабылданбайды. Видео: ${VIDEO_EXTS.join(", ")}; құжат: ${DOC_EXTS.join(", ")}` }, { status: 400 });
  }
  ensureFolders();
  const name = freeName(dir, original);
  const part = path.join(dir, `.${name}.part`);
  try {
    await pipeline(Readable.fromWeb(req.body as import("node:stream/web").ReadableStream), fs.createWriteStream(part));
    const final = path.join(dir, name);
    fs.renameSync(part, final);
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(final, old, old);
  } catch (e) {
    fs.rmSync(part, { force: true });
    return Response.json({ error: `Жүктеу үзілді: ${String(e)}` }, { status: 500 });
  }
  const dept = dir === FOLDERS.videoIn ? "Монтаж бөлмесі" : "Бухгалтерия";
  logRun("upload", null, true, `Жүктелді: ${original} → ${dept}`);
  // Hand it to the agents right away instead of waiting for the next folder check.
  watchFolders();
  dispatchQueue();
  return Response.json({ ok: true, name, dept });
}
