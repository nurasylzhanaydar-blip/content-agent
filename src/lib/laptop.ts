import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { db, getSetting, logRun, one, setSetting } from "./db";
import { FOLDERS, ensureFolders } from "./folders";
import { VIDEO_EXTS } from "./video";
import { DOC_EXTS } from "./docs";

/**
 * Connection to the laptop's own folders. The owner chooses folders (Downloads, Videos,
 * Desktop...). New files that appear there are copied into the office: videos go to the
 * editing room, receipts and invoices to accounting. The owner's files are never moved or deleted.
 */

export type WatchKind = "video" | "docs" | "auto";
export type WatchDir = { path: string; kind: WatchKind; since: number };

const KEY = "watch_dirs";
const KIND_NAMES: Record<WatchKind, string> = {
  video: "видео → Монтаж",
  docs: "чек/шот → Бухгалтерия",
  auto: "видео → Монтаж, PDF → Бухгалтерия",
};
export { KIND_NAMES };

export function watchDirs(): WatchDir[] {
  return getSetting<WatchDir[]>(KEY, []);
}

export function addWatchDir(dir: string, kind: WatchKind, includeExisting: boolean): string {
  const clean = path.resolve(dir.trim().replace(/^"|"$/g, ""));
  if (!fs.existsSync(clean) || !fs.statSync(clean).isDirectory()) throw new Error(`Қалта табылмады: ${clean}`);
  const office = path.resolve(FOLDERS.videoIn, "..");
  if (clean.startsWith(office)) throw new Error("Кеңсенің өз қалтасын қосудың қажеті жоқ, ол онсыз да бақыланады.");
  const list = watchDirs().filter((d) => d.path !== clean);
  list.push({ path: clean, kind, since: includeExisting ? 0 : Date.now() });
  setSetting(KEY, list);
  return clean;
}

/**
 * On the first start, connect the laptop's Videos and Downloads folders so the owner
 * never has to move files by hand. Only files that appear from now on are taken.
 */
export function autoConnectLaptop() {
  if (getSetting("watch_init", false)) return;
  setSetting("watch_init", true);
  if (watchDirs().length) return;
  const home = os.homedir();
  const list: WatchDir[] = [];
  for (const [dir, kind] of [["Videos", "video"], ["Downloads", "auto"]] as [string, WatchKind][]) {
    const full = path.join(home, dir);
    if (fs.existsSync(full)) list.push({ path: full, kind, since: Date.now() });
  }
  if (list.length) {
    setSetting(KEY, list);
    logRun("laptop", null, true, `Ноутбук қалталары қосылды: ${list.map((d) => d.path).join(", ")}`);
  }
}

export function removeWatchDir(dir: string) {
  setSetting(
    KEY,
    watchDirs().filter((d) => d.path !== dir),
  );
}

/** Where a file from a watched folder should go, or null to ignore it. */
function targetFor(kind: WatchKind, ext: string): string | null {
  const isVideo = VIDEO_EXTS.includes(ext);
  if (kind === "video") return isVideo ? FOLDERS.videoIn : null;
  if (kind === "docs") return DOC_EXTS.includes(ext) ? FOLDERS.docsIn : null;
  // auto: videos and PDFs only (ordinary photos are not treated as receipts).
  if (isVideo) return FOLDERS.videoIn;
  if (ext === ".pdf") return FOLDERS.docsIn;
  return null;
}

/** A free file name in a folder: name.ext, name-2.ext, ... */
export function freeName(dir: string, name: string): string {
  const ext = path.extname(name);
  const base = path.basename(name, ext).replace(/[\\/:*?"<>|]/g, "_").slice(0, 120) || "file";
  let candidate = base + ext;
  for (let i = 2; fs.existsSync(path.join(dir, candidate)) || fs.existsSync(path.join(dir, "done", candidate)); i++) candidate = `${base}-${i}${ext}`;
  return candidate;
}

let scanning = false;

/** Copies new files from the laptop folders into the office. Returns how many were copied. */
export function scanLaptopFolders(): number {
  if (scanning) return 0;
  scanning = true;
  let copied = 0;
  try {
    ensureFolders();
    const now = Date.now();
    for (const w of watchDirs()) {
      if (!fs.existsSync(w.path)) continue;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(w.path, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (!e.isFile() || e.name.startsWith(".") || e.name.startsWith("~$")) continue;
        const ext = path.extname(e.name).toLowerCase();
        const target = targetFor(w.kind, ext);
        if (!target) continue;
        const full = path.join(w.path, e.name);
        let st: fs.Stats;
        try {
          st = fs.statSync(full);
        } catch {
          continue;
        }
        if (st.mtimeMs < w.since) continue; // older than the moment the folder was connected
        if (now - st.mtimeMs < 15_000) continue; // still being downloaded or copied
        const seen = one<{ size: number; mtime: number }>("SELECT size, mtime FROM watched_files WHERE path = ?", full);
        if (seen && seen.size === st.size && seen.mtime === st.mtimeMs) continue;
        const name = freeName(target, e.name);
        const part = path.join(target, `.${name}.part`);
        try {
          fs.copyFileSync(full, part);
          fs.renameSync(part, path.join(target, name));
          // Backdate so the office watcher takes it at once.
          const old = new Date(Date.now() - 60_000);
          fs.utimesSync(path.join(target, name), old, old);
        } catch (err) {
          fs.rmSync(part, { force: true });
          logRun("laptop", null, false, `${e.name} көшірілмеді: ${String(err)}`);
          continue;
        }
        db.prepare(
          "INSERT INTO watched_files (path, size, mtime, copied_as) VALUES (?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET size = excluded.size, mtime = excluded.mtime, copied_as = excluded.copied_as",
        ).run(full, st.size, st.mtimeMs, name);
        logRun("laptop", null, true, `Ноутбуктан алынды: ${e.name} → ${target === FOLDERS.videoIn ? "Монтаж" : "Бухгалтерия"}`);
        copied++;
      }
    }
  } finally {
    scanning = false;
  }
  return copied;
}
