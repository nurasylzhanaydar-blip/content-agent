import { all, getBrands, insertPost, logRun, one } from "./db";
import { localNowPlus } from "./time";

/**
 * How the departments help each other:
 * - Монтаж → Контент: every finished clip becomes a ready post (with the video) waiting for approval.
 * - Клиенттер → Контент: real client questions become post ideas.
 * - Контент → Клиенттер: the support bot knows the latest posts and offers (see support.ts).
 * - Бухгалтерия, all departments → Бәйтерек: the head agent sees the whole office (see office.ts).
 * Each hand-over is logged as a "link:<from>><to>" run, which the 3D map shows as a flying packet.
 */

export function logLink(from: string, to: string, brandId: number | null, message: string) {
  logRun(`link:${from}>${to}`, brandId, true, message);
}

export function insightsPrompt(brandId: number, questions: string[]): string {
  if (!questions.length) return "";
  logLink("support", "content", brandId, `Клиенттер → Контент: ${questions.length} сұрақ пост идеясына берілді`);
  return `Real questions our clients asked the support bot recently. Use them as post ideas: answer common questions, clear up doubts, show what people care about (do not quote names):\n- ${questions.join("\n- ")}`;
}

/** Splits "text #tag1 #tag2" into text and hashtags. */
function splitTags(caption: string): { text: string; tags: string } {
  const tags = caption.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  const text = caption.replace(/#[\p{L}\p{N}_]+/gu, "").replace(/[ \t]+\n/g, "\n").trim();
  return { text, tags: tags.join(" ") };
}

/** A finished clip goes to the content department as a draft post with the video attached. */
export function videoToContent(videoId: number, prefer: string[] = ["telegram", "instagram", "tiktok"]) {
  const v = one<{ title: string; caption: string; clip_file: string | null }>("SELECT title, caption, clip_file FROM videos WHERE id = ?", videoId);
  const brand = getBrands()[0];
  if (!v?.clip_file || !brand) return;
  if (one("SELECT id FROM posts WHERE video_file = ?", v.clip_file)) return;
  const platforms = brand.platforms.split(",").map((p) => p.trim()).filter(Boolean);
  const platform = prefer.find((p) => platforms.includes(p)) ?? platforms[0] ?? "instagram";
  const { text, tags } = splitTags(v.caption);
  insertPost({
    brand_id: brand.id,
    platform,
    language: brand.languages.split(",")[0]?.trim() || "kk",
    topic: `🎬 ${v.title}`,
    text: text || v.title,
    hashtags: tags,
    image_prompt: "",
    image_path: null,
    video_file: v.clip_file,
    source: "manual",
    // In an hour: time for the owner to look, or published by itself with AUTO_APPROVE=1.
    scheduled_at: localNowPlus(60),
  });
  logLink("video", "content", brand.id, `Монтаж → Контент: «${v.title}» клипі пост болып тексеруге дайын`);
}

/** Recent hand-overs between departments, for the 3D map. */
export function recentLinks(): { id: number; from: string; to: string }[] {
  return all<{ id: number; kind: string }>(
    "SELECT id, kind FROM runs WHERE kind LIKE 'link:%' AND created_at >= datetime('now', '-2 minutes') ORDER BY id DESC LIMIT 20",
  ).map((r) => {
    const [from, to] = r.kind.slice(5).split(">");
    return { id: r.id, from, to };
  });
}
