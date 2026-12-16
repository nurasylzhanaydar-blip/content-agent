import { z } from "zod";
import { all, db, getBrands, logRun, type Brand } from "./db";
import { askJson } from "./ai";
import { setAgent } from "./agents";
import { botCall, notifyOwner } from "./telegram";

/**
 * Клиенттер бөлімі: each brand can have its own Telegram bot. The support agent
 * reads new messages with long polling and answers from the brand's knowledge base,
 * day and night. Questions it cannot answer are flagged for a human and sent to the owner.
 */

const AnswerSchema = z.object({
  answer: z.string().describe("Reply to send to the client, in the client's language"),
  needs_human: z.boolean().describe("true if a manager must step in: unknown facts, complaints, payments, refunds, custom orders"),
  summary: z.string().describe("One short line for the owner about what the client wants"),
});

type Update = {
  update_id: number;
  message?: { chat: { id: number; type: string }; from?: { first_name?: string; username?: string }; text?: string };
};

const running = (globalThis as unknown as { supportLoops?: Map<number, string> }).supportLoops ?? new Map<number, string>();
(globalThis as unknown as { supportLoops?: Map<number, string> }).supportLoops = running;
let activeChats = 0;

export function supportActivity() {
  return { bots: running.size, activeChats };
}

/** Real questions clients asked recently: the content department turns them into post ideas. */
export function clientInsights(brandId: number, limit = 15): string[] {
  return all<{ text: string }>(
    `SELECT text FROM support_messages WHERE brand_id = ? AND role = 'client' AND created_at >= datetime('now', '-14 days')
     AND length(text) BETWEEN 8 AND 300 GROUP BY lower(text) ORDER BY MAX(id) DESC LIMIT ?`,
    brandId,
    limit,
  ).map((r) => r.text.replace(/\s+/g, " "));
}

/** What the content department published lately, so the support agent knows current offers and news. */
function recentPosts(brandId: number): string[] {
  return all<{ text: string }>(
    "SELECT text FROM posts WHERE brand_id = ? AND status IN ('approved','published') ORDER BY id DESC LIMIT 6",
    brandId,
  ).map((r) => r.text.replace(/\s+/g, " ").slice(0, 400));
}

async function answer(brand: Brand, chatId: string, userName: string, text: string) {
  const posts = recentPosts(brand.id);
  const history = all<{ role: string; text: string }>(
    "SELECT role, text FROM (SELECT * FROM support_messages WHERE brand_id = ? AND chat_id = ? ORDER BY id DESC LIMIT 12) ORDER BY id",
    brand.id,
    chatId,
  );
  db.prepare("INSERT INTO support_messages (brand_id, chat_id, user_name, role, text) VALUES (?, ?, ?, 'client', ?)").run(
    brand.id,
    chatId,
    userName,
    text.slice(0, 4000),
  );

  let reply: z.infer<typeof AnswerSchema>;
  try {
    reply = await askJson(
      AnswerSchema,
      `You are the customer support agent of "${brand.name}". Answer the client's latest message briefly, politely and in the client's language (Kazakh or Russian usually).
Business description: ${brand.description || "-"}
Knowledge base (the ONLY source of facts such as prices, hours, addresses, availability; never invent anything that is not here):
${brand.knowledge || "(empty)"}
${posts.length ? `\nOur latest posts (news and offers from the content department; you may mention them):\n- ${posts.join("\n- ")}\n` : ""}
Conversation so far:
${history.map((m) => `${m.role === "client" ? "Client" : "Us"}: ${m.text}`).join("\n") || "(new conversation)"}
Client: ${text}

If the knowledge base does not contain what the client needs, or it is a complaint, payment, refund or special request, say kindly that a manager will reply soon and set needs_human to true.`,
      2000,
    );
  } catch (e) {
    logRun("support", brand.id, false, `Жауап жасалмады: ${String(e)}`);
    reply = { answer: "Сәлеметсіз бе! Хабарламаңызды алдық, менеджер жақын арада жауап береді. 🙏", needs_human: true, summary: text.slice(0, 120) };
  }

  await botCall(brand.support_bot_token, "sendMessage", { chat_id: chatId, text: reply.answer });
  db.prepare(
    "INSERT INTO support_messages (brand_id, chat_id, user_name, role, text, needs_human) VALUES (?, ?, ?, 'agent', ?, ?)",
  ).run(brand.id, chatId, userName, reply.answer, reply.needs_human ? 1 : 0);

  if (reply.needs_human) {
    await notifyOwner(`💬 ${brand.name}: клиентке менеджер керек\n${userName}: ${text.slice(0, 500)}\nМәні: ${reply.summary}`).catch(() => {});
  }
}

async function loop(brandId: number, token: string) {
  while (running.get(brandId) === token) {
    const brand = getBrands().find((b) => b.id === brandId);
    if (!brand || !brand.support_enabled || brand.support_bot_token !== token) break;
    try {
      const updates = await botCall<Update[]>(
        token,
        "getUpdates",
        { offset: brand.support_offset + 1, timeout: 25, allowed_updates: ["message"] },
        40_000,
      );
      for (const u of updates) {
        db.prepare("UPDATE brands SET support_offset = ? WHERE id = ?").run(u.update_id, brandId);
        const m = u.message;
        if (!m?.text || m.chat.type !== "private") continue;
        const name = m.from?.first_name || m.from?.username || "Клиент";
        if (m.text.startsWith("/start")) {
          await botCall(token, "sendMessage", { chat_id: m.chat.id, text: `Сәлеметсіз бе! «${brand.name}» көмекшісімін. Сұрағыңызды жазыңыз.` });
          continue;
        }
        activeChats++;
        setAgent("support", "working", `${brand.name}: ${name}`);
        try {
          await answer(brand, String(m.chat.id), name, m.text);
        } finally {
          activeChats--;
          if (activeChats === 0) setAgent("support", "idle");
        }
      }
    } catch (e) {
      logRun("support", brandId, false, `Telegram бот: ${String(e)}`);
      await new Promise((r) => setTimeout(r, 15_000));
    }
  }
  if (running.get(brandId) === token) running.delete(brandId);
}

/** Starts a polling loop for every brand with an enabled support bot. Called every 30 seconds. */
export function superviseSupport() {
  for (const b of getBrands()) {
    if (b.support_enabled && b.support_bot_token && running.get(b.id) !== b.support_bot_token) {
      running.set(b.id, b.support_bot_token);
      void loop(b.id, b.support_bot_token);
    }
    if ((!b.support_enabled || !b.support_bot_token) && running.has(b.id)) running.delete(b.id);
  }
}

/** A manager answers a client from the web app. */
export async function humanReply(brandId: number, chatId: string, text: string) {
  const brand = getBrands().find((b) => b.id === brandId);
  if (!brand?.support_bot_token) throw new Error("Бұл брендте Telegram бот жоқ.");
  await botCall(brand.support_bot_token, "sendMessage", { chat_id: chatId, text });
  db.prepare("INSERT INTO support_messages (brand_id, chat_id, role, text) VALUES (?, ?, 'human', ?)").run(brandId, chatId, text);
  db.prepare("UPDATE support_messages SET needs_human = 0 WHERE brand_id = ? AND chat_id = ?").run(brandId, chatId);
}
