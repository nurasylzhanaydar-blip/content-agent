"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, getBrand, getRecentTopics, insertPost, logRun } from "@/lib/db";
import { generatePlan, generatePosts, LANGUAGE_NAMES, PLATFORM_NAMES } from "@/lib/ai";
import { generateImage } from "@/lib/images";
import { fullText, runAutopilotForBrand } from "@/lib/autopilot";
import { publishToTelegram } from "@/lib/telegram";
import { requireAuth, signIn, signOut } from "@/lib/auth";
import { enqueue, headAgent, sendDailyReport } from "@/lib/office";
import { humanReply } from "@/lib/support";
import { addWatchDir, removeWatchDir } from "@/lib/laptop";

export type ActionState = { error?: string; ok?: string };

function str(form: FormData, key: string, max = 2000): string {
  return String(form.get(key) ?? "").trim().slice(0, max);
}

function csvOf(form: FormData, key: string, allowed: Record<string, string>): string {
  return form
    .getAll(key)
    .map(String)
    .filter((v) => v in allowed)
    .join(",");
}

function brandIdOf(form: FormData): number {
  const id = Number(form.get("brand_id"));
  if (!Number.isInteger(id) || !getBrand(id)) throw new Error("Бренд табылмады.");
  return id;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export async function loginAction(_: ActionState, form: FormData): Promise<ActionState> {
  if (!(await signIn(str(form, "password")))) return { error: "Құпиясөз қате." };
  redirect("/");
}

export async function logoutAction() {
  await signOut();
  redirect("/login");
}

export async function saveBrandAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAuth();
  const name = str(form, "name", 200);
  if (!name) return { error: "Бренд атауын жазыңыз." };
  const languages = csvOf(form, "languages", LANGUAGE_NAMES) || "kk";
  const platforms = csvOf(form, "platforms", PLATFORM_NAMES) || "instagram";
  const perDay = Math.min(Math.max(Number(form.get("autopilot_posts_per_day")) || 1, 1), 10);
  const time = /^\d{2}:\d{2}$/.test(str(form, "autopilot_post_time")) ? str(form, "autopilot_post_time") : "10:00";
  const values = {
    name,
    description: str(form, "description"),
    audience: str(form, "audience"),
    tone: str(form, "tone"),
    topics: str(form, "topics"),
    languages,
    platforms,
    autopilot_enabled: form.get("autopilot_enabled") ? 1 : 0,
    autopilot_posts_per_day: perDay,
    autopilot_post_time: time,
    autopilot_images: form.get("autopilot_images") ? 1 : 0,
    telegram_chat_id: str(form, "telegram_chat_id", 100),
    knowledge: str(form, "knowledge", 20000),
    support_enabled: form.get("support_enabled") ? 1 : 0,
    support_bot_token: str(form, "support_bot_token", 200),
  };

  const rawId = form.get("brand_id");
  if (rawId) {
    const id = brandIdOf(form);
    db.prepare(
      `UPDATE brands SET name=@name, description=@description, audience=@audience, tone=@tone, topics=@topics,
        languages=@languages, platforms=@platforms, autopilot_enabled=@autopilot_enabled,
        autopilot_posts_per_day=@autopilot_posts_per_day, autopilot_post_time=@autopilot_post_time,
        autopilot_images=@autopilot_images, telegram_chat_id=@telegram_chat_id, knowledge=@knowledge,
        support_enabled=@support_enabled, support_bot_token=@support_bot_token WHERE id=@id`,
    ).run({ ...values, id });
    revalidatePath(`/brands/${id}`);
    revalidatePath("/");
    return { ok: "Сақталды." };
  }
  const r = db
    .prepare(
      `INSERT INTO brands (name, description, audience, tone, topics, languages, platforms, autopilot_enabled,
        autopilot_posts_per_day, autopilot_post_time, autopilot_images, telegram_chat_id, knowledge,
        support_enabled, support_bot_token)
       VALUES (@name, @description, @audience, @tone, @topics, @languages, @platforms, @autopilot_enabled,
        @autopilot_posts_per_day, @autopilot_post_time, @autopilot_images, @telegram_chat_id, @knowledge,
        @support_enabled, @support_bot_token)`,
    )
    .run(values);
  redirect(`/brands/${r.lastInsertRowid}`);
}

export async function generatePostsAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAuth();
  try {
    const brandId = brandIdOf(form);
    const brand = getBrand(brandId)!;
    const platform = str(form, "platform");
    const language = str(form, "language");
    if (!(platform in PLATFORM_NAMES) || !(language in LANGUAGE_NAMES)) return { error: "Платформа немесе тіл қате." };
    const count = Math.min(Math.max(Number(form.get("count")) || 1, 1), 5);
    const withImage = Boolean(form.get("with_image"));

    const posts = await generatePosts({
      brand,
      platform,
      language,
      topic: str(form, "topic"),
      count,
      avoidTopics: getRecentTopics(brandId),
    });
    let imageError = "";
    for (const p of posts) {
      let image: string | null = null;
      if (withImage) {
        try {
          image = await generateImage(p.image_prompt);
        } catch (e) {
          imageError = errorText(e);
        }
      }
      insertPost({
        brand_id: brandId,
        platform,
        language,
        topic: p.topic,
        text: p.text,
        hashtags: p.hashtags.join(" "),
        image_prompt: p.image_prompt,
        image_path: image,
        source: "manual",
        scheduled_at: null,
      });
    }
    revalidatePath(`/brands/${brandId}`);
    return imageError
      ? { ok: `${posts.length} пост дайын, бірақ сурет жасалмады: ${imageError}` }
      : { ok: `${posts.length} пост дайын.` };
  } catch (e) {
    return { error: errorText(e) };
  }
}

export async function generatePlanAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAuth();
  try {
    const brandId = brandIdOf(form);
    const days = [7, 14, 30].includes(Number(form.get("days"))) ? Number(form.get("days")) : 7;
    const language = str(form, "language") in LANGUAGE_NAMES ? str(form, "language") : "kk";
    const items = await generatePlan({ brand: getBrand(brandId)!, days, language, goal: str(form, "goal") });
    db.prepare("INSERT INTO content_plans (brand_id, period, items_json) VALUES (?, ?, ?)").run(
      brandId,
      `${days} күн`,
      JSON.stringify(items),
    );
    revalidatePath(`/brands/${brandId}`);
    return { ok: `${days} күнге жоспар дайын.` };
  } catch (e) {
    return { error: errorText(e) };
  }
}

export async function runAutopilotNowAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAuth();
  try {
    const brandId = brandIdOf(form);
    const n = await runAutopilotForBrand(getBrand(brandId)!);
    logRun("autopilot", brandId, true, `Қолмен іске қосылды: ${n} пост`);
    revalidatePath(`/brands/${brandId}`);
    revalidatePath("/");
    return { ok: n ? `Ертеңге ${n} пост дайындалды.` : "Ертеңгі посттар бұрыннан дайын." };
  } catch (e) {
    return { error: errorText(e) };
  }
}

export async function updatePostAction(form: FormData) {
  await requireAuth();
  const id = Number(form.get("post_id"));
  const intent = str(form, "intent");
  const post = db.prepare("SELECT * FROM posts WHERE id = ?").get(id) as
    | { id: number; brand_id: number; scheduled_at: string | null }
    | undefined;
  if (!post) return;

  const text = form.get("text");
  if (typeof text === "string" && text.trim()) {
    db.prepare("UPDATE posts SET text = ?, hashtags = ? WHERE id = ?").run(
      text.trim().slice(0, 5000),
      str(form, "hashtags", 1000),
      id,
    );
  }
  const scheduled = str(form, "scheduled_at").replace("T", " ");
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(scheduled)) {
    db.prepare("UPDATE posts SET scheduled_at = ? WHERE id = ?").run(scheduled, id);
  }

  if (intent === "approve") db.prepare("UPDATE posts SET status = 'approved', error = NULL WHERE id = ?").run(id);
  if (intent === "reject") db.prepare("UPDATE posts SET status = 'rejected' WHERE id = ?").run(id);
  if (intent === "draft") db.prepare("UPDATE posts SET status = 'draft' WHERE id = ?").run(id);
  if (intent === "delete") db.prepare("DELETE FROM posts WHERE id = ?").run(id);
  if (intent === "publish_now") {
    const row = db
      .prepare("SELECT p.*, b.telegram_chat_id FROM posts p JOIN brands b ON b.id = p.brand_id WHERE p.id = ?")
      .get(id) as { text: string; hashtags: string; image_path: string | null; telegram_chat_id: string };
    try {
      if (!row.telegram_chat_id) throw new Error("Брендте Telegram арнасы көрсетілмеген.");
      await publishToTelegram(row.telegram_chat_id, fullText(row), row.image_path);
      db.prepare("UPDATE posts SET status = 'published', published_at = datetime('now'), error = NULL WHERE id = ?").run(id);
    } catch (e) {
      db.prepare("UPDATE posts SET status = 'failed', error = ? WHERE id = ?").run(errorText(e), id);
    }
  }
  if (intent === "image") {
    const row = db.prepare("SELECT image_prompt FROM posts WHERE id = ?").get(id) as { image_prompt: string };
    try {
      const image = await generateImage(row.image_prompt);
      if (image) db.prepare("UPDATE posts SET image_path = ?, error = NULL WHERE id = ?").run(image, id);
    } catch (e) {
      db.prepare("UPDATE posts SET error = ? WHERE id = ?").run(errorText(e), id);
    }
  }
  revalidatePath(`/brands/${post.brand_id}`);
  revalidatePath("/");
}

export async function deleteBrandAction(form: FormData) {
  await requireAuth();
  const id = brandIdOf(form);
  db.prepare("DELETE FROM brands WHERE id = ?").run(id);
  redirect("/");
}

export async function headAgentAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAuth();
  const text = str(form, "instruction", 3000);
  if (!text) return { error: "Тапсырманы жазыңыз." };
  try {
    return { ok: await headAgent(text) };
  } catch (e) {
    return { error: errorText(e) };
  }
}

export async function writeDocumentAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAuth();
  const brief = str(form, "brief", 5000);
  if (!brief) return { error: "Қандай құжат керек екенін жазыңыз." };
  const brandId = Number(form.get("brand_id")) || undefined;
  enqueue("document_write", `Құжат: ${brief.slice(0, 80)}`, { brief, brand_id: brandId }, "owner");
  revalidatePath("/docs");
  return { ok: "Іс жүргізушіге берілді. Дайын болғанда осы бетте және office/documents қалтасында пайда болады." };
}

export async function humanReplyAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAuth();
  const text = str(form, "text", 4000);
  if (!text) return { error: "Жауапты жазыңыз." };
  try {
    await humanReply(Number(form.get("brand_id")), str(form, "chat_id", 50), text);
    revalidatePath("/support");
    return { ok: "Жіберілді." };
  } catch (e) {
    return { error: errorText(e) };
  }
}

export async function sendReportAction(_: ActionState): Promise<ActionState> {
  await requireAuth();
  await sendDailyReport();
  return { ok: process.env.OWNER_TELEGRAM_CHAT_ID ? "Есеп Telegram-ға жіберілді." : "Есеп жасалды. Telegram-ға жіберу үшін .env файлына OWNER_TELEGRAM_CHAT_ID жазыңыз." };
}

/** Puts a failed video or document back in the queue. */
export async function retryAction(form: FormData) {
  await requireAuth();
  const id = Number(form.get("id"));
  const kind = str(form, "kind");
  if (kind === "video") db.prepare("UPDATE videos SET status = 'queued', error = NULL WHERE id = ? AND status = 'failed'").run(id);
  if (kind === "doc") db.prepare("UPDATE ledger SET status = 'queued', error = NULL WHERE id = ? AND status = 'failed'").run(id);
  revalidatePath(kind === "video" ? "/video" : "/docs");
}

export async function addWatchDirAction(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAuth();
  const kind = str(form, "kind");
  try {
    const dir = addWatchDir(str(form, "path", 500), kind === "video" || kind === "docs" ? kind : "auto", form.get("existing") === "on");
    revalidatePath("/laptop");
    return { ok: `Қосылды: ${dir}. Агенттер бұл қалтаны 15 секунд сайын тексереді.` };
  } catch (e) {
    return { error: errorText(e) };
  }
}

export async function removeWatchDirAction(form: FormData) {
  await requireAuth();
  removeWatchDir(str(form, "path", 500));
  revalidatePath("/laptop");
}
