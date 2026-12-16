import Link from "next/link";
import { logoutAction } from "@/app/actions";

const NAV: [string, string][] = [
  ["/", "🗼 Кеңсе"],
  ["/content", "✍️ Контент"],
  ["/support", "💬 Клиенттер"],
  ["/video", "🎬 Монтаж"],
  ["/docs", "📑 Құжаттар"],
];

export default function Header() {
  return (
    <header className="top">
      <Link href="/" className="logo">✦ ИИ-кеңсе</Link>
      <nav className="nav">
        {NAV.map(([href, label]) => (
          <Link key={href} href={href}>{label}</Link>
        ))}
      </nav>
      <form action={logoutAction}>
        <button className="ghost" type="submit">Шығу</button>
      </form>
    </header>
  );
}
