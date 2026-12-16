import fs from "node:fs";
import path from "node:path";
import { db, one } from "./db";
import { FOLDERS } from "./folders";
import { videoToContent } from "./links";

/**
 * Finished reels that arrive with the code (media/reels): on start they are copied to video-out
 * and appear in the Монтаж room as ready clips, and as a draft post in Контент.
 */
export function importReadyReels() {
  const dir = path.join(process.cwd(), "media", "reels");
  if (!fs.existsSync(dir)) return;
  let meta: Record<string, { title: string; caption: string }> = {};
  try {
    meta = JSON.parse(fs.readFileSync(path.join(dir, "reels.json"), "utf8"));
  } catch {}
  for (const name of fs.readdirSync(dir)) {
    if (!name.toLowerCase().endsWith(".mp4")) continue;
    if (one("SELECT id FROM videos WHERE clip_file = ?", name)) continue;
    try {
      fs.copyFileSync(path.join(dir, name), path.join(FOLDERS.videoOut, name));
      const m = meta[name] ?? { title: name, caption: "" };
      const r = db
        .prepare("INSERT INTO videos (source, status, title, caption, clip_file, note, finished_at) VALUES (?, 'done', ?, ?, ?, ?, datetime('now'))")
        .run(`Дайын Reels: ${name}`, m.title, m.caption, name, "ИИ-кеңседен жасалған дайын Reels");
      videoToContent(Number(r.lastInsertRowid), ["instagram", "tiktok", "telegram"]);
      console.log(`[reels] ${name} → Монтаж бөлмесі`);
    } catch (e) {
      console.error(`[reels] ${name}:`, e);
    }
  }
}
