import fs from "node:fs";
import path from "node:path";
import { isAuthed } from "@/lib/auth";
import { FOLDERS, safeFile } from "@/lib/folders";

const DIRS: Record<string, string> = { video: FOLDERS.videoOut, documents: FOLDERS.documents };
const TYPES: Record<string, string> = { ".mp4": "video/mp4", ".srt": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8" };

export async function GET(_: Request, { params }: { params: Promise<{ kind: string; name: string }> }) {
  if (!(await isAuthed())) return new Response("Unauthorized", { status: 401 });
  const { kind, name } = await params;
  const dir = DIRS[kind];
  const file = dir ? safeFile(dir, decodeURIComponent(name)) : null;
  if (!file) return new Response("Not found", { status: 404 });
  const ext = path.extname(file).toLowerCase();
  return new Response(new Uint8Array(fs.readFileSync(file)), {
    headers: {
      "Content-Type": TYPES[ext] ?? "application/octet-stream",
      "Content-Disposition": `${ext === ".mp4" ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(path.basename(file))}`,
    },
  });
}
