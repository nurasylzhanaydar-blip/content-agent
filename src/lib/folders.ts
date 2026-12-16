import fs from "node:fs";
import path from "node:path";

/**
 * Office folders on the computer. Drop files into the "in" folders and the agents
 * pick them up on their own; results appear in the "out" folders.
 */
export const OFFICE_DIR = process.env.OFFICE_DIR || path.join(process.cwd(), "office");

export const FOLDERS = {
  videoIn: path.join(OFFICE_DIR, "video-in"),
  videoOut: path.join(OFFICE_DIR, "video-out"),
  videoDone: path.join(OFFICE_DIR, "video-in", "done"),
  docsIn: path.join(OFFICE_DIR, "docs-in"),
  docsDone: path.join(OFFICE_DIR, "docs-in", "done"),
  documents: path.join(OFFICE_DIR, "documents"),
};

export function ensureFolders() {
  for (const dir of Object.values(FOLDERS)) fs.mkdirSync(dir, { recursive: true });
}

/** Files in a folder that have not changed for 20 seconds (so a copy in progress is not picked up). */
export function readyFiles(dir: string, exts: string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const now = Date.now();
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && exts.includes(path.extname(d.name).toLowerCase()))
    .map((d) => d.name)
    .filter((name) => now - fs.statSync(path.join(dir, name)).mtimeMs > 20_000);
}

/** Moves a file, adding a number if the target name is taken. */
export function moveTo(file: string, dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(file);
  const base = path.basename(file, ext);
  let target = path.join(dir, base + ext);
  for (let i = 2; fs.existsSync(target); i++) target = path.join(dir, `${base}-${i}${ext}`);
  fs.renameSync(file, target);
  return target;
}

/** Resolves a file name inside one of the office folders, refusing anything outside it. */
export function safeFile(dir: string, name: string): string | null {
  if (!name || name.includes("/") || name.includes("\\") || name.startsWith(".")) return null;
  const full = path.join(dir, name);
  return fs.existsSync(full) ? full : null;
}
