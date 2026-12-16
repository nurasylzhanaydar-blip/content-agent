import Link from "next/link";
import Header from "@/components/Header";
import DeptRoom from "@/components/DeptRoom";
import { HumanReplyForm } from "@/components/OfficeForms";
import { requireAuth } from "@/lib/auth";
import { all, getBrands } from "@/lib/db";

export const dynamic = "force-dynamic";

type Msg = { id: number; brand_id: number; chat_id: string; user_name: string; role: string; text: string; needs_human: number; created_at: string };

export default async function SupportPage() {
  await requireAuth();
  const brands = getBrands();
  const chats = all<{ brand_id: number; chat_id: string; user_name: string; last_at: string; needs: number }>(
    `SELECT brand_id, chat_id, MAX(user_name) AS user_name, MAX(created_at) AS last_at, MAX(needs_human) AS needs
     FROM support_messages GROUP BY brand_id, chat_id ORDER BY needs DESC, last_at DESC LIMIT 30`,
  );

  return (
    <>
      <Header />
      <main>
        <DeptRoom dept="support" />
        <h1>💬 Клиенттер бөлімі</h1>
        <section className="card">
          <h2>Боттар</h2>
          {brands.map((b) => (
            <p key={b.id}>
              <Link href={`/brands/${b.id}`}><strong>{b.name}</strong></Link>{" "}
              {b.support_enabled && b.support_bot_token ? "· ✅ клиенттерге жауап беріп жатыр" : "· өшірулі (бренд бетінде бот токенін қосыңыз)"}
              {b.support_enabled && !b.knowledge && <span className="msg-err"> · білім базасы бос, бот көп сұраққа жауап бере алмайды</span>}
            </p>
          ))}
          {brands.length === 0 && <p className="muted">Алдымен Контент бетінде бренд қосыңыз.</p>}
        </section>

        {chats.map((c) => {
          const msgs = all<Msg>(
            "SELECT * FROM (SELECT * FROM support_messages WHERE brand_id = ? AND chat_id = ? ORDER BY id DESC LIMIT 20) ORDER BY id",
            c.brand_id,
            c.chat_id,
          );
          return (
            <section key={`${c.brand_id}-${c.chat_id}`} className="card">
              <h2>
                {c.user_name || "Клиент"} <span className="muted">· {brands.find((b) => b.id === c.brand_id)?.name} · {c.last_at} UTC</span>
                {c.needs ? <span className="badge failed" style={{ marginLeft: 8 }}>Менеджер керек</span> : null}
              </h2>
              <div className="chat">
                {msgs.map((m) => <div key={m.id} className={`bubble ${m.role}`}>{m.text}</div>)}
              </div>
              <HumanReplyForm brandId={c.brand_id} chatId={c.chat_id} />
            </section>
          );
        })}
        {chats.length === 0 && <p className="muted">Әзірге клиенттерден хабарлама жоқ.</p>}
      </main>
    </>
  );
}
