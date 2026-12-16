"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { Dept } from "@/lib/agents";
import type { RoomData } from "./DeptRoom3D";

const DeptRoom3D = dynamic(() => import("./DeptRoom3D"), {
  ssr: false,
  loading: () => <div className="room3d room3d-loading">3D кеңсе жүктелуде…</div>,
});

/** The department's office in 3D, refreshed every 3 seconds so you watch the agents work. */
export default function DeptRoom({ dept }: { dept: Dept }) {
  const [data, setData] = useState<RoomData | null>(null);
  const [lite, setLite] = useState(false);
  useEffect(() => {
    setLite(localStorage.getItem("office3d-lite") === "1");
    let alive = true;
    const load = () =>
      fetch("/api/office", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => alive && d && setData(d))
        .catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  return (
    <section className="room-wrap">
      <DeptRoom3D dept={dept} data={data} lite={lite} />
      <a className="room-back" href="/">← 🏙 Қалаға шығу</a>
      <div className="orbit-hint">🖱 Тартып 360° айналдыру · дөңгелекпен жақындату</div>
    </section>
  );
}
