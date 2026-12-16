import Link from "next/link";
import Header from "@/components/Header";
import DeptRoom from "@/components/DeptRoom";
import PostCard from "@/components/PostCard";
import { requireAuth } from "@/lib/auth";
import { getBrands, getPendingReview, getRecentRuns } from "@/lib/db";
import { imagesEnabled, imageProvider } from "@/lib/images";
import { aiProvider } from "@/lib/ai";
import { telegramEnabled } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export default async function ContentPage() {
  await requireAuth();
  const brands = getBrands();
  const pending = getPendingReview();
  const runs = getRecentRuns(8);

  return (
    <>
      <Header />
      <main>
        <DeptRoom dept="content" />
        {!aiProvider() && (
          <div className="card msg-err">
            ИИ кілті орнатылмаған: агент мәтін жаза алмайды. .env файлына GEMINI_API_KEY (тегін) немесе ANTHROPIC_API_KEY жазыңыз.
          </div>
        )}
        <div className="grid">
          <section className="card">
            <h2>Брендтер</h2>
            <div className="brand-list">
              {brands.map((b) => (
                <Link key={b.id} href={`/brands/${b.id}`}>
                  <strong>{b.name}</strong>{" "}
                  {b.autopilot_enabled ? <span className="muted">· 🌙 автопилот қосулы</span> : null}
                </Link>
              ))}
              {brands.length === 0 && <p className="muted">Әзірге бренд жоқ. Алдымен өз компанияңызды қосыңыз.</p>}
            </div>
            <Link className="btn" href="/brands/new">+ Бренд қосу</Link>
          </section>
          <section className="card">
            <h2>Агенттің түнгі жұмысы</h2>
            <p className="muted">
              Мәтін: {aiProvider() === "claude" ? "Claude" : aiProvider() === "gemini" ? "Gemini (тегін)" : "кілт жоқ"} · Сурет: {imagesEnabled() ? (imageProvider() === "openai" ? "OpenAI" : "Pollinations (тегін)") : "өшірулі"} · Telegram:{" "}
              {telegramEnabled() ? "қосулы" : "өшірулі (TELEGRAM_BOT_TOKEN жоқ)"}
            </p>
            <table>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td className="muted" style={{ whiteSpace: "nowrap" }}>{r.created_at}</td>
                    <td className={r.ok ? "" : "msg-err"}>{r.message}</td>
                  </tr>
                ))}
                {runs.length === 0 && (
                  <tr><td className="muted">Әзірге жазба жоқ.</td></tr>
                )}
              </tbody>
            </table>
          </section>
        </div>

        <section className="card">
          <h2>Таңғы тексеру: бекітуді күтіп тұрған посттар ({pending.length})</h2>
          {pending.map((p) => <PostCard key={p.id} post={p} brandName={p.brand_name} />)}
          {pending.length === 0 && <p className="muted">Барлығы тексерілді.</p>}
        </section>
      </main>
    </>
  );
}
