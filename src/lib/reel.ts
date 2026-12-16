import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { askJson } from "./ai";
import { db, getBrands, logRun } from "./db";
import { FOLDERS, ensureFolders } from "./folders";
import { generateImage, imagePath } from "./images";
import { ffmpeg, toSrt } from "./video";
import { videoToContent } from "./links";

const run = promisify(execFile);

/**
 * Reels жасаушы: makes a short vertical video from nothing but a brief.
 * It writes a script (scenes with on-screen lines), draws a picture for every scene,
 * animates them with a slow zoom, burns in the lines as captions and hands the clip to the content department.
 */

const ReelSchema = z.object({
  title: z.string().describe("Short title of the reel"),
  caption: z.string().describe("Instagram Reels caption: hook line, 1-3 short sentences, call to action, 5-10 hashtags"),
  scenes: z
    .array(
      z.object({
        text: z.string().describe("On-screen line for this scene, max 8 words, in the requested language"),
        image_prompt: z.string().describe("English prompt for a vertical photo-realistic or stylish image for this scene, no text or letters in the image"),
      }),
    )
    .describe("4-6 scenes that tell one short story: hook, 2-4 points, call to action"),
});

const SCENE_SECONDS = 3.5;
const FPS = 30;

export async function makeReel(brief: string, brandId?: number): Promise<string> {
  ensureFolders();
  const brand = getBrands().find((b) => b.id === brandId) ?? getBrands()[0];
  const lang = brand?.languages.split(",")[0]?.trim() || "kk";
  const plan = await askJson(
    ReelSchema,
    `You are the reels maker of a small company's AI office. Make a 15-20 second vertical Instagram Reel.
${brand ? `Brand: ${brand.name}. ${brand.description}\nAudience: ${brand.audience}\nTone: ${brand.tone}` : ""}
Brief from the owner: ${brief}
Language of the on-screen text and caption: ${lang === "ru" ? "Russian" : lang === "en" ? "English" : "Kazakh"}.
The first scene must stop the scroll; the last one is a call to action.`,
    4000,
  );
  const scenes = plan.scenes.slice(0, 6);
  if (scenes.length < 2) throw new Error("Сценарий тым қысқа шықты, қайталап көріңіз.");

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "reel-"));
  try {
    // 1. One picture per scene.
    const pics: string[] = [];
    for (const s of scenes) {
      const file = await generateImage(`${s.image_prompt}, vertical composition, cinematic lighting, high detail, no text`, { width: 1080, height: 1920 });
      const full = file ? imagePath(file) : null;
      if (!full) throw new Error("Сурет жасалмады: IMAGE_PROVIDER қосулы болуы керек.");
      pics.push(full);
    }

    // 2. Captions, one line per scene.
    const segments = scenes.map((s, i) => ({ start: i * SCENE_SECONDS + 0.15, end: (i + 1) * SCENE_SECONDS - 0.1, text: s.text }));
    fs.writeFileSync(path.join(work, "reel.srt"), toSrt(segments), "utf8");

    // 3. Slow zoom on every picture, joined, captions burned in, silent audio track for the platforms.
    const frames = Math.round(SCENE_SECONDS * FPS);
    const inputs = pics.flatMap((p) => ["-i", p]);
    const parts = pics
      .map(
        (_, i) =>
          `[${i}:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,scale=1620:2880,` +
          `zoompan=z='min(zoom+0.0009,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=${FPS},setsar=1[v${i}]`,
      )
      .join(";");
    const style = "FontName=Arial,FontSize=15,Bold=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=3,Shadow=0,Alignment=2,MarginV=180";
    const total = scenes.length * SCENE_SECONDS;
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
    const outName = `ai-reel-${stamp}.mp4`;
    const out = path.join(FOLDERS.videoOut, outName);
    const args = (subs: boolean) => [
      "-y", "-hide_banner", "-loglevel", "error",
      ...inputs,
      "-f", "lavfi", "-t", String(total), "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
      "-filter_complex",
      `${parts};${pics.map((_, i) => `[v${i}]`).join("")}concat=n=${pics.length}:v=1:a=0[cat]` +
        (subs ? `;[cat]subtitles=reel.srt:force_style='${style}'[out]` : `;[cat]null[out]`),
      "-map", "[out]", "-map", `${pics.length}:a`,
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "21", "-r", String(FPS),
      "-c:a", "aac", "-b:a", "128k", "-shortest", "-movflags", "+faststart",
      out,
    ];
    try {
      await run(ffmpeg(), args(true), { cwd: work, maxBuffer: 10 * 1024 * 1024 });
    } catch {
      await run(ffmpeg(), args(false), { cwd: work, maxBuffer: 10 * 1024 * 1024 });
    }

    // 4. Record it like an edited video and hand it to the content department.
    const r = db
      .prepare("INSERT INTO videos (source, status, title, caption, clip_file, note, finished_at) VALUES (?, 'done', ?, ?, ?, ?, datetime('now'))")
      .run(`ИИ ролик: ${brief.slice(0, 80)} (${stamp})`, plan.title, plan.caption, outName, "Видеосыз, ИИ суреттерінен жасалды");
    videoToContent(Number(r.lastInsertRowid), ["instagram", "tiktok", "telegram"]);
    logRun("video", brand?.id ?? null, true, `Reels дайын: «${plan.title}» (${Math.round(total)} сек)`);
    return `«${plan.title}» Reels дайын (${Math.round(total)} сек), Контент бөлімінде пост болып тұр`;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
