import { isAuthed } from "@/lib/auth";
import { AGENTS, DEPARTMENTS, agentStatuses } from "@/lib/agents";
import { one } from "@/lib/db";
import { recentTasks } from "@/lib/office";
import { supportActivity } from "@/lib/support";
import { recentLinks } from "@/lib/links";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAuthed())) return new Response("Unauthorized", { status: 401 });
  const n = (sql: string) => one<{ n: number }>(sql)?.n ?? 0;
  return Response.json({
    departments: DEPARTMENTS,
    agents: AGENTS,
    status: agentStatuses(),
    tasks: recentTasks(15),
    links: recentLinks(),
    stats: {
      content: `Тексеруді күтуде: ${n("SELECT COUNT(*) AS n FROM posts WHERE status = 'draft'")} пост · бүгін жазылды: ${n("SELECT COUNT(*) AS n FROM posts WHERE created_at >= datetime('now','-1 day')")}`,
      support: `Бот: ${supportActivity().bots} · 24 сағатта хабарлама: ${n("SELECT COUNT(*) AS n FROM support_messages WHERE role='client' AND created_at >= datetime('now','-1 day')")} · менеджер керек: ${n("SELECT COUNT(*) AS n FROM support_messages WHERE needs_human = 1")}`,
      video: `Кезекте: ${n("SELECT COUNT(*) AS n FROM videos WHERE status IN ('queued','working')")} · дайын: ${n("SELECT COUNT(*) AS n FROM videos WHERE status = 'done'")}`,
      docs: `Кезекте: ${n("SELECT COUNT(*) AS n FROM ledger WHERE status IN ('queued','working')")} · кестеде: ${n("SELECT COUNT(*) AS n FROM ledger WHERE status = 'done'")} · құжат: ${n("SELECT COUNT(*) AS n FROM documents")}`,
      hq: `Кезектегі тапсырма: ${n("SELECT COUNT(*) AS n FROM tasks WHERE status IN ('queued','running')")}`,
    },
  });
}
