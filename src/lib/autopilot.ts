import { db, getBrands, getRecentTopics, insertPost, logRun, type Brand, type Post } from "./db";
import { generatePosts } from "./ai";
import { generateImage } from "./images";
import { publishToTelegram, telegramEnabled } from "./telegram";
import { instagramEnabled, publishInstagram, publishTiktok, tiktokEnabled } from "./social";
import { withAgent } from "./agents";
import { clientInsights } from "./support";
import { insightsPrompt } from "./links";
import { addHours, localNow, tomorrowLocalDate } from "./time";

function list(csv: string): string[] {
  return csv
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Night shift: for one brand, writes tomorrow's posts (and images) as drafts,
 * scheduled at the brand's post time, ready for approval in the morning.
 */
export async function runAutopilotForBrand(brand: Brand): Promise<number> {
  const date = tomorrowLocalDate();
  const already = db
    .prepare(
      "SELECT COUNT(*) AS n FROM posts WHERE brand_id = ? AND source = 'autopilot' AND scheduled_at LIKE ?",
    )
    .get(brand.id, `${date}%`) as { n: number };
  const needed = brand.autopilot_posts_per_day - already.n;
  if (needed <= 0) return 0;

  const platforms = list(brand.platforms);
  const languages = list(brand.languages);
  const day = Number(date.slice(-2));
  let made = 0;

  for (let i = 0; i < needed; i++) {
    const slot = already.n + i;
    const platform = platforms[(day + slot) % platforms.length] ?? "instagram";
    const language = languages[(day + slot) % languages.length] ?? "kk";
    const [post] = await generatePosts({
      brand,
      platform,
      language,
      count: 1,
      avoidTopics: getRecentTopics(brand.id),
      extra: insightsPrompt(brand.id, clientInsights(brand.id)),
    });
    if (!post) continue;

    let image: string | null = null;
    if (brand.autopilot_images) {
      try {
        image = await generateImage(post.image_prompt);
      } catch (e) {
        logRun("image", brand.id, false, String(e));
      }
    }

    insertPost({
      brand_id: brand.id,
      platform,
      language,
      topic: post.topic,
      text: post.text,
      hashtags: post.hashtags.join(" "),
      image_prompt: post.image_prompt,
      image_path: image,
      source: "autopilot",
      scheduled_at: `${date} ${addHours(brand.autopilot_post_time, slot * 3)}`,
    });
    made++;
  }
  return made;
}

let nightRunning = false;

export async function runNightShift() {
  if (nightRunning) return;
  nightRunning = true;
  try {
    for (const brand of getBrands().filter((b) => b.autopilot_enabled)) {
      try {
        const n = await withAgent("night", `${brand.name}: ертеңгі посттар`, () => runAutopilotForBrand(brand));
        logRun("autopilot", brand.id, true, `${brand.name}: ${n} пост дайындалды`);
      } catch (e) {
        logRun("autopilot", brand.id, false, `${brand.name}: ${String(e)}`);
      }
    }
  } finally {
    nightRunning = false;
  }
}

export function fullText(post: Pick<Post, "text" | "hashtags">): string {
  const tags = list(post.hashtags.replace(/\s+/g, ","))
    .map((t) => (t.startsWith("#") ? t : `#${t}`))
    .join(" ");
  return tags ? `${post.text}\n\n${tags}` : post.text;
}

let publishing = false;

/** Publishes approved posts whose time has come: Telegram, Instagram and TikTok. Runs every minute. */
export async function publishDuePosts() {
  if (publishing) return;
  const platforms = [
    ...(telegramEnabled() ? ["telegram"] : []),
    ...(instagramEnabled() ? ["instagram"] : []),
    ...(tiktokEnabled() ? ["tiktok"] : []),
  ];
  if (!platforms.length) return;
  publishing = true;
  try {
    // With AUTO_APPROVE=1 the agents publish without waiting for the owner's approval.
    const statuses = process.env.AUTO_APPROVE === "1" ? "'approved','draft'" : "'approved'";
    const due = db
      .prepare(
        `SELECT p.*, b.telegram_chat_id FROM posts p JOIN brands b ON b.id = p.brand_id
         WHERE p.status IN (${statuses}) AND p.platform IN (${platforms.map(() => "?").join(",")})
           AND p.scheduled_at IS NOT NULL AND p.scheduled_at <= ?
         ORDER BY p.scheduled_at LIMIT 10`,
      )
      .all(...platforms, localNow()) as (Post & { telegram_chat_id: string })[];

    for (const post of due) {
      if (post.platform === "telegram" && !post.telegram_chat_id) continue;
      if (post.platform === "tiktok" && !post.video_file) continue;
      // Claim the post first so a crash mid-send never publishes it twice.
      const claimed = db
        .prepare("UPDATE posts SET status = 'published', published_at = datetime('now') WHERE id = ? AND status = ?")
        .run(post.id, post.status);
      if (claimed.changes === 0) continue;
      try {
        const note = await withAgent("publisher", `Пост #${post.id} → ${post.platform}`, async () => {
          if (post.platform === "instagram") {
            await publishInstagram(fullText(post), post.image_path, post.video_file);
            return "Instagram-ға жарияланды";
          }
          if (post.platform === "tiktok") return publishTiktok(fullText(post), post.video_file);
          await publishToTelegram(post.telegram_chat_id, fullText(post), post.image_path, post.video_file);
          return "Telegram-ға жарияланды";
        });
        logRun("publish", post.brand_id, true, `Пост #${post.id}: ${note}`);
      } catch (e) {
        db.prepare("UPDATE posts SET status = 'failed', error = ? WHERE id = ?").run(String(e), post.id);
        logRun("publish", post.brand_id, false, `Пост #${post.id}: ${String(e)}`);
      }
    }
  } finally {
    publishing = false;
  }
}
