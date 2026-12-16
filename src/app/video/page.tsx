import Header from "@/components/Header";
import DeptRoom from "@/components/DeptRoom";
import Uploader from "@/components/Uploader";
import { retryAction } from "@/app/actions";
import { requireAuth } from "@/lib/auth";
import { all } from "@/lib/db";
import { FOLDERS } from "@/lib/folders";

export const dynamic = "force-dynamic";

type Video = { id: number; source: string; status: string; title: string; caption: string; clip_file: string | null; srt_file: string | null; note: string; error: string | null; created_at: string };
const STATUS: Record<string, string> = { queued: "⏳ кезекте", working: "⚙️ монтаж жүріп жатыр", done: "✅ дайын", failed: "❌ қате" };

export default async function VideoPage() {
  await requireAuth();
  const videos = all<Video>("SELECT * FROM videos ORDER BY id DESC LIMIT 50");
  return (
    <>
      <Header />
      <main>
        <DeptRoom dept="video" />
        <h1>🎬 Монтаж бөлмесі</h1>
        <section className="card">
          <Uploader kind="video" />
          <p>
            Видеоны осында жүктеңіз немесе <a href="/laptop">ноутбуктың қалтасын</a> қосыңыз (Жүктеулер, Видео). Кеңсе қалтасы: <code>{FOLDERS.videoIn}</code>
            <br />
            Монтажшылар оны өздері алып, ең қызық сәтін тауып, тік (9:16) Reels/TikTok клип жасайды, субтитр қосады, тақырып пен сипаттама жазады.
            Дайын файлдар: <code>{FOLDERS.videoOut}</code>. Әр дайын клип Контент бөліміне пост болып барады.
          </p>
          <p className="muted">Видеоның мәтінін тану үшін .env файлында GEMINI_API_KEY болуы керек. Бір видеоның алғашқы 20 минуты өңделеді.</p>
        </section>
        {videos.map((v) => (
          <section key={v.id} className="card">
            <h2>{v.title || v.source} <span className="muted">· {STATUS[v.status] ?? v.status}</span></h2>
            {v.status === "done" && v.clip_file && (
              <div className="grid">
                <video src={`/api/files/video/${encodeURIComponent(v.clip_file)}`} controls style={{ width: "100%", maxWidth: 320, borderRadius: 12, background: "#000" }} />
                <div>
                  <p style={{ whiteSpace: "pre-wrap" }}>{v.caption}</p>
                  <p>
                    <a href={`/api/files/video/${encodeURIComponent(v.clip_file)}`} download>Клипті жүктеу</a>
                    {v.srt_file && <> · <a href={`/api/files/video/${encodeURIComponent(v.srt_file)}`}>Субтитр (.srt)</a></>}
                  </p>
                  {v.note && <p className="muted">{v.note}</p>}
                  <p className="muted">Бастапқы файл: {v.source}</p>
                </div>
              </div>
            )}
            {v.error && <p className="msg-err">{v.error}</p>}
            {v.status === "failed" && (
              <form action={retryAction}>
                <input type="hidden" name="kind" value="video" />
                <input type="hidden" name="id" value={v.id} />
                <button type="submit" className="ghost">Қайталау</button>
              </form>
            )}
          </section>
        ))}
        {videos.length === 0 && <p className="muted">Әзірге видео жоқ.</p>}
      </main>
    </>
  );
}
