import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { Brand } from "./db";
import { withAgent } from "./agents";

const CLAUDE_MODEL = "claude-opus-5-5";
// Free tier in Google AI Studio. "gemini-flash-latest" always points to the current Flash model.
// Tried in order: when one model is overloaded or out of free quota, the next one is used.
const GEMINI_MODELS = [
  process.env.GEMINI_MODEL || "gemini-flash-latest",
  ...(process.env.GEMINI_FALLBACK_MODELS ?? "gemini-flash-lite-latest")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean),
].filter((m, i, all) => all.indexOf(m) === i);

/** Which text provider is in use: AI_PROVIDER if set, otherwise whichever key exists (Claude first). */
export function aiProvider(): "claude" | "gemini" | null {
  const forced = process.env.AI_PROVIDER?.toLowerCase();
  if (forced === "claude" || forced === "gemini") return forced;
  if (process.env.ANTHROPIC_API_KEY) return "claude";
  if (process.env.GEMINI_API_KEY) return "gemini";
  return null;
}

let client: Anthropic | null = null;
function getClient() {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY орнатылмаған (.env файлын қараңыз).");
  }
  client ??= new Anthropic();
  return client;
}

export const LANGUAGE_NAMES: Record<string, string> = {
  kk: "қазақ тілі",
  ru: "орыс тілі",
  en: "ағылшын тілі",
};

export const PLATFORM_NAMES: Record<string, string> = {
  instagram: "Instagram",
  telegram: "Telegram",
  facebook: "Facebook",
  threads: "Threads",
  linkedin: "LinkedIn",
  tiktok: "TikTok",
};

const PLATFORM_RULES: Record<string, string> = {
  instagram:
    "Instagram caption: strong first line (hook), short paragraphs, a few fitting emoji, clear call to action. 600-1500 characters. 8-15 hashtags.",
  telegram:
    "Telegram channel post: readable without an image, short paragraphs, may use **bold** for key phrases, 400-1200 characters, 0-3 hashtags.",
  facebook: "Facebook post: conversational, 300-900 characters, a question to invite comments, 2-5 hashtags.",
  threads: "Threads post: under 450 characters, punchy, 0-2 hashtags.",
  linkedin: "LinkedIn post: professional, value-first, 600-1300 characters, 3-5 hashtags.",
  tiktok: "TikTok video description: one catchy line plus a call to action, under 300 characters, 3-6 hashtags.",
};

function brandContext(brand: Brand): string {
  return [
    `Brand name: ${brand.name}`,
    brand.description && `What the business does: ${brand.description}`,
    brand.audience && `Target audience: ${brand.audience}`,
    brand.tone && `Tone of voice: ${brand.tone}`,
    brand.topics && `Preferred themes and rubrics: ${brand.topics}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const SYSTEM = `You are a senior social media copywriter and content strategist working for small and medium businesses in Kazakhstan.
You write natural, native-sounding text in the requested language. Kazakh text must use correct modern Kazakh Cyrillic orthography (ә, ғ, қ, ң, ө, ұ, ү, һ, і), not a translation from Russian.
Never invent facts about the business such as prices, addresses, phone numbers, discounts or awards. If a detail would be useful but is unknown, write around it or use a clear placeholder like [телефон].
Image prompts are always written in English, describe one concrete photographic or illustrated scene with no text in the image, and match the brand.`;

const PostSchema = z.object({
  topic: z.string().describe("Short topic of the post, in the post language"),
  text: z.string().describe("The full post text, ready to publish, without hashtags"),
  hashtags: z.array(z.string()).describe("Hashtags without the # sign"),
  image_prompt: z.string().describe("English prompt for an image generator"),
});
export type GeneratedPost = z.infer<typeof PostSchema>;

const PostsSchema = z.object({ posts: z.array(PostSchema) });

const PlanSchema = z.object({
  items: z.array(
    z.object({
      day: z.string().describe("Day label, e.g. '1-күн, дүйсенбі'"),
      platform: z.string(),
      format: z.string().describe("Post format: carousel, reels, single photo, text post, story..."),
      topic: z.string(),
      idea: z.string().describe("2-3 sentences describing the post"),
    }),
  ),
});
export type PlanItem = z.infer<typeof PlanSchema>["items"][number];

async function parse<T extends z.ZodType>(schema: T, prompt: string, maxTokens = 16000): Promise<z.infer<T>> {
  const provider = aiProvider();
  if (provider === "gemini") return parseGemini(schema, prompt, maxTokens);
  if (provider !== "claude") {
    throw new Error("ИИ кілті орнатылмаған: .env файлына GEMINI_API_KEY (тегін) немесе ANTHROPIC_API_KEY жазыңыз.");
  }
  const response = await getClient().beta.messages.parse({
    model: CLAUDE_MODEL,
    max_tokens: maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(schema) },
    system: SYSTEM,
    messages: [{ role: "user", content: prompt }],
  });
  if (response.stop_reason === "refusal") {
    throw new Error("Модель бұл сұраныстан бас тартты. Тақырыпты өзгертіп көріңіз.");
  }
  if (response.stop_reason === "max_tokens") {
    throw new Error("Жауап тым ұзын болып кетті. Аз пост сұраңыз.");
  }
  if (!response.parsed_output) {
    throw new Error("Модель жауабын оқу мүмкін болмады. Қайталап көріңіз.");
  }
  return response.parsed_output as z.infer<T>;
}

async function readGeminiJson<T extends z.ZodType>(schema: T, res: Response): Promise<z.infer<T>> {
  const json = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  };
  const cand = json.candidates?.[0];
  if (cand?.finishReason === "MAX_TOKENS") throw new Error("Жауап тым ұзын болып кетті.");
  const text = cand?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw new Error("Модель жауабын оқу мүмкін болмады. Қайталап көріңіз.");
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error("Модель жауабы күтілген форматта емес. Қайталап көріңіз.");
  return parsed.data;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Calls Gemini, retrying a busy model (503/500) with backoff and moving on to the
 * next model in GEMINI_MODELS when one is overloaded, out of quota (429) or missing (404).
 */
async function callGemini(key: string, body: string): Promise<Response> {
  let lastStatus = 0;
  for (const model of GEMINI_MODELS) {
    for (const wait of [0, 3000, 8000]) {
      if (wait) await sleep(wait);
      let res: Response;
      try {
        res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body,
            signal: AbortSignal.timeout(120_000),
          },
        );
      } catch {
        lastStatus = -1; // network error or timeout: retry
        continue;
      }
      if (res.ok) return res;
      lastStatus = res.status;
      if (res.status === 500 || res.status === 503) continue; // busy: retry same model
      if (res.status === 429 || res.status === 404) break; // quota or unknown model: next model
      if (res.status === 400 || res.status === 403) {
        const text = await res.text();
        if (/API key|API_KEY|PERMISSION_DENIED/i.test(text)) {
          throw new Error("Gemini кілті жарамсыз. .env файлындағы GEMINI_API_KEY мәнін тексеріңіз.");
        }
        if (/location|region|country/i.test(text)) {
          throw new Error("Gemini сіздің аймағыңызда қолжетімсіз болып тұр.");
        }
        throw new Error(`Gemini сұранысты қабылдамады (${res.status}).`);
      }
      break;
    }
  }
  if (lastStatus === 429) {
    throw new Error("Gemini тегін лимиті бітті. Біраз күтіп қайталаңыз. Күндік лимит Алматы уақытымен шамамен таңғы 13:00-де жаңарады.");
  }
  if (lastStatus === -1) throw new Error("Gemini-ге қосылу мүмкін болмады. Интернетті тексеріп, қайталаңыз.");
  throw new Error("Gemini қазір тым жүктеулі. Бірнеше минуттан кейін қайталап көріңіз.");
}

async function parseGemini<T extends z.ZodType>(schema: T, prompt: string, maxTokens: number): Promise<z.infer<T>> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY орнатылмаған (.env файлын қараңыз).");
  const jsonSchema = z.toJSONSchema(schema);
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [
      {
        role: "user",
        parts: [{ text: `${prompt}\n\nReturn only JSON matching this JSON Schema:\n${JSON.stringify(jsonSchema)}` }],
      },
    ],
    generationConfig: { responseMimeType: "application/json", maxOutputTokens: maxTokens },
  });
  const res = await callGemini(key, body);
  return readGeminiJson(schema, res);
}

async function generatePostsRaw(opts: {
  brand: Brand;
  platform: string;
  language: string;
  topic?: string;
  count: number;
  avoidTopics?: string[];
  extra?: string;
}): Promise<GeneratedPost[]> {
  const { brand, platform, language, topic, count, avoidTopics, extra } = opts;
  const prompt = `${brandContext(brand)}

Write ${count} different social media post(s) for ${PLATFORM_NAMES[platform] ?? platform}.
Language: ${LANGUAGE_NAMES[language] ?? language}.
Platform rules: ${PLATFORM_RULES[platform] ?? "Natural social media post."}
${topic ? `Topic or brief from the user: ${topic}` : "Choose fresh, useful topics that fit the brand and its audience."}
${avoidTopics?.length ? `Do not repeat these recent topics:\n- ${avoidTopics.join("\n- ")}` : ""}
${extra ?? ""}
Each post must have a different angle (e.g. useful tip, story, behind the scenes, offer, question to the audience).`;
  const out = await parse(PostsSchema, prompt);
  return out.posts.slice(0, count);
}

async function generatePlanRaw(opts: {
  brand: Brand;
  days: number;
  language: string;
  goal?: string;
}): Promise<PlanItem[]> {
  const { brand, days, language, goal } = opts;
  const platforms = brand.platforms
    .split(",")
    .map((p) => PLATFORM_NAMES[p.trim()] ?? p.trim())
    .join(", ");
  const prompt = `${brandContext(brand)}

Create a content plan for the next ${days} days for these platforms: ${platforms}.
Write the plan in ${LANGUAGE_NAMES[language] ?? language}.
${goal ? `Goal for this period: ${goal}` : ""}
Mix formats and rubrics, avoid repeating the same type of post two days in a row, and include at most one sales post out of every four. One item per platform per day is enough; skip platforms on some days if that makes the plan more realistic.`;
  const out = await parse(PlanSchema, prompt, 32000);
  return out.items;
}

export function generatePosts(opts: Parameters<typeof generatePostsRaw>[0]) {
  return withAgent("writer", `${opts.brand.name}: ${opts.count} пост (${PLATFORM_NAMES[opts.platform] ?? opts.platform})`, () =>
    generatePostsRaw(opts),
  );
}

export function generatePlan(opts: Parameters<typeof generatePlanRaw>[0]) {
  return withAgent("planner", `${opts.brand.name}: ${opts.days} күндік жоспар`, () => generatePlanRaw(opts));
}

/** Structured answer from the active text model, for any agent. */
export function askJson<T extends z.ZodType>(schema: T, prompt: string, maxTokens = 16000) {
  return parse(schema, prompt, maxTokens);
}

/**
 * Structured answer about a file (PDF, image, audio). Gemini reads all of these;
 * Claude reads PDF and images only.
 */
export async function askJsonAboutFile<T extends z.ZodType>(
  schema: T,
  prompt: string,
  file: { data: Buffer; mime: string },
  maxTokens = 16000,
): Promise<z.infer<T>> {
  const isAudio = file.mime.startsWith("audio/") || file.mime.startsWith("video/");
  const useGemini = process.env.GEMINI_API_KEY && (aiProvider() === "gemini" || isAudio);
  if (useGemini) {
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [
        {
          role: "user",
          parts: [
            { inline_data: { mime_type: file.mime, data: file.data.toString("base64") } },
            { text: `${prompt}\n\nReturn only JSON matching this JSON Schema:\n${JSON.stringify(z.toJSONSchema(schema))}` },
          ],
        },
      ],
      generationConfig: { responseMimeType: "application/json", maxOutputTokens: maxTokens },
    });
    const res = await callGemini(process.env.GEMINI_API_KEY!, body);
    return readGeminiJson(schema, res);
  }
  if (isAudio) throw new Error("Аудио мен видеоны оқу үшін .env файлына GEMINI_API_KEY (тегін) керек.");
  if (aiProvider() !== "claude") throw new Error("ИИ кілті орнатылмаған.");
  const block =
    file.mime === "application/pdf"
      ? ({ type: "document", source: { type: "base64", media_type: "application/pdf", data: file.data.toString("base64") } } as const)
      : ({
          type: "image",
          source: {
            type: "base64",
            media_type: file.mime as "image/jpeg" | "image/png" | "image/webp" | "image/gif",
            data: file.data.toString("base64"),
          },
        } as const);
  const response = await getClient().beta.messages.parse({
    model: CLAUDE_MODEL,
    max_tokens: maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(schema) },
    system: SYSTEM,
    messages: [{ role: "user", content: [block, { type: "text", text: prompt }] }],
  });
  if (response.stop_reason === "refusal") throw new Error("Модель бұл құжаттан бас тартты.");
  if (!response.parsed_output) throw new Error("Модель жауабын оқу мүмкін болмады.");
  return response.parsed_output as z.infer<T>;
}
