import Header from "@/components/Header";
import DeptRoom from "@/components/DeptRoom";
import Uploader from "@/components/Uploader";
import { retryAction } from "@/app/actions";
import { DocumentRequestForm } from "@/components/OfficeForms";
import { requireAuth } from "@/lib/auth";
import { all, getBrands } from "@/lib/db";
import { FOLDERS } from "@/lib/folders";

export const dynamic = "force-dynamic";

type Row = { id: number; file: string; status: string; doc_type: string; doc_date: string; counterparty: string; amount: number | null; currency: string; direction: string; category: string; description: string; error: string | null };

export default async function DocsPage({ searchParams }: { searchParams: Promise<{ doc?: string }> }) {
  await requireAuth();
  const rows = all<Row>("SELECT * FROM ledger ORDER BY CASE status WHEN 'done' THEN 1 ELSE 0 END, doc_date DESC, id DESC LIMIT 200");
  const totals = all<{ month: string; direction: string; currency: string; total: number }>(
    `SELECT substr(doc_date, 1, 7) AS month, direction, currency, SUM(amount) AS total FROM ledger
     WHERE status = 'done' AND amount IS NOT NULL GROUP BY month, direction, currency ORDER BY month DESC LIMIT 24`,
  );
  const docs = all<{ id: number; title: string; body: string; created_at: string }>("SELECT * FROM documents ORDER BY id DESC LIMIT 30");
  const openId = Number((await searchParams).doc);
  const open = docs.find((d) => d.id === openId);
  const fmt = (x: number | null) => (x == null ? "?" : Math.round(x).toLocaleString("ru-RU"));

  return (
    <>
      <Header />
      <main>
        <DeptRoom dept="docs" />
        <h1>📑 Бухгалтерия және құжаттар</h1>
        <div className="grid">
          <section className="card">
            <h2>🧾 Бухгалтер</h2>
            <Uploader kind="docs" />
            <p>
              Чек, шот-фактура, акт, накладнойды (PDF немесе фото) осында жүктеңіз немесе <a href="/laptop">ноутбуктың қалтасын</a> қосыңыз. Бухгалтер оларды өзі оқып, кестеге енгізеді. Кеңсе қалтасы: <code>{FOLDERS.docsIn}</code>
            </p>
            <a className="btn" href="/api/ledger">Excel-ге жүктеу (CSV)</a>
            {totals.length > 0 && (
              <table style={{ marginTop: 16 }}>
                <thead><tr><th>Ай</th><th>Кіріс/Шығыс</th><th>Сома</th></tr></thead>
                <tbody>
                  {totals.map((t, i) => (
                    <tr key={i}><td>{t.month || "күні белгісіз"}</td><td>{t.direction === "income" ? "Кіріс" : "Шығыс"}</td><td>{fmt(t.total)} {t.currency}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <section className="card">
            <h2>📝 Іс жүргізуші</h2>
            <DocumentRequestForm brands={getBrands().map((b) => ({ id: b.id, name: b.name }))} />
          </section>
        </div>

        <section className="card">
          <h2>Кесте</h2>
          <table>
            <thead><tr><th>Күні</th><th>Түрі</th><th>Контрагент</th><th>Сипаттама</th><th>Санат</th><th>Сома</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.status === "done" ? r.doc_date : r.status === "failed" ? "❌" : "⏳"}</td>
                  <td>{r.doc_type || r.file}</td>
                  <td>{r.counterparty}</td>
                  <td>
                    {r.description}
                    {r.error && <div className="msg-err">{r.error}</div>}
                    {r.status === "failed" && (
                      <form action={retryAction}>
                        <input type="hidden" name="kind" value="doc" />
                        <input type="hidden" name="id" value={r.id} />
                        <button type="submit" className="ghost">Қайталау</button>
                      </form>
                    )}
                  </td>
                  <td>{r.category}</td>
                  <td style={{ whiteSpace: "nowrap", color: r.direction === "income" ? "var(--ok)" : undefined }}>
                    {r.status === "done" ? `${r.direction === "income" ? "+" : "−"}${fmt(r.amount)} ${r.currency}` : ""}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={6} className="muted">Әзірге құжат жоқ.</td></tr>}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2>Жазылған құжаттар</h2>
          {docs.map((d) => (
            <p key={d.id}><a href={`/docs?doc=${d.id}`}>{d.title}</a> <span className="muted">· {d.created_at} UTC</span></p>
          ))}
          {docs.length === 0 && <p className="muted">Әзірге жоқ.</p>}
          {open && (
            <>
              <h2 style={{ marginTop: 16 }}>{open.title}</h2>
              <pre className="doc">{open.body}</pre>
              <p className="muted">Файлы: {FOLDERS.documents}</p>
            </>
          )}
        </section>
      </main>
    </>
  );
}
