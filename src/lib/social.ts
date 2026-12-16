import fs from "node:fs";
import { getSetting, setSetting } from "./db";
import { FOLDERS, safeFile } from "./folders";
import { remoteImageUrl } from "./images";

/**
 * Publishing to Instagram (Reels and photo posts) and TikTok (videos).
 * Keys live in .env; see README for how to get them.
 */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------- Instagram (Instagram Graph API, Facebook Login for Business) ----------------

const IG_VERSION = () => process.env.INSTAGRAM_API_VERSION || "v25.0";

export function instagramEnabled() {
  return Boolean(process.env.INSTAGRAM_ACCESS_TOKEN && process.env.INSTAGRAM_USER_ID);
}

async function igCall<T>(path: string, params: Record<string, string> = {}, method: "GET" | "POST" = "POST"): Promise<T> {
  const token = process.env.INSTAGRAM_ACCESS_TOKEN!;
  const url = new URL(`https://graph.facebook.com/${IG_VERSION()}/${path}`);
  const body = new URLSearchParams(params);
  if (method === "GET") for (const [k, v] of body) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: { Authorization: `OAuth ${token}`, ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: method === "POST" ? body : undefined,
    signal: AbortSignal.timeout(120_000),
  });
  const json = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok || json.error) throw new Error(`Instagram: ${json.error?.message ?? res.status}`);
  return json;
}

async function igWaitReady(containerId: string) {
  for (let i = 0; i < 30; i++) {
    const s = await igCall<{ status_code?: string; status?: string }>(containerId, { fields: "status_code,status" }, "GET");
    if (s.status_code === "FINISHED" || s.status_code === "PUBLISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error(`Instagram видеоны өңдей алмады: ${s.status ?? s.status_code}`);
    await sleep(10_000);
  }
  throw new Error("Instagram видеоны 5 минутта өңдеп үлгермеді, кейін қайталаңыз.");
}

/** Publishes a post with a video (as Reels) or an image. Returns the Instagram media id. */
export async function publishInstagram(caption: string, image: string | null, video: string | null): Promise<string> {
  if (!instagramEnabled()) throw new Error("Instagram қосылмаған: .env файлына INSTAGRAM_ACCESS_TOKEN және INSTAGRAM_USER_ID жазыңыз.");
  const user = process.env.INSTAGRAM_USER_ID!;
  const text = caption.slice(0, 2200);
  let containerId: string;
  const clip = video ? safeFile(FOLDERS.videoOut, video) : null;
  if (clip) {
    // Reels from a local file: resumable upload straight to Meta.
    const c = await igCall<{ id: string; uri?: string }>(`${user}/media`, { media_type: "REELS", upload_type: "resumable", caption: text });
    const bytes = fs.readFileSync(clip);
    const up = await fetch(c.uri ?? `https://rupload.facebook.com/ig-api-upload/${IG_VERSION()}/${c.id}`, {
      method: "POST",
      headers: { Authorization: `OAuth ${process.env.INSTAGRAM_ACCESS_TOKEN}`, offset: "0", file_size: String(bytes.length) },
      body: bytes,
      signal: AbortSignal.timeout(600_000),
    });
    const upJson = (await up.json().catch(() => ({}))) as { success?: boolean; debug_info?: { message?: string } };
    if (!up.ok || upJson.success === false) throw new Error(`Instagram-ға видео жүктелмеді: ${upJson.debug_info?.message ?? up.status}`);
    containerId = c.id;
  } else {
    const url = remoteImageUrl(image);
    if (!url) throw new Error("Instagram-ға сурет не видео керек (сурет интернеттегі сілтемемен ғана қабылданады).");
    containerId = (await igCall<{ id: string }>(`${user}/media`, { image_url: url, caption: text })).id;
  }
  await igWaitReady(containerId);
  const pub = await igCall<{ id: string }>(`${user}/media_publish`, { creation_id: containerId });
  return pub.id;
}

// ---------------- TikTok (Content Posting API, Direct Post) ----------------

export function tiktokEnabled() {
  return Boolean(process.env.TIKTOK_ACCESS_TOKEN || (process.env.TIKTOK_REFRESH_TOKEN && process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET));
}

type TikTokAuth = { access: string; expires: number; refresh: string };

/** A valid access token. TikTok tokens live 24 hours, so with a refresh token they are renewed on their own. */
async function tiktokToken(): Promise<string> {
  const key = process.env.TIKTOK_CLIENT_KEY;
  const secret = process.env.TIKTOK_CLIENT_SECRET;
  const saved = getSetting<TikTokAuth | null>("tiktok_auth", null);
  const refresh = saved?.refresh || process.env.TIKTOK_REFRESH_TOKEN;
  if (saved && saved.expires > Date.now() + 5 * 60_000) return saved.access;
  if (key && secret && refresh) {
    const res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_key: key, client_secret: secret, grant_type: "refresh_token", refresh_token: refresh }),
    });
    const j = (await res.json()) as { access_token?: string; expires_in?: number; refresh_token?: string; error_description?: string };
    if (!j.access_token) throw new Error(`TikTok кілтін жаңарту мүмкін болмады: ${j.error_description ?? res.status}`);
    setSetting("tiktok_auth", { access: j.access_token, expires: Date.now() + (j.expires_in ?? 86400) * 1000, refresh: j.refresh_token ?? refresh });
    return j.access_token;
  }
  if (process.env.TIKTOK_ACCESS_TOKEN) return process.env.TIKTOK_ACCESS_TOKEN;
  throw new Error("TikTok қосылмаған: .env файлына TikTok кілттерін жазыңыз.");
}

async function tt<T>(path: string, token: string, body?: unknown): Promise<T> {
  const res = await fetch(`https://open.tiktokapis.com/v2/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = (await res.json()) as { data: T; error?: { code?: string; message?: string } };
  if (j.error && j.error.code && j.error.code !== "ok") throw new Error(`TikTok: ${j.error.code}${j.error.message ? ` (${j.error.message})` : ""}`);
  return j.data;
}

/** Posts a video to TikTok. Returns a short note about how it was posted. */
export async function publishTiktok(caption: string, video: string | null): Promise<string> {
  const clip = video ? safeFile(FOLDERS.videoOut, video) : null;
  if (!clip) throw new Error("TikTok-қа тек видео жариялануы мүмкін.");
  const token = await tiktokToken();
  const info = await tt<{ privacy_level_options: string[] }>("post/publish/creator_info/query/", token);
  const wanted = process.env.TIKTOK_PRIVACY || "PUBLIC_TO_EVERYONE";
  const size = fs.statSync(clip).size;
  const chunk = size <= 64 * 1024 * 1024 ? size : 10 * 1024 * 1024;
  const count = Math.max(1, Math.floor(size / chunk));

  const init = (privacy: string) =>
    tt<{ publish_id: string; upload_url: string }>("post/publish/video/init/", token, {
      post_info: { title: caption.slice(0, 2200), privacy_level: privacy, disable_comment: false, disable_duet: false, disable_stitch: false, is_aigc: true },
      source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: chunk, total_chunk_count: count },
    });
  let privacy = info.privacy_level_options.includes(wanted) ? wanted : info.privacy_level_options[0] ?? "SELF_ONLY";
  let started: { publish_id: string; upload_url: string };
  try {
    started = await init(privacy);
  } catch (e) {
    // Until TikTok approves (audits) the app, it may only post privately.
    if (!/unaudited/i.test(String(e))) throw e;
    privacy = "SELF_ONLY";
    started = await init(privacy);
  }

  const fd = fs.openSync(clip, "r");
  try {
    for (let i = 0; i < count; i++) {
      const start = i * chunk;
      const end = i === count - 1 ? size : start + chunk;
      const buf = Buffer.alloc(end - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      const res = await fetch(started.upload_url, {
        method: "PUT",
        headers: { "Content-Type": "video/mp4", "Content-Length": String(buf.length), "Content-Range": `bytes ${start}-${end - 1}/${size}` },
        body: buf,
        signal: AbortSignal.timeout(600_000),
      });
      if (res.status !== 201 && res.status !== 206) throw new Error(`TikTok-қа видео жүктелмеді (${res.status}).`);
    }
  } finally {
    fs.closeSync(fd);
  }

  for (let i = 0; i < 24; i++) {
    await sleep(10_000);
    const s = await tt<{ status: string; fail_reason?: string }>("post/publish/status/fetch/", token, { publish_id: started.publish_id });
    if (s.status === "PUBLISH_COMPLETE") break;
    if (s.status === "FAILED") throw new Error(`TikTok жарияламады: ${s.fail_reason ?? "белгісіз себеп"}`);
  }
  return privacy === "SELF_ONLY" ? "TikTok-қа жеке (тек өзіңізге көрінетін) болып шықты: TikTok қосымшаны тексергенше солай болады." : "TikTok-қа жарияланды";
}
