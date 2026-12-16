"use client";

import { useActionState, useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import Uploader from "./Uploader";
import { headAgentAction, sendReportAction, type ActionState } from "@/app/actions";
import type { AgentDef, AgentStatus, Dept } from "@/lib/agents";

type Office = {
  departments: { id: Dept; name: string; icon: string; about: string }[];
  agents: AgentDef[];
  status: Record<string, AgentStatus>;
  tasks: { id: number; title: string; status: string; agent: string | null; result: string; created_at: string }[];
  links?: { id: number; from: string; to: string }[];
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

function DeptPanel({ dept, office, onBack, onEnter }: { dept: Dept; office: Office; onBack: () => void; onEnter: () => void }) {
  const d = office.departments.find((x) => x.id === dept)!;
  const mine = office.agents.filter((a) => a.dept === dept);
  return (
    <div className={`city3d-panel dept ${dept}`}>
      <button type="button" className="ghost back-btn" onClick={onBack}>← Бүкіл қала</button>
      <h3>{d.icon} {d.name}</h3>
      <p className="about">{d.about}</p>
      <div className="dept-agents">
        {mine.map((a) => {
          const s = office.status[a.id];
          const st = s?.state ?? "idle";
          return (
            <div key={a.id} className={`dept-agent ${st}`}>
              <span className="av">{a.avatar}</span>
              <span className="tx"><b>{a.name}</b><small>{st === "working" ? s.task : st === "error" ? "⚠️ " + s.task : "бос · " + a.role}</small></span>
            </div>
          );
        })}
      </div>
      <div className="stat">{office.stats[dept]}</div>
      <button type="button" className="enter-btn" onClick={onEnter}>🚪 Кеңсеге кіру</button>
    </div>
  );
}

function Hud({ office }: { office: Office }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const working = office.agents.filter((a) => office.status[a.id]?.state === "working").length;
  const queued = office.tasks.filter((t) => t.status === "queued" || t.status === "running").length;
  const done = office.tasks.filter((t) => t.status === "done").length;
  return (
    <div className="hud">
      <div className="tile clock"><b>{now.toLocaleTimeString("kk-KZ", { hour: "2-digit", minute: "2-digit" })}</b><span>уақыт</span></div>
      <div className="tile"><b>{office.agents.length}</b><span>агент</span></div>
      <div className="tile live"><b>{working}</b><span>жұмыста</span></div>
      <div className="tile"><b>{queued}</b><span>кезекте</span></div>
      <div className="tile"><b>{done}</b><span>орындалды</span></div>
    </div>
  );
}

export default function OfficeMap() {
  const [office, setOffice] = useState<Office | null>(null);
  const [state, action, pending] = useActionState<ActionState, FormData>(headAgentAction, {});
  const [rState, rAction, rPending] = useActionState<ActionState, FormData>(sendReportAction, {});
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [lite, setLite] = useState(false);
  useEffect(() => setLite(localStorage.getItem("office3d-lite") === "1"), []);
  const toggleLite = useCallback((on: boolean) => {
    localStorage.setItem("office3d-lite", on ? "1" : "0");
    setLite(on);
  }, []);
  const onSlow = useCallback(() => toggleLite(true), [toggleLite]);
  const router = useRouter();
  const [focus, setFocus] = useState<Dept | null>(null);
  const onSelect = useCallback((d: Dept) => setFocus(d), []);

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
      <Uploader compact />
      <div className="stat">{office.stats.hq}</div>
      <form action={rAction} style={{ marginTop: 12 }}>
        <button type="submit" className="ghost" disabled={rPending} style={{ color: "#fbbf24", borderColor: "rgba(251,191,36,.5)" }}>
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
      {view === "3d" && (
        <button className="ghost" onClick={() => toggleLite(!lite)} type="button" title="Әлсіз компьютерде 3D жылдамырақ жұмыс істейді">
          {lite ? "⚡ Жеңіл" : "✨ Толық"}
        </button>
      )}
    </div>
  );

  if (view === "3d") {
    return (
      <>
        <div className="city3d-wrap full">
          <City3D data={office} onSelect={onSelect} lite={lite} onSlow={onSlow} focus={focus} />
          {toggle}
          <Hud office={office} />
          {focus && focus !== "hq" ? (
            <DeptPanel dept={focus} office={office} onBack={() => setFocus(null)} onEnter={() => router.push(HREF[focus])} />
          ) : (
            <div className="city3d-panel hq">
              {focus === "hq" && <button type="button" className="ghost back-btn" onClick={() => setFocus(null)}>← Бүкіл қала</button>}
              <h3>🗼 Бәйтерек {baiterek?.state === "working" && <span className="busy">● ойлануда</span>}</h3>
              <p className="about">Бас агент. Тапсырманы жазыңыз, ол бөлімдерге таратады. Ғимаратты бассаңыз, камера соған ұшады, 360° айналдырып көресіз.</p>
              {command}
            </div>
          )}
          <div className="orbit-hint">🖱 Тартып 360° айналдыру · дөңгелекпен жақындату · оң батырмамен жылжыту</div>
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
