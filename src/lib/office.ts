import { importReadyReels } from "./ready-reels";
import { z } from "zod";
import { all, db, getBrand, getBrands, getRecentTopics, insertPost, logRun, one } from "./db";
import { askJson, generatePlan, generatePosts, LANGUAGE_NAMES, PLATFORM_NAMES } from "./ai";
import { generateImage } from "./images";
import { AGENTS, setAgent, withAgent, type Dept } from "./agents";
import { FOLDERS, ensureFolders, readyFiles } from "./folders";
import { editVideo, queueNewVideos, VIDEO_EXTS } from "./video";
import { DOC_EXTS, extractDoc, queueNewDocs, writeDocument } from "./docs";
import { superviseSupport } from "./support";
import { notifyOwner } from "./telegram";
import { localDate, localNow, nightShiftTime, reportTime } from "./time";
import { publishDuePosts, runNightShift } from "./autopilot";
import { scanLaptopFolders } from "./laptop";
import { insightsPrompt, logLink, videoToContent } from "./links";
import { clientInsights } from "./support";
import { makeReel } from "./reel";
import { autoConnectLaptop } from "./laptop";
import { superviseOwnerBot } from "./owner";

/**
 * The office engine: a task queue shared by all departments, the head agent that turns
 * plain-language instructions into tasks, and the loops that keep everyone working
 * without a person: folder watchers, support bots, the night shift and the daily report.
 */

export type TaskType = "content_posts" | "content_plan" | "document_write" | "video_edit" | "doc_extract" | "video_create";

export type Task = {
  id: number;
  type: TaskType;
  dept: Dept;
  title: string;
  params_json: string;
  status: "queued" | "running" | "done" | "failed";
  agent: string | null;
  result: string;
  source: string;
  attempts: number;
  created_at: string;
  finished_at: string | null;
};

const DEPT_OF: Record<TaskType, Dept> = {
  content_posts: "content",
  content_plan: "content",
  document_write: "docs",
  video_edit: "video",
  doc_extract: "docs",
  video_create: "video",
};

const AGENT_FOR: Partial<Record<TaskType, string>> = {
  content_posts: "writer",
  content_plan: "planner",
  document_write: "clerk",
  doc_extract: "accountant",
  video_create: "reelmaker",
};

export function enqueue(type: TaskType, title: string, params: Record<string, unknown>, source = "auto"): number {
  const r = db
    .prepare("INSERT INTO tasks (type, dept, title, params_json, source) VALUES (?, ?, ?, ?, ?)")
    .run(type, DEPT_OF[type], title.slice(0, 300), JSON.stringify(params), source);
  return Number(r.lastInsertRowid);
}

export function recentTasks(limit = 30): Task[] {
  return all<Task>("SELECT * FROM tasks ORDER BY id DESC LIMIT ?", limit);
}

async function execute(task: Task): Promise<string> {
  const p = JSON.parse(task.params_json) as Record<string, string | number | undefined>;
  switch (task.type) {
    case "content_posts": {
      const brand = getBrand(Number(p.brand_id));
      if (!brand) throw new Error("Бренд табылмады.");
      const platform = String(p.platform && p.platform in PLATFORM_NAMES ? p.platform : brand.platforms.split(",")[0] || "instagram");
      const language = String(p.language && p.language in LANGUAGE_NAMES ? p.language : brand.languages.split(",")[0] || "kk");
      const count = Math.min(Math.max(Number(p.count) || 1, 1), 5);
      const posts = await generatePosts({
        brand,
        platform,
        language,
        count,
        topic: p.topic ? String(p.topic) : undefined,
        avoidTopics: getRecentTopics(brand.id),
        extra: p.topic ? "" : insightsPrompt(brand.id, clientInsights(brand.id)),
      });
      for (const post of posts) {
        let image: string | null = null;
        try {
          image = await generateImage(post.image_prompt);
        } catch (e) {
          logRun("image", brand.id, false, String(e));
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
          source: "manual",
          scheduled_at: null,
        });
      }
      return `${brand.name}: ${posts.length} пост тексеруге дайын`;
    }
    case "content_plan": {
      const brand = getBrand(Number(p.brand_id));
      if (!brand) throw new Error("Бренд табылмады.");
      const days = [7, 14, 30].includes(Number(p.days)) ? Number(p.days) : 7;
      const items = await generatePlan({ brand, days, language: brand.languages.split(",")[0] || "kk", goal: p.goal ? String(p.goal) : "" });
      db.prepare("INSERT INTO content_plans (brand_id, period, items_json) VALUES (?, ?, ?)").run(brand.id, `${days} күн`, JSON.stringify(items));
      return `${brand.name}: ${days} күндік жоспар дайын`;
    }
    case "document_write": {
      const brand = p.brand_id ? getBrand(Number(p.brand_id)) : undefined;
      const title = await writeDocument(String(p.brief ?? task.title), brand ? `${brand.name}. ${brand.description}` : "");
      return `«${title}» құжаты дайын (office/documents қалтасында)`;
    }
    case "video_create":
      return makeReel(String(p.brief ?? task.title), p.brand_id ? Number(p.brand_id) : undefined);
    case "video_edit": {
      const result = await editVideo(Number(p.video_id));
      videoToContent(Number(p.video_id));
      return result;
    }
    case "doc_extract": {
      const result = await extractDoc(Number(p.ledger_id));
      logLink("docs", "hq", null, `Бухгалтерия → Бәйтерек: ${result}`);
      return result;
    }
  }
}

async function runTask(task: Task, agent: string) {
  db.prepare("UPDATE tasks SET status = 'running', agent = ?, attempts = attempts + 1 WHERE id = ?").run(agent, task.id);
  try {
    // Content agents mark themselves busy inside generatePosts/generatePlan; others are marked here.
    const result = AGENT_FOR[task.type] === "writer" || AGENT_FOR[task.type] === "planner"
      ? await execute(task)
      : await withAgent(agent, task.title, () => execute(task));
    db.prepare("UPDATE tasks SET status = 'done', result = ?, finished_at = datetime('now') WHERE id = ?").run(result, task.id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // A busy or rate-limited model: try again later, up to 3 times.
    const retry = task.attempts + 1 < 3 && /жүктеулі|лимит|қосылу|timeout|fetch failed/i.test(msg);
    db.prepare("UPDATE tasks SET status = ?, result = ?, finished_at = datetime('now') WHERE id = ?").run(
      retry ? "queued" : "failed",
      msg.slice(0, 1000),
      task.id,
    );
    if (!retry) logRun(task.dept, null, false, `${task.title}: ${msg}`);
    setTimeout(() => setAgent(agent, "idle"), 60_000);
  }
}

type Busy = { tasks: Set<number>; agents: Set<string> };
const busy: Busy = (globalThis as unknown as { officeBusy?: Busy }).officeBusy ?? { tasks: new Set(), agents: new Set() };
(globalThis as unknown as { officeBusy?: Busy }).officeBusy = busy;

/** Gives queued tasks to free agents. Called every few seconds. */
export function dispatchQueue() {
  const queued = all<Task>("SELECT * FROM tasks WHERE status = 'queued' ORDER BY id LIMIT 50");
  for (const task of queued) {
    if (busy.tasks.has(task.id)) continue;
    // Retry failed attempts no sooner than 2 minutes later.
    if (task.attempts > 0 && task.finished_at && Date.now() - Date.parse(task.finished_at.replace(" ", "T") + "Z") < 120_000) continue;
    const preferred = AGENT_FOR[task.type];
    const agent = preferred
      ? busy.agents.has(preferred) ? null : preferred
      : AGENTS.find((a) => a.dept === task.dept && !busy.agents.has(a.id))?.id ?? null;
    if (!agent) continue;
    busy.tasks.add(task.id);
    busy.agents.add(agent);
    setAgent(agent, "working", task.title);
    void runTask(task, agent).finally(() => {
      busy.tasks.delete(task.id);
      busy.agents.delete(agent);
    });
  }
}

/** Watches the office folders and creates tasks for new files. */
export function watchFolders() {
  ensureFolders();
  const videos = readyFiles(FOLDERS.videoIn, VIDEO_EXTS);
  queueNewVideos(videos);
  for (const v of all<{ id: number; source: string }>("SELECT id, source FROM videos WHERE status = 'queued'")) {
    if (!one("SELECT id FROM tasks WHERE type = 'video_edit' AND status IN ('queued','running') AND params_json = ?", JSON.stringify({ video_id: v.id }))) {
      db.prepare("UPDATE videos SET status = 'working' WHERE id = ?").run(v.id);
      enqueue("video_edit", `Видео монтаж: ${v.source}`, { video_id: v.id });
    }
  }
  const docs = readyFiles(FOLDERS.docsIn, DOC_EXTS);
  queueNewDocs(docs);
  for (const d of all<{ id: number; file: string }>("SELECT id, file FROM ledger WHERE status = 'queued'")) {
    db.prepare("UPDATE ledger SET status = 'working' WHERE id = ?").run(d.id);
    enqueue("doc_extract", `Құжатты оқу: ${d.file}`, { ledger_id: d.id });
  }
}

// ---------------- Бәйтерек: plain-language instructions -> tasks ----------------

const PlanSchema = z.object({
  reply: z.string().describe("Short answer to the owner in Kazakh: what will be done and by whom"),
  tasks: z.array(
    z.object({
      type: z.enum(["content_posts", "content_plan", "document_write", "video_create"]),
      title: z.string().describe("Short task title in Kazakh"),
      brand_id: z.number().nullable().describe("Brand id from the list, or null"),
      platform: z.string().nullable().describe("instagram, telegram, facebook, threads or linkedin; null if not relevant"),
      language: z.string().nullable().describe("kk, ru or en; null to use the brand default"),
      topic: z.string().nullable().describe("Topic or brief for posts"),
      count: z.number().nullable().describe("Number of posts, 1-5"),
      days: z.number().nullable().describe("Plan length: 7, 14 or 30"),
      brief: z.string().nullable().describe("For document_write: full description of the document; for video_create: what the reel is about, its message and style"),
    }),
  ),
});

export async function headAgent(instruction: string): Promise<string> {
  return withAgent("baiterek", instruction.slice(0, 80), async () => {
    const brands = getBrands();
    const plan = await askJson(
      PlanSchema,
      `You are "Бәйтерек", the head agent of a small company's AI office. The owner gives you an instruction; split it into tasks for the departments.
Departments you can assign:
- content_posts: write social media posts (with images) for a brand
- content_plan: make a content plan for a brand
- document_write: write a business document (commercial offer, contract draft, letter, job description, report...)
- video_create: make a short vertical video (Instagram Reels / TikTok, 15-20 s) from scratch with AI pictures and captions, when there is no source video
Departments that work on their own and need no task: client support (Telegram bot answers clients 24/7), video editing (videos uploaded with the "Файл жүктеу" button or appearing in the laptop folders connected on the "Ноутбук" page are edited automatically, and each finished clip becomes a draft post), accounting (receipts and invoices uploaded the same way are read into the ledger). If the owner asks for these, explain in the reply how they work.
The departments are connected: client questions become post ideas, finished clips become posts, the support bot knows the latest posts.

Current state of the office (use it to answer questions about what happened):
${buildReport()}
Brands:
${brands.map((b) => `- id ${b.id}: ${b.name} (${b.description.slice(0, 120)})`).join("\n") || "(no brands yet)"}

Owner's instruction: ${instruction}

If a content task needs a brand and there is exactly one, use it. If the instruction is unclear, create no tasks and ask a short question in the reply.`,
      4000,
    );
    let created = 0;
    for (const t of plan.tasks.slice(0, 10)) {
      if ((t.type === "content_posts" || t.type === "content_plan") && !(t.brand_id && getBrand(t.brand_id))) continue;
      enqueue(
        t.type,
        t.title,
        {
          brand_id: t.brand_id ?? undefined,
          platform: t.platform ?? undefined,
          language: t.language ?? undefined,
          topic: t.topic ?? undefined,
          count: t.count ?? undefined,
          days: t.days ?? undefined,
          brief: t.brief ?? t.title,
        },
        "owner",
      );
      created++;
    }
    logRun("hq", null, true, `Бәйтерек: «${instruction.slice(0, 100)}» → ${created} тапсырма`);
    return plan.reply;
  });
}

// ---------------- Daily report ----------------

export function buildReport(): string {
  const since = "datetime('now', '-1 day')";
  const n = (sql: string) => (one<{ n: number }>(sql)?.n ?? 0);
  const posts = n(`SELECT COUNT(*) AS n FROM posts WHERE created_at >= ${since}`);
  const published = n(`SELECT COUNT(*) AS n FROM posts WHERE published_at >= ${since}`);
  const pending = n(`SELECT COUNT(*) AS n FROM posts WHERE status = 'draft'`);
  const plans = n(`SELECT COUNT(*) AS n FROM content_plans WHERE created_at >= ${since}`);
  const clientMsgs = n(`SELECT COUNT(*) AS n FROM support_messages WHERE role = 'client' AND created_at >= ${since}`);
  const clients = n(`SELECT COUNT(DISTINCT brand_id || ':' || chat_id) AS n FROM support_messages WHERE role = 'client' AND created_at >= ${since}`);
  const agentReplies = n(`SELECT COUNT(*) AS n FROM support_messages WHERE role = 'agent' AND created_at >= ${since}`);
  const escalations = n(`SELECT COUNT(*) AS n FROM support_messages WHERE needs_human = 1`);
  const videosDone = n(`SELECT COUNT(*) AS n FROM videos WHERE status = 'done' AND finished_at >= ${since}`);
  const videosFailed = n(`SELECT COUNT(*) AS n FROM videos WHERE status = 'failed'`);
  const docsDone = n(`SELECT COUNT(*) AS n FROM ledger WHERE status = 'done' AND created_at >= ${since}`);
  const docsWritten = n(`SELECT COUNT(*) AS n FROM documents WHERE created_at >= ${since}`);
  const tasksDone = n(`SELECT COUNT(*) AS n FROM tasks WHERE status = 'done' AND finished_at >= ${since}`);
  const tasksFailed = n(`SELECT COUNT(*) AS n FROM tasks WHERE status = 'failed' AND finished_at >= ${since}`);
  const money = all<{ direction: string; currency: string; total: number }>(
    `SELECT direction, currency, SUM(amount) AS total FROM ledger WHERE status = 'done' AND created_at >= ${since} AND amount IS NOT NULL GROUP BY direction, currency`,
  );
  const errors = all<{ message: string }>(`SELECT message FROM runs WHERE ok = 0 AND created_at >= ${since} ORDER BY id DESC LIMIT 5`);
  const fmt = (x: number) => Math.round(x).toLocaleString("ru-RU");

  const lines = [
    `📊 ИИ-кеңсе: күнделікті есеп, ${localDate()}`,
    "",
    "✍️ Контент бөлімі",
    `• Жазылған пост: ${posts}, жарияланған: ${published}, тексеруді күтуде: ${pending}`,
    `• Контент жоспар: ${plans}`,
    "",
    "💬 Клиенттер бөлімі",
    `• ${clients} клиенттен ${clientMsgs} хабарлама, агент ${agentReplies} жауап берді`,
    `• Менеджер керек: ${escalations}`,
    "",
    "🎬 Монтаж бөлмесі",
    `• Дайын клип: ${videosDone}${videosFailed ? `, қатемен: ${videosFailed}` : ""}`,
    "",
    "📑 Бухгалтерия және құжаттар",
    `• Оқылған чек/шот: ${docsDone}, жазылған құжат: ${docsWritten}`,
    ...money.map((m) => `• ${m.direction === "income" ? "Кіріс" : "Шығыс"}: ${fmt(m.total)} ${m.currency}`),
    "",
    `🗼 Бәйтерек: орындалған тапсырма ${tasksDone}, сәтсіз ${tasksFailed}`,
    ...(errors.length ? ["", "⚠️ Соңғы қателер:", ...errors.map((e) => `• ${e.message.slice(0, 200)}`)] : []),
  ];
  return lines.join("\n");
}

export async function sendDailyReport(): Promise<string> {
  const body = buildReport();
  const day = localDate();
  db.prepare("INSERT INTO reports (day, body) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET body = excluded.body").run(day, body);
  const sent = await withAgent("baiterek", "Күнделікті есеп", () => notifyOwner(body)).catch((e) => {
    logRun("report", null, false, `Есеп Telegram-ға жіберілмеді: ${String(e)}`);
    return false;
  });
  if (sent) db.prepare("UPDATE reports SET sent = 1 WHERE day = ?").run(day);
  logRun("report", null, sent, sent ? "Күнделікті есеп Telegram-ға жіберілді" : "Есеп сақталды (Telegram орнатылмаған)");
  return body;
}

// ---------------- Scheduler ----------------

export function startOffice() {
  const g = globalThis as unknown as { officeStarted?: boolean };
  if (g.officeStarted) return;
  g.officeStarted = true;
  ensureFolders();
  autoConnectLaptop();
  importReadyReels();

  const nightAt = nightShiftTime();
  const reportAt = reportTime();
  let lastNight = "";

  const minute = () => {
    const [date, time] = localNow().split(" ");
    // Night shift once a day at or after its time (also catches up after a restart; it is idempotent).
    if (time >= nightAt && lastNight !== date) {
      lastNight = date;
      void runNightShift();
    }
    // Daily report once a day at or after its time.
    if (time >= reportAt && !one("SELECT id FROM reports WHERE day = ? AND sent = 1", date)) {
      const already = one<{ created_at: string }>("SELECT created_at FROM reports WHERE day = ?", date);
      // Without Telegram, write it once; with Telegram, retry until it is sent.
      if (!already || process.env.OWNER_TELEGRAM_CHAT_ID) void sendDailyReport();
    }
    void publishDuePosts();
    superviseSupport();
    superviseOwnerBot();
  };

  setInterval(minute, 60_000).unref();
  // Files: the laptop folders and the office folders are checked every 15 seconds.
  setInterval(() => {
    try {
      scanLaptopFolders();
      watchFolders();
    } catch (e) {
      logRun("office", null, false, `Қалталарды тексеру: ${String(e)}`);
    }
  }, 15_000).unref();
  setInterval(dispatchQueue, 5_000).unref();
  setTimeout(minute, 5_000).unref();
  // Tasks that were running when the computer stopped go back to the queue.
  db.prepare("UPDATE tasks SET status = 'queued' WHERE status = 'running'").run();
  db.prepare("UPDATE videos SET status = 'queued' WHERE status = 'working' AND id NOT IN (SELECT json_extract(params_json, '$.video_id') FROM tasks WHERE type = 'video_edit' AND status = 'queued')").run();
  db.prepare("UPDATE ledger SET status = 'queued' WHERE status = 'working' AND id NOT IN (SELECT json_extract(params_json, '$.ledger_id') FROM tasks WHERE type = 'doc_extract' AND status = 'queued')").run();

  console.log(`[office] started. Night shift ${nightAt}, daily report ${reportAt}. Folders: ${FOLDERS.videoIn}, ${FOLDERS.docsIn}`);
}
