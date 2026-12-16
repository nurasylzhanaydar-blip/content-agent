"use client";

import { useActionState, useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { headAgentAction, sendReportAction, type ActionState } from "@/app/actions";
import type { AgentDef, AgentStatus, Dept } from "@/lib/agents";

type Office = {
  departments: { id: Dept; name: string; icon: string; about: string }[];
  agents: AgentDef[];
  status: Record<string, AgentStatus>;
  tasks: { id: number; title: string; status: string; agent: string | null; result: string; created_at: string }[];
  stats: Record<Dept, string>;
};

const City3D = dynamic(() => import("./City3D"), { ssr: false, loading: () => <div className="city3d" /> });

const HREF: Record<Dept, string> = { hq: "/", content: "/content", support: "/support", video: "/video", docs: "/docs" };

const TASK_STATUS: Record<string, string> = { queued: "⏳ кезекте", running: "⚙️ жұмыста", done: "✅ дайын", failed: "❌ қате" };

function Building({ dept, office }: { dept: Dept; office: Office }) {
  const d = office.departments.find((x) => x.id === dept)!;
  return (
    <div className={`building ${dept}`} style={{ gridArea: dept }}>
      <h3>{d.icon} {d.name}</h3>
      <p className="about">{d.about}</p>
      <div className="agents">
        {office.agents.filter((a) => a.dept === dept).map((a) => {
          const s = office.status[a.id];
          return (
            <div key={a.id} className={`agent ${s?.state ?? "idle"}`} title={s?.task || a.role}>
              <div className="av">{a.avatar}</div>
              <div className="nm">{a.name}</div>
              <div className="tk">{s?.state === "working" ? s.task : s?.state === "error" ? "⚠️ " + s.task : a.role}</div>
            </div>
          );
        })}
      </div>
      <div className="stat">{office.stats[dept]}</div>
    </div>
  );
}

export default function OfficeMap() {
  const [office, setOffice] = useState<Office | null>(null);
  const [state, action, pending] = useActionState<ActionState, FormData>(headAgentAction, {});
  const [rState, rAction, rPending] = useActionState<ActionState, FormData>(sendReportAction, {});
  const [view, setView] = useState<"3d" | "2d">("3d");
  const router = useRouter();
  const onSelect = useCallback((d: Dept) => d !== "hq" && router.push(HREF[d]), [router]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/office", { cache: "no-store" });
        if (res.ok && alive) setOffice(await res.json());
      } catch {}
    };
    void load();
    const t = setInterval(load, 3000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  if (!office) return <p className="muted">Кеңсе жүктелуде...</p>;
  const baiterek = office.status["baiterek"];

  const command = (
    <>
      <form action={action}>
        <textarea name="instruction" placeholder="Мысалы: ертеңге Instagram-ға 3 пост дайында және серіктестерге коммерциялық ұсыныс жаз" />
        <div className="row" style={{ marginTop: 8 }}>
          <button type="submit" disabled={pending}>{pending ? "Бәйтерек ойлануда..." : "Тапсырма беру"}</button>
        </div>
      </form>
      {(state.ok || state.error) && <div className="reply">{state.error ? "⚠️ " + state.error : state.ok}</div>}
      <div className="stat">{office.stats.hq}</div>
      <form action={rAction} style={{ marginTop: 12 }}>
        <button type="submit" className="ghost" disabled={rPending} style={{ color: "#facc15", borderColor: "#facc15" }}>
          {rPending ? "Жасалуда..." : "📊 Есепті қазір алу"}
        </button>
        {(rState.ok || rState.error) && <div className="stat">{rState.ok ?? rState.error}</div>}
      </form>
    </>
  );

  const toggle = (
    <div className="view-toggle">
      <button className={view === "3d" ? "" : "ghost"} onClick={() => setView("3d")} type="button">3D қала</button>
      <button className={view === "2d" ? "" : "ghost"} onClick={() => setView("2d")} type="button">Жоспар</button>
    </div>
  );

  if (view === "3d") {
    return (
      <>
        <div className="city3d-wrap">
          <City3D data={office} onSelect={onSelect} />
          {toggle}
          <div className="city3d-panel hq">
            <h3>🗼 Бәйтерек {baiterek?.state === "working" && <span className="busy">● ойлануда</span>}</h3>
            <p className="about">Бас агент. Тапсырманы жазыңыз, ол бөлімдерге таратады. Ғимаратты бассаңыз, бөлімі ашылады.</p>
            {command}
          </div>
        </div>
        <TaskFeed office={office} />
      </>
    );
  }

  return (
    <>
      {toggle}
      <div className="city">
        <div className="city-grid">
          <Building dept="content" office={office} />
          <div className="building hq">
            <h3>🗼 Бәйтерек</h3>
            <p className="about">Бас агент. Тапсырманы қарапайым тілмен жазыңыз, ол бөлімдерге таратады.</p>
            <div className={`agent ${baiterek?.state ?? "idle"}`} style={{ width: "auto" }}>
              <div className="tower">🗼</div>
            </div>
            {command}
          </div>
          <Building dept="support" office={office} />
          <Building dept="video" office={office} />
          <Building dept="docs" office={office} />
        </div>
      </div>

      <TaskFeed office={office} />
    </>
  );
}

function TaskFeed({ office }: { office: Office }) {
  return (
    <section className="card" style={{ marginTop: 20 }}>
        <h2>Соңғы тапсырмалар</h2>
        <table className="feed">
          <tbody>
            {office.tasks.map((t) => (
              <tr key={t.id}>
                <td style={{ whiteSpace: "nowrap" }}>{TASK_STATUS[t.status] ?? t.status}</td>
                <td><strong>{t.title}</strong>{t.result && <div className="muted">{t.result}</div>}</td>
                <td className="muted" style={{ whiteSpace: "nowrap" }}>{office.agents.find((a) => a.id === t.agent)?.name ?? ""}</td>
              </tr>
            ))}
            {office.tasks.length === 0 && <tr><td className="muted">Әзірге тапсырма жоқ. Бәйтерекке тапсырма беріңіз немесе қалтаға видео/құжат салыңыз.</td></tr>}
          </tbody>
        </table>
    </section>
  );
}
