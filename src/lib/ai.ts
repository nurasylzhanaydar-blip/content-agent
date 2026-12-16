import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { Brand } from "./db";

const MODEL = "claude-opus-5-5";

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
};

const PLATFORM_RULES: Record<string, string> = {
  instagram:
    "Instagram caption: strong first line (hook), short paragraphs, a few fitting emoji, clear call to action. 600-1500 characters. 8-15 hashtags.",
  telegram:
    "Telegram channel post: readable without an image, short paragraphs, may use **bold** for key phrases, 400-1200 characters, 0-3 hashtags.",
  facebook: "Facebook post: conversational, 300-900 characters, a question to invite comments, 2-5 hashtags.",
  threads: "Threads post: under 450 characters, punchy, 0-2 hashtags.",
  linkedin: "LinkedIn post: professional, value-first, 600-1300 characters, 3-5 hashtags.",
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

async function parse<T extends z.ZodType>(schema: T, prompt: string, maxTokens = 16000) {
  const response = await getClient().beta.messages.parse({
    model: MODEL,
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

export async function generatePosts(opts: {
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

export async function generatePlan(opts: {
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
