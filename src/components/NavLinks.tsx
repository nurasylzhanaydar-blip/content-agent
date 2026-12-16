"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV: [string, string][] = [
  ["/content", "✍️ Контент"],
  ["/support", "💬 Клиенттер"],
  ["/video", "🎬 Монтаж"],
  ["/docs", "📑 Құжаттар"],
  ["/laptop", "💻 Ноутбук"],
];

export default function NavLinks() {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href) || (href === "/content" && path.startsWith("/brands")));
  return (
    <nav className="nav">
      <Link href="/" className={`home3d${active("/") ? " active" : ""}`}>🏙 3D кеңсе</Link>
      {NAV.map(([href, label]) => (
        <Link key={href} href={href} className={active(href) ? "active" : ""}>{label}</Link>
      ))}
    </nav>
  );
}
