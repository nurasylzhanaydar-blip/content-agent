"use client";

import { useActionState, useState } from "react";
import {
  generatePlanAction,
  generatePostsAction,
  runAutopilotNowAction,
  saveBrandAction,
  type ActionState,
} from "@/app/actions";
import type { Brand } from "@/lib/db";

const LANGS: [string, string][] = [
  ["kk", "Қазақша"],
  ["ru", "Орысша"],
  ["en", "Ағылшынша"],
];
const PLATFORMS: [string, string][] = [
  ["instagram", "Instagram"],
  ["telegram", "Telegram"],
  ["facebook", "Facebook"],
  ["threads", "Threads"],
  ["linkedin", "LinkedIn"],
];

function Status({ state }: { state: ActionState }) {
  if (state.error) return <p className="msg-err">{state.error}</p>;
  if (state.ok) return <p className="msg-ok">{state.ok}</p>;
  return null;
}

export function BrandForm({ brand }: { brand?: Brand }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveBrandAction, {});
  const langs = (brand?.languages ?? "kk").split(",");
  const platforms = (brand?.platforms ?? "instagram,telegram").split(",");
  return (
    <form action={action}>
      {brand && <input type="hidden" name="brand_id" value={brand.id} />}
      <label>Бренд / компания атауы</label>
      <input type="text" name="name" defaultValue={brand?.name} required />
      <label>Компания не істейді? (қызметтер, өнімдер, қала)</label>
      <textarea name="description" defaultValue={brand?.description} />
      <label>Мақсатты аудитория</label>
      <input type="text" name="audience" defaultValue={brand?.audience} placeholder="мысалы: Алматыдағы 25-40 жастағы аналар" />
      <label>Сөйлеу стилі</label>
      <input type="text" name="tone" defaultValue={brand?.tone} placeholder="мысалы: жылы, достық, сәл әзіл" />
      <label>Тақырыптар мен рубрикалар</label>
      <textarea name="topics" defaultValue={brand?.topics} placeholder="пайдалы кеңестер, клиент пікірлері, жаңа өнімдер..." />
      <label>Тілдер</label>
      <div className="checks">
        {LANGS.map(([v, l]) => (
          <label key={v}><input type="checkbox" name="languages" value={v} defaultChecked={langs.includes(v)} /> {l}</label>
        ))}
      </div>
      <label>Платформалар</label>
      <div className="checks">
        {PLATFORMS.map(([v, l]) => (
          <label key={v}><input type="checkbox" name="platforms" value={v} defaultChecked={platforms.includes(v)} /> {l}</label>
        ))}
      </div>

      <h2 style={{ marginTop: 24 }}>🌙 Автопилот</h2>
      <p className="muted">Әр түні агент ертеңгі посттарды өзі жазып, суретін жасап қояды. Таңертең сіз тек бекітесіз.</p>
      <div className="checks">
        <label><input type="checkbox" name="autopilot_enabled" defaultChecked={Boolean(brand?.autopilot_enabled)} /> Автопилот қосулы</label>
        <label><input type="checkbox" name="autopilot_images" defaultChecked={brand ? Boolean(brand.autopilot_images) : true} /> Сурет те жасасын</label>
      </div>
      <div className="row">
        <div style={{ flex: 1 }}>
          <label>Күніне неше пост</label>
          <input type="number" name="autopilot_posts_per_day" min={1} max={10} defaultValue={brand?.autopilot_posts_per_day ?? 1} />
        </div>
        <div style={{ flex: 1 }}>
          <label>Жариялау уақыты</label>
          <input type="time" name="autopilot_post_time" defaultValue={brand?.autopilot_post_time ?? "10:00"} />
        </div>
      </div>
      <label>Telegram арнасы (мысалы @mychannel). Бот арнада әкімші болуы керек.</label>
      <input type="text" name="telegram_chat_id" defaultValue={brand?.telegram_chat_id} placeholder="@mychannel" />

      <h2 style={{ marginTop: 24 }}>💬 Клиенттер бөлімі</h2>
      <p className="muted">
        @BotFather арқылы жаңа бот ашып, токенін осында қойыңыз. Бот клиенттерге тәулік бойы өзі жауап береді, тек төмендегі білім базасындағы мәліметтерді қолданады.
      </p>
      <div className="checks">
        <label><input type="checkbox" name="support_enabled" defaultChecked={Boolean(brand?.support_enabled)} /> Клиенттерге жауап беру қосулы</label>
      </div>
      <label>Клиенттер ботының токені</label>
      <input type="password" name="support_bot_token" defaultValue={brand?.support_bot_token} placeholder="123456:ABC..." autoComplete="off" />
      <label>Білім базасы: бағалар, жұмыс уақыты, мекенжай, жеткізу, жиі сұрақтар</label>
      <textarea name="knowledge" defaultValue={brand?.knowledge} style={{ minHeight: 160 }} placeholder={"Жұмыс уақыты: 09:00-20:00, демалыссыз\nМекенжай: ...\nБағалар: ...\nЖеткізу: ..."} />

      <div style={{ marginTop: 16 }}>
        <button type="submit" disabled={pending}>{pending ? "Сақталуда..." : "Сақтау"}</button>
      </div>
      <Status state={state} />
    </form>
  );
}

export function GenerateForm({ brand }: { brand: Brand }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(generatePostsAction, {});
  const langs = brand.languages.split(",");
  const platforms = brand.platforms.split(",");
  return (
    <form action={action}>
      <input type="hidden" name="brand_id" value={brand.id} />
      <label>Тақырып немесе тапсырма (бос қалдырсаңыз, агент өзі таңдайды)</label>
      <textarea name="topic" placeholder="мысалы: жаңа жылдық 20% жеңілдік туралы" />
      <div className="row">
        <div style={{ flex: 1 }}>
          <label>Платформа</label>
          <select name="platform" defaultValue={platforms[0]}>
            {PLATFORMS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div style={{ flex: 1 }}>
          <label>Тіл</label>
          <select name="language" defaultValue={langs[0]}>
            {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div style={{ width: 90 }}>
          <label>Саны</label>
          <input type="number" name="count" min={1} max={5} defaultValue={1} />
        </div>
      </div>
      <div className="checks">
        <label><input type="checkbox" name="with_image" defaultChecked /> Сурет жасау</label>
      </div>
      <div style={{ marginTop: 12 }}>
        <button type="submit" disabled={pending}>{pending ? "Агент жазып жатыр..." : "✦ Пост жасау"}</button>
      </div>
      <Status state={state} />
    </form>
  );
}

export function PlanForm({ brand }: { brand: Brand }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(generatePlanAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="brand_id" value={brand.id} />
      <div className="row">
        <div style={{ flex: 1 }}>
          <label>Мерзім</label>
          <select name="days" defaultValue="7">
            <option value="7">1 апта</option>
            <option value="14">2 апта</option>
            <option value="30">1 ай</option>
          </select>
        </div>
        <div style={{ flex: 1 }}>
          <label>Тіл</label>
          <select name="language" defaultValue={brand.languages.split(",")[0]}>
            {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      </div>
      <label>Осы кезеңнің мақсаты (міндетті емес)</label>
      <input type="text" name="goal" placeholder="мысалы: жаңа филиалды таныстыру" />
      <div style={{ marginTop: 12 }}>
        <button type="submit" disabled={pending}>{pending ? "Жоспар жасалуда..." : "Контент жоспар жасау"}</button>
      </div>
      <Status state={state} />
    </form>
  );
}

export function AutopilotNowButton({ brandId }: { brandId: number }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(runAutopilotNowAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="brand_id" value={brandId} />
      <button className="ghost" type="submit" disabled={pending}>
        {pending ? "Дайындалуда..." : "Автопилотты қазір іске қосу"}
      </button>
      <Status state={state} />
    </form>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="ghost"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Көшірілді ✓" : "Көшіру"}
    </button>
  );
}
