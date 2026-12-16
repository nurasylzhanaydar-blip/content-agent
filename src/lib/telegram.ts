import fs from "node:fs";
import path from "node:path";
import { imagePath } from "./images";
import { FOLDERS, safeFile } from "./folders";

const CAPTION_LIMIT = 1024;

async function call(method: string, body: FormData | Record<string, unknown>) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN орнатылмаған.");
  const isForm = body instanceof FormData;
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: isForm ? undefined : { "Content-Type": "application/json" },
    body: isForm ? body : JSON.stringify(body),
  });
  const json = (await res.json()) as { ok: boolean; description?: string };
  if (!json.ok) throw new Error(`Telegram: ${json.description ?? res.status}`);
  return json;
}

export function telegramEnabled() {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN);
}

/** Publishes a post to a Telegram channel or chat. Text is sent as plain text. */
export async function publishToTelegram(chatId: string, text: string, image: string | null, video: string | null = null) {
  const clip = video ? safeFile(FOLDERS.videoOut, video) : null;
  if (clip) {
    const form = new FormData();
    form.set("chat_id", chatId);
    form.set("supports_streaming", "true");
    form.set("video", new Blob([fs.readFileSync(clip)], { type: "video/mp4" }), path.basename(clip));
    if (text.length <= CAPTION_LIMIT) {
      form.set("caption", text);
      await call("sendVideo", form);
      return;
    }
    await call("sendVideo", form);
    await call("sendMessage", { chat_id: chatId, text, link_preview_options: { is_disabled: true } });
    return;
  }
  const file = image ? imagePath(image) : null;
  if (file) {
    const form = new FormData();
    form.set("chat_id", chatId);
    const jpg = file.endsWith(".jpg");
    form.set("photo", new Blob([fs.readFileSync(file)], { type: jpg ? "image/jpeg" : "image/png" }), jpg ? "image.jpg" : "image.png");
    if (text.length <= CAPTION_LIMIT) {
      form.set("caption", text);
      await call("sendPhoto", form);
      return;
    }
    await call("sendPhoto", form);
  }
  await call("sendMessage", { chat_id: chatId, text, link_preview_options: { is_disabled: true } });
}

/** Low-level Bot API call with an explicit bot token (for per-brand support bots). */
export async function botCall<T = unknown>(token: string, method: string, body: Record<string, unknown>, timeoutMs = 30_000): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = (await res.json()) as { ok: boolean; result?: T; description?: string };
  if (!json.ok) throw new Error(`Telegram: ${json.description ?? res.status}`);
  return json.result as T;
}

/** Sends a message to the owner (OWNER_TELEGRAM_CHAT_ID) through the main bot. Long text is split. */
export async function notifyOwner(text: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.OWNER_TELEGRAM_CHAT_ID;
  if (!token || !chat) return false;
  for (let i = 0; i < text.length; i += 4000) {
    await botCall(token, "sendMessage", { chat_id: chat, text: text.slice(i, i + 4000), link_preview_options: { is_disabled: true } });
  }
  return true;
}
