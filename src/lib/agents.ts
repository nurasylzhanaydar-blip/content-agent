/** The office: departments, their agents, and what each agent is doing right now. */

export type Dept = "hq" | "content" | "support" | "video" | "docs";

export const DEPARTMENTS: { id: Dept; name: string; icon: string; about: string }[] = [
  { id: "hq", name: "Бәйтерек", icon: "🗼", about: "Бас агент: тапсырмаларды бөлімдерге таратады, күнделікті есеп береді" },
  { id: "content", name: "Контент бөлімі", icon: "✍️", about: "Посттар, суреттер, контент жоспар, түнгі автопилот" },
  { id: "support", name: "Клиенттер бөлімі", icon: "💬", about: "Telegram-да клиенттерге тәулік бойы жауап береді" },
  { id: "video", name: "Монтаж бөлмесі", icon: "🎬", about: "Видеоны кесіп, тік форматқа келтіріп, субтитр қосады" },
  { id: "docs", name: "Бухгалтерия және құжаттар", icon: "📑", about: "Чек, шот, актілерді оқып кестеге енгізеді, құжат жазады" },
];

export type AgentDef = { id: string; dept: Dept; name: string; role: string; avatar: string };

const videoParallel = Math.min(Math.max(Number(process.env.VIDEO_PARALLEL) || 2, 1), 6);

export const AGENTS: AgentDef[] = [
  { id: "baiterek", dept: "hq", name: "Бәйтерек", role: "Бас агент", avatar: "🧠" },
  { id: "writer", dept: "content", name: "Жазушы", role: "Пост мәтіндері", avatar: "✍️" },
  { id: "artist", dept: "content", name: "Суретші", role: "Посттарға сурет", avatar: "🎨" },
  { id: "planner", dept: "content", name: "Жоспаршы", role: "Контент жоспар", avatar: "📅" },
  { id: "night", dept: "content", name: "Түнгі автопилот", role: "Ертеңгі посттар", avatar: "🌙" },
  { id: "publisher", dept: "content", name: "Жариялаушы", role: "Telegram, Instagram, TikTok-қа жариялайды", avatar: "📣" },
  { id: "support", dept: "support", name: "Кеңесші", role: "Клиенттерге жауап", avatar: "💬" },
  ...Array.from({ length: videoParallel }, (_, i) => ({
    id: `editor-${i + 1}`,
    dept: "video" as Dept,
    name: `Монтажшы ${i + 1}`,
    role: "Видео монтаж",
    avatar: "🎬",
  })),
  { id: "reelmaker", dept: "video", name: "Reels жасаушы", role: "Видеосыз қысқа ролик жасайды", avatar: "🎞" },
  { id: "accountant", dept: "docs", name: "Бухгалтер", role: "Чек пен шоттарды оқиды", avatar: "🧾" },
  { id: "clerk", dept: "docs", name: "Іс жүргізуші", role: "Құжат жазады", avatar: "📝" },
];

export type AgentStatus = { state: "idle" | "working" | "error"; task: string; since: number; done: number };

const store = (globalThis as unknown as { agentStatus?: Map<string, AgentStatus> }).agentStatus ?? new Map();
(globalThis as unknown as { agentStatus?: Map<string, AgentStatus> }).agentStatus = store;

function get(id: string): AgentStatus {
  return store.get(id) ?? { state: "idle", task: "", since: Date.now(), done: 0 };
}

export function setAgent(id: string, state: AgentStatus["state"], task = "") {
  const prev = get(id);
  store.set(id, { state, task, since: Date.now(), done: prev.done + (prev.state === "working" && state === "idle" ? 1 : 0) });
}

export function agentStatuses(): Record<string, AgentStatus> {
  return Object.fromEntries(AGENTS.map((a) => [a.id, get(a.id)]));
}

/** Runs fn while showing the agent as busy on the office map. */
export async function withAgent<T>(id: string, task: string, fn: () => Promise<T>): Promise<T> {
  setAgent(id, "working", task);
  try {
    const out = await fn();
    setAgent(id, "idle");
    return out;
  } catch (e) {
    setAgent(id, "error", e instanceof Error ? e.message : String(e));
    throw e;
  }
}

/** Picks a free agent of a department, or null if all are busy. */
export function freeAgent(dept: Dept): string | null {
  const a = AGENTS.find((x) => x.dept === dept && get(x.id).state !== "working");
  return a?.id ?? null;
}
