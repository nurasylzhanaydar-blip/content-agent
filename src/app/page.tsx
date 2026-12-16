import Header from "@/components/Header";
import OfficeMap from "@/components/OfficeMap";
import { requireAuth } from "@/lib/auth";
import { aiProvider } from "@/lib/ai";
import { OFFICE_DIR } from "@/lib/folders";

export const dynamic = "force-dynamic";

export default async function OfficePage() {
  await requireAuth();
  return (
    <>
      <Header />
      <main style={{ maxWidth: 1280 }}>
        <OfficeMap />
        {!aiProvider() && (
          <div className="card msg-err">
            ИИ кілті орнатылмаған: агенттер жұмыс істей алмайды. .env файлына GEMINI_API_KEY (тегін) немесе ANTHROPIC_API_KEY жазыңыз.
          </div>
        )}
        <p className="muted" style={{ marginTop: 12 }}>
          Кеңсе қалтасы: <code>{OFFICE_DIR}</code>. Видеоны <code>video-in</code>, чек пен шоттарды <code>docs-in</code> қалтасына салсаңыз, агенттер өздері өңдейді.
          {!process.env.OWNER_TELEGRAM_CHAT_ID && " Күнделікті есепті Telegram-да алу үшін .env файлына OWNER_TELEGRAM_CHAT_ID жазыңыз."}
        </p>
      </main>
    </>
  );
}
