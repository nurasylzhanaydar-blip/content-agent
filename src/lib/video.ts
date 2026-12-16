import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { askJsonAboutFile } from "./ai";
import { db, logRun, one } from "./db";
import { FOLDERS, moveTo } from "./folders";

const run = promisify(execFile);
const VIDEO_EXTS = [".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"];
export { VIDEO_EXTS };

/**
 * Монтаж бөлмесі: for every video dropped into office/video-in, an editor agent
 * transcribes it, chooses the best moment, cuts a vertical 9:16 clip (up to 60 s)
 * with burned-in subtitles, and writes a title and caption. Results go to office/video-out.
 */

const PlanSchema = z.object({
  segments: z
    .array(z.object({ start: z.number(), end: z.number(), text: z.string() }))
    .describe("Speech transcript in the original language, split into short subtitle lines (max ~8 words), times in seconds"),
  clip_start: z.number().describe("Start of the most engaging continuous moment, seconds"),
  clip_end: z.number().describe("End of that moment, seconds; the clip must be 15-60 seconds long"),
  title: z.string().describe("Catchy short title for the clip, in the video's language"),
  caption: z.string().describe("Social media caption with 3-6 hashtags, in the video's language"),
});

/** ffmpeg from the ffmpeg-static package (or FFMPEG_PATH). Resolved at runtime so bundling cannot change the path. */
export function ffmpeg(): string {
  const p =
    process.env.FFMPEG_PATH ||
    path.join(process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
  if (!fs.existsSync(p)) throw new Error("ffmpeg табылмады. `npm install` қайта іске қосыңыз.");
  return p;
}

async function durationOf(file: string): Promise<number> {
  try {
    await run(ffmpeg(), ["-hide_banner", "-i", file], { maxBuffer: 10 * 1024 * 1024 });
  } catch (e) {
    const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(String((e as { stderr?: string }).stderr ?? ""));
    if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  }
  return 0;
}

function srtTime(t: number): string {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(r).padStart(3, "0")}`;
}

export function toSrt(segments: { start: number; end: number; text: string }[], offset = 0): string {
  return segments
    .map((s, i) => `${i + 1}\n${srtTime(s.start - offset)} --> ${srtTime(s.end - offset)}\n${s.text.trim()}\n`)
    .join("\n");
}

export function queueNewVideos(files: string[]) {
  for (const name of files) {
    db.prepare("INSERT OR IGNORE INTO videos (source) VALUES (?)").run(name);
  }
}

export async function editVideo(videoId: number): Promise<string> {
  const row = one<{ id: number; source: string }>("SELECT id, source FROM videos WHERE id = ?", videoId);
  if (!row) throw new Error("Видео табылмады.");
  const src = path.join(FOLDERS.videoIn, row.source);
  if (!fs.existsSync(src)) throw new Error(`Файл жоқ: ${row.source}`);
  db.prepare("UPDATE videos SET status = 'working', error = NULL WHERE id = ?").run(videoId);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "video-"));
  try {
    const duration = await durationOf(src);
    // 1. Audio for transcription: mono, low bitrate, first 20 minutes (fits one request).
    const audio = path.join(work, "audio.mp3");
    await run(ffmpeg(), ["-y", "-hide_banner", "-loglevel", "error", "-i", src, "-t", "1200", "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", audio]);

    // 2. Transcript and best moment.
    const plan = await askJsonAboutFile(
      PlanSchema,
      `This is the audio of a video (${Math.round(duration)} seconds long). Transcribe the speech with accurate timestamps, then choose the single most engaging 15-60 second moment for a TikTok/Reels/Shorts clip (a complete thought with a strong opening line). If there is no speech, return an empty transcript and pick a visually likely highlight from the middle.`,
      { data: fs.readFileSync(audio), mime: "audio/mp3" },
      32000,
    );
    let start = Math.max(0, plan.clip_start);
    let end = Math.min(duration || plan.clip_end, plan.clip_end);
    if (!(end - start >= 5)) {
      start = 0;
      end = Math.min(duration || 60, 60);
    }
    if (end - start > 60) end = start + 60;

    // 3. Subtitles for the clip, and for the whole video.
    const clipSegments = plan.segments
      .filter((s) => s.end > start && s.start < end)
      .map((s) => ({ start: Math.max(s.start, start), end: Math.min(s.end, end), text: s.text }));
    fs.writeFileSync(path.join(work, "clip.srt"), toSrt(clipSegments, start), "utf8");

    const base = path.basename(row.source, path.extname(row.source));
    const stamp = new Date().toISOString().slice(0, 10);
    const outName = `${base}-reels-${stamp}.mp4`;
    const srtName = `${base}-субтитр.srt`;
    fs.writeFileSync(path.join(FOLDERS.videoOut, srtName), toSrt(plan.segments), "utf8");
    fs.writeFileSync(
      path.join(FOLDERS.videoOut, `${base}-мәтін.txt`),
      `${plan.title}\n\n${plan.caption}\n\nТолық мәтін:\n${plan.segments.map((s) => s.text).join(" ")}\n`,
      "utf8",
    );

    // 4. Cut a vertical 9:16 clip. Run inside the work folder so the subtitle path needs no escaping.
    const frame =
      "crop='min(iw,ih*9/16)':ih,scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black";
    const style = "FontName=Arial,FontSize=13,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=0,Alignment=2,MarginV=60";
    const out = path.join(FOLDERS.videoOut, outName);
    const args = (subs: boolean) => [
      "-y", "-hide_banner", "-loglevel", "error",
      "-ss", String(start), "-to", String(end), "-i", src,
      "-vf", subs && clipSegments.length ? `${frame},subtitles=clip.srt:force_style='${style}'` : frame,
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
      out,
    ];
    let note = "";
    try {
      await run(ffmpeg(), args(true), { cwd: work, maxBuffer: 10 * 1024 * 1024 });
    } catch {
      await run(ffmpeg(), args(false), { cwd: work, maxBuffer: 10 * 1024 * 1024 });
      note = "Субтитр видеоға жазылмады, .srt файлы бөлек берілді.";
    }

    moveTo(src, FOLDERS.videoDone);
    db.prepare(
      "UPDATE videos SET status = 'done', title = ?, caption = ?, clip_file = ?, srt_file = ?, note = ?, finished_at = datetime('now') WHERE id = ?",
    ).run(plan.title, plan.caption, outName, srtName, note, videoId);
    logRun("video", null, true, `«${plan.title}»: ${Math.round(end - start)} сек клип дайын`);
    return `${outName} (${Math.round(end - start)} сек)`;
  } catch (e) {
    db.prepare("UPDATE videos SET status = 'failed', error = ? WHERE id = ?").run(String(e instanceof Error ? e.message : e), videoId);
    throw e;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
