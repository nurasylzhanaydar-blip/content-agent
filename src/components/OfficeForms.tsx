"use client";

import { useActionState, useState } from "react";
import { addWatchDirAction, humanReplyAction, writeDocumentAction, type ActionState } from "@/app/actions";

function Status({ state }: { state: ActionState }) {
  if (state.error) return <p className="msg-err">{state.error}</p>;
  if (state.ok) return <p className="msg-ok">{state.ok}</p>;
  return null;
}

export function HumanReplyForm({ brandId, chatId }: { brandId: number; chatId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(humanReplyAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="brand_id" value={brandId} />
      <input type="hidden" name="chat_id" value={chatId} />
      <div className="row">
        <input type="text" name="text" placeholder="Менеджер ретінде жауап жазу..." style={{ flex: 1 }} />
        <button type="submit" disabled={pending}>Жіберу</button>
      </div>
      <Status state={state} />
    </form>
  );
}

export function DocumentRequestForm({ brands }: { brands: { id: number; name: string }[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(writeDocumentAction, {});
  return (
    <form action={action}>
      <label>Қандай құжат керек?</label>
      <textarea name="brief" placeholder="Мысалы: «Алма» ЖШС-ке веб-сайт жасау бойынша коммерциялық ұсыныс, бағасы 500 000 теңге, мерзімі 3 апта" />
      {brands.length > 0 && (
        <>
          <label>Қай компания атынан</label>
          <select name="brand_id" defaultValue={brands[0].id}>
            <option value="">—</option>
            {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </>
      )}
      <div style={{ marginTop: 12 }}>
        <button type="submit" disabled={pending}>Іс жүргізушіге беру</button>
      </div>
      <Status state={state} />
    </form>
  );
}

export function WatchDirForm({ suggestions }: { suggestions: { label: string; path: string }[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(addWatchDirAction, {});
  const [path, setPath] = useState("");
  return (
    <form action={action}>
      <label>Қалтаның жолы</label>
      <input type="text" name="path" value={path} onChange={(e) => setPath(e.target.value)} placeholder="C:\Users\User\Downloads" required />
      <div className="quick">
        {suggestions.map((s) => (
          <button key={s.path} type="button" className="ghost" onClick={() => setPath(s.path)}>{s.label}</button>
        ))}
      </div>
      <label>Қандай файлдар</label>
      <select name="kind" defaultValue="auto">
        <option value="auto">Видео → Монтаж, PDF → Бухгалтерия</option>
        <option value="video">Тек видео → Монтаж</option>
        <option value="docs">Чек/шот (PDF, фото) → Бухгалтерия</option>
      </select>
      <div className="checks">
        <label><input type="checkbox" name="existing" /> Қалтада бұрыннан бар файлдарды да өңдеу</label>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <button type="submit" disabled={pending}>{pending ? "Қосылуда..." : "Қалтаны қосу"}</button>
      </div>
      <Status state={state} />
    </form>
  );
}
