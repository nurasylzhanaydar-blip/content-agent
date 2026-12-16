import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const DATA_DIR = path.join(process.cwd(), "data");
fs.mkdirSync(DATA_DIR, { recursive: true });

// Built into Node.js (22.13+), so nothing has to be compiled on install.
const globalForDb = globalThis as unknown as { db?: DatabaseSync };

export const db = globalForDb.db ?? new DatabaseSync(path.join(DATA_DIR, "content-agent.db"));
globalForDb.db = db;

db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");

db.exec(`
CREATE TABLE IF NOT EXISTS brands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  audience TEXT NOT NULL DEFAULT '',
  tone TEXT NOT NULL DEFAULT '',
  languages TEXT NOT NULL DEFAULT 'kk',
  platforms TEXT NOT NULL DEFAULT 'instagram,telegram',
  topics TEXT NOT NULL DEFAULT '',
  autopilot_enabled INTEGER NOT NULL DEFAULT 0,
  autopilot_posts_per_day INTEGER NOT NULL DEFAULT 1 CHECK (autopilot_posts_per_day BETWEEN 1 AND 10),
  autopilot_post_time TEXT NOT NULL DEFAULT '10:00',
  autopilot_images INTEGER NOT NULL DEFAULT 1,
  telegram_chat_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  language TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  hashtags TEXT NOT NULL DEFAULT '',
  image_prompt TEXT NOT NULL DEFAULT '',
  image_path TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'published', 'rejected', 'failed')),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'autopilot')),
  scheduled_at TEXT,
  published_at TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS posts_brand_idx ON posts(brand_id, created_at DESC);
CREATE INDEX IF NOT EXISTS posts_due_idx ON posts(status, scheduled_at);

CREATE TABLE IF NOT EXISTS content_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  items_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS plans_brand_idx ON content_plans(brand_id, created_at DESC);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  brand_id INTEGER,
  ok INTEGER NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

export type Brand = {
  id: number;
  name: string;
  description: string;
  audience: string;
  tone: string;
  languages: string;
  platforms: string;
  topics: string;
  autopilot_enabled: number;
  autopilot_posts_per_day: number;
  autopilot_post_time: string;
  autopilot_images: number;
  telegram_chat_id: string;
  created_at: string;
};

export type Post = {
  id: number;
  brand_id: number;
  platform: string;
  language: string;
  topic: string;
  text: string;
  hashtags: string;
  image_prompt: string;
  image_path: string | null;
  status: "draft" | "approved" | "published" | "rejected" | "failed";
  source: "manual" | "autopilot";
  scheduled_at: string | null;
  published_at: string | null;
  error: string | null;
  created_at: string;
};

export type ContentPlan = {
  id: number;
  brand_id: number;
  period: string;
  items_json: string;
  created_at: string;
};

// node:sqlite returns rows with a null prototype; React needs plain objects to pass them to client components.
function plain<T>(row: unknown): T {
  return { ...(row as object) } as T;
}
function plainAll<T>(rows: unknown[]): T[] {
  return rows.map((r) => plain<T>(r));
}
function plainOne<T>(row: unknown): T | undefined {
  return row === undefined ? undefined : plain<T>(row);
}

export function getBrands(): Brand[] {
  return plainAll<Brand>(db.prepare("SELECT * FROM brands ORDER BY name").all());
}

export function getBrand(id: number): Brand | undefined {
  return plainOne<Brand>(db.prepare("SELECT * FROM brands WHERE id = ?").get(id));
}

export function getPosts(brandId: number, limit = 50): Post[] {
  return plainAll<Post>(
    db.prepare("SELECT * FROM posts WHERE brand_id = ? ORDER BY created_at DESC, id DESC LIMIT ?").all(brandId, limit),
  );
}

export function getPendingReview(): (Post & { brand_name: string })[] {
  return plainAll<Post & { brand_name: string }>(
    db
      .prepare(
        `SELECT p.*, b.name AS brand_name FROM posts p JOIN brands b ON b.id = p.brand_id
         WHERE p.status = 'draft' ORDER BY p.scheduled_at IS NULL, p.scheduled_at, p.id LIMIT 100`,
      )
      .all(),
  );
}

export function getLatestPlan(brandId: number): ContentPlan | undefined {
  return plainOne<ContentPlan>(
    db.prepare("SELECT * FROM content_plans WHERE brand_id = ? ORDER BY id DESC LIMIT 1").get(brandId),
  );
}

export type Run = {
  id: number;
  kind: string;
  brand_id: number | null;
  ok: number;
  message: string;
  created_at: string;
};

export function getRecentRuns(limit = 10): Run[] {
  return plainAll<Run>(db.prepare("SELECT * FROM runs ORDER BY id DESC LIMIT ?").all(limit));
}

export function logRun(kind: string, brandId: number | null, ok: boolean, message: string) {
  db.prepare("INSERT INTO runs (kind, brand_id, ok, message) VALUES (?, ?, ?, ?)").run(
    kind,
    brandId,
    ok ? 1 : 0,
    message.slice(0, 2000),
  );
}

export function insertPost(p: {
  brand_id: number;
  platform: string;
  language: string;
  topic: string;
  text: string;
  hashtags: string;
  image_prompt: string;
  image_path: string | null;
  source: "manual" | "autopilot";
  scheduled_at: string | null;
}): number {
  const r = db
    .prepare(
      `INSERT INTO posts (brand_id, platform, language, topic, text, hashtags, image_prompt, image_path, source, scheduled_at)
       VALUES (@brand_id, @platform, @language, @topic, @text, @hashtags, @image_prompt, @image_path, @source, @scheduled_at)`,
    )
    .run(p);
  return Number(r.lastInsertRowid);
}

/** Recent post topics, so the agent does not repeat itself. */
export function getRecentTopics(brandId: number, limit = 30): string[] {
  return (
    db
      .prepare("SELECT topic FROM posts WHERE brand_id = ? AND topic != '' ORDER BY id DESC LIMIT ?")
      .all(brandId, limit) as { topic: string }[]
  ).map((r) => r.topic);
}
