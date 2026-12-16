import fs from "node:fs";
import path from "node:path";
import { getBrands, getSetting, logRun, setSetting } from "./db";
import { FOLDERS, ensureFolders } from "./folders";
import { freeName } from "./laptop";
import { botCall } from "./telegram";
import { buildReport, dispatchQueue, headAgent, recentTasks, watchFolders } from "./office";
import { AGENTS, agentStatuses } from "./agents";

/**
 * The owner's remote control from the phone: the main Telegram bot (TELEGRAM_BOT_TOKEN).
 * Text messages are orders for Бәйтерек; videos, PDFs and photos sent to the bot go to the
 * editing room or accounting. Only the owner (OWNER_TELEGRAM_CHAT_ID) is obeyed.
 */

type Msg = {
  chat: { id: number; type: string };
  text?: string;
  caption?: string;
  video?: { file_id: string; file_name?: string; file_size?: number };
  video_note?: { file_id: string; file_size?: number };
  document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
  photo?: { file_id: string; file_size?: number }[];
};

const LIMIT = 20 * 1024 * 1024; // Bot API download limit

const g = globalThis as unknown as { ownerBotToken?: string };

async function say(token: string, chat: number, text: string) {
  for (let i = 0; i < text.length; i += 4000) {
    await botCall(token, "sendMessage", { chat_id: chat, text: text.slice(i, i + 4000), link_preview_options: { is_disabled: true } });
  }
}

async function saveFile(token: string, fileId: string, name: string, dir: string): Promise<string> {
  const f = await botCall<{ file_path: string }>(token, "getFile", { file_id: fileId });
  const res = await fetch(`https://api.telegram.org/file/bot${token}/${f.file_path}`, { signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`Файл жүктелмеді (${res.status})`);
  ensureFolders();
  const final = freeName(dir, name);
  const part = path.join(dir, `.${final}.part`);
  fs.writeFileSync(part, Buffer.from(await res.arrayBuffer()));
  fs.renameSync(part, path.join(dir, final));
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(dir, final), old, old);
  return final;
}

async function handle(token: string, m: Msg) {
  const owner = process.env.OWNER_TELEGRAM_CHAT_ID;
  if (!owner) {
    await say(token, m.chat.id, `Сіздің Telegram ID: ${m.chat.id}\nОны .env файлына OWNER_TELEGRAM_CHAT_ID=${m.chat.id} деп жазып, кеңсені қайта іске қосыңыз. Сонда мен сіздің бұйрықтарыңызды орындаймын.`);
    return;
  }
  if (String(m.chat.id) !== owner) return; // strangers are ignored

  // Files from the phone.
  const file =
    m.video ? { id: m.video.file_id, name: m.video.file_name || `telefon-video-${Date.now()}.mp4`, size: m.video.file_size, dir: FOLDERS.videoIn, dept: "Монтаж" } :
    m.video_note ? { id: m.video_note.file_id, name: `telefon-video-${Date.now()}.mp4`, size: m.video_note.file_size, dir: FOLDERS.videoIn, dept: "Монтаж" } :
    m.document && /^video\//.test(m.document.mime_type ?? "") ? { id: m.document.file_id, name: m.document.file_name || `video-${Date.now()}.mp4`, size: m.document.file_size, dir: FOLDERS.videoIn, dept: "Монтаж" } :
    m.document && /pdf|image\//.test(m.document.mime_type ?? "") ? { id: m.document.file_id, name: m.document.file_name || `kuzhat-${Date.now()}.pdf`, size: m.document.file_size, dir: FOLDERS.docsIn, dept: "Бухгалтерия" } :
    m.photo?.length ? { id: m.photo[m.photo.length - 1].file_id, name: `chek-${Date.now()}.jpg`, size: m.photo[m.photo.length - 1].file_size, dir: FOLDERS.docsIn, dept: "Бухгалтерия" } :
    null;
  if (file) {
    if ((file.size ?? 0) > LIMIT) {
      await say(token, m.chat.id, "Файл 20 МБ-тан үлкен, Telegram боттарға бұдан үлкенін бермейді. Оны ноутбуктың Видео не Жүктеулер қалтасына салыңыз, агенттер өздері алады.");
      return;
    }
    const saved = await saveFile(token, file.id, file.name, file.dir);
    logRun("phone", null, true, `Телефоннан: ${saved} → ${file.dept}`);
    watchFolders();
    dispatchQueue();
    await say(token, m.chat.id, `✅ Алдым: ${saved} → ${file.dept}. Дайын болғанда кеңседе көрінеді.`);
    if (m.caption) await say(token, m.chat.id, await headAgent(m.caption));
    return;
  }

  const text = (m.text ?? "").trim();
  if (!text) return;
  if (text === "/start" || text === "/help") {
    await say(token, m.chat.id, "🗼 Бәйтерек тыңдап тұр.\n• Бұйрықты жай жазыңыз: «ертеңге Instagram-ға 3 пост дайында», «жаңа курс туралы Reels жаса».\n• Видео жіберсеңіз — Монтажға, чек/PDF жіберсеңіз — Бухгалтерияға кетеді.\n• /report — қазіргі есеп\n• /status — агенттер не істеп жатыр");
    return;
  }
  if (text === "/report") return say(token, m.chat.id, buildReport());
  if (text === "/status") {
    const st = agentStatuses();
    const busy = AGENTS.filter((a) => st[a.id]?.state === "working").map((a) => `${a.avatar} ${a.name}: ${st[a.id].task}`);
    const tasks = recentTasks(5).map((t) => `• ${t.title} — ${t.status}`);
    return say(token, m.chat.id, `${busy.length ? busy.join("\n") : "Қазір бәрі бос."}\n\nСоңғы тапсырмалар:\n${tasks.join("\n") || "жоқ"}`);
  }
  await botCall(token, "sendChatAction", { chat_id: m.chat.id, action: "typing" }).catch(() => {});
  await say(token, m.chat.id, await headAgent(text));
}

async function loop(token: string) {
  while (g.ownerBotToken === token) {
    try {
      const offset = getSetting<number>("owner_bot_offset", 0);
      const updates = await botCall<{ update_id: number; message?: Msg }[]>(token, "getUpdates", { offset: offset + 1, timeout: 25, allowed_updates: ["message"] }, 40_000);
      for (const u of updates) {
        setSetting("owner_bot_offset", u.update_id);
        if (!u.message || u.message.chat.type !== "private") continue;
        try {
          await handle(token, u.message);
        } catch (e) {
          logRun("phone", null, false, `Телефон боты: ${String(e)}`);
          await say(token, u.message.chat.id, `⚠️ ${e instanceof Error ? e.message : String(e)}`).catch(() => {});
        }
      }
    } catch (e) {
      logRun("phone", null, false, `Telegram бот: ${String(e)}`);
      await new Promise((r) => setTimeout(r, 15_000));
    }
  }
}

/** Keeps the phone bot running while TELEGRAM_BOT_TOKEN is set. */
export function superviseOwnerBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || g.ownerBotToken === token) return;
  // The same bot cannot also be a brand's support bot: Telegram gives updates to one reader only.
  if (getBrands().some((b) => b.support_enabled && b.support_bot_token === token)) return;
  g.ownerBotToken = token;
  void loop(token);
}
