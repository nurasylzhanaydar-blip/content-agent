import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import Header from "@/components/Header";
import Uploader from "@/components/Uploader";
import { WatchDirForm } from "@/components/OfficeForms";
import { removeWatchDirAction } from "@/app/actions";
import { requireAuth } from "@/lib/auth";
import { all } from "@/lib/db";
import { KIND_NAMES, watchDirs } from "@/lib/laptop";

export const dynamic = "force-dynamic";

export default async function LaptopPage() {
  await requireAuth();
  const dirs = watchDirs();
  const home = os.homedir();
  const suggestions = [
    ["⬇️ Жүктеулер", "Downloads"],
    ["🎞 Видео", "Videos"],
    ["🖥 Жұмыс үстелі", "Desktop"],
    ["📄 Құжаттар", "Documents"],
  ]
    .map(([label, dir]) => ({ label, path: path.join(home, dir) }))
    .filter((s) => fs.existsSync(s.path));
  const recent = all<{ path: string; copied_as: string; created_at: string }>("SELECT path, copied_as, created_at FROM watched_files ORDER BY created_at DESC LIMIT 20");

  return (
    <>
      <Header />
      <main>
        <h1>💻 Ноутбукпен байланыс</h1>
        <div className="grid">
          <section className="card">
            <h2>Бақыланатын қалталар</h2>
            <p className="muted">
              Агенттер осы компьютердегі ({os.hostname()}) таңдалған қалталарды 15 секунд сайын тексереді. Жаңа видео пайда болса Монтажға, чек пен шот болса Бухгалтерияға өзі алып кетеді.
              Сіздің файлдарыңыз орнында қалады, агент тек көшірмесін алады.
            </p>
            {dirs.length === 0 && <p className="muted">Әзірге қалта қосылмаған.</p>}
            <ul className="folder-list">
              {dirs.map((d) => (
                <li key={d.path}>
                  <div>
                    <code>{d.path}</code>
                    <div className="muted">{KIND_NAMES[d.kind]}{fs.existsSync(d.path) ? "" : " · ⚠️ қалта табылмады"}</div>
                  </div>
                  <form action={removeWatchDirAction}>
                    <input type="hidden" name="path" value={d.path} />
                    <button type="submit" className="danger">Өшіру</button>
                  </form>
                </li>
              ))}
            </ul>
          </section>
          <section className="card">
            <h2>Қалта қосу</h2>
            <WatchDirForm suggestions={suggestions} />
          </section>
        </div>
        <section className="card">
          <h2>Басқа құрылғыдан жүктеу</h2>
          <p className="muted">
            Телефон немесе басқа ноутбук сол Wi-Fi желісінде болса, браузерде осы компьютердің адресін ашып (мысалы http://192.168.1.10:3000), файлды осында жүктей аласыз.
          </p>
          <Uploader />
        </section>
        {recent.length > 0 && (
          <section className="card">
            <h2>Ноутбуктан соңғы алынған файлдар</h2>
            <table>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.path}><td>{path.basename(r.path)}</td><td className="muted">{r.created_at}</td></tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </main>
    </>
  );
}
