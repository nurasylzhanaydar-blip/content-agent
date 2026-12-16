"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Item = { name: string; progress: number; status: "uploading" | "done" | "error"; note: string };

const ACCEPT: Record<string, string> = {
  auto: "video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v,.pdf,image/*",
  video: "video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v",
  docs: ".pdf,image/*",
};

/** Drag-and-drop upload straight from the laptop (or phone). Videos go to editing, PDFs/photos to accounting. */
export default function Uploader({ kind = "auto", compact = false }: { kind?: "auto" | "video" | "docs"; compact?: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const count = useRef(0);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const update = (i: number, patch: Partial<Item>) => setItems((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const send = (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (!arr.length) return;
    const start = count.current;
    count.current += arr.length;
    setItems((list) => [...list, ...arr.map((f) => ({ name: f.name, progress: 0, status: "uploading" as const, note: "" }))]);
    arr.forEach((file, k) => {
      const i = start + k;
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/api/upload?kind=${kind}&name=${encodeURIComponent(file.name)}`);
      xhr.upload.onprogress = (e) => e.lengthComputable && update(i, { progress: Math.round((e.loaded / e.total) * 100) });
      xhr.onload = () => {
        let body: { ok?: boolean; dept?: string; error?: string } = {};
        try {
          body = JSON.parse(xhr.responseText);
        } catch {}
        if (xhr.status === 200 && body.ok) {
          update(i, { status: "done", progress: 100, note: `→ ${body.dept}, агенттер жұмысқа кірісті` });
          router.refresh();
        } else update(i, { status: "error", note: body.error ?? `Қате (${xhr.status})` });
      };
      xhr.onerror = () => update(i, { status: "error", note: "Байланыс үзілді" });
      xhr.send(file);
    });
  };

  return (
    <div className={`uploader${compact ? " compact" : ""}`}>
      <div
        className={`drop${over ? " over" : ""}`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          send(e.dataTransfer.files);
        }}
      >
        <b>📤 Файл жүктеу</b>
        <span>
          {kind === "video" ? "Видеоны осында сүйреп әкеліңіз немесе басыңыз" : kind === "docs" ? "Чек, шот, акт (PDF немесе фото)" : "Видео → Монтаж, PDF/чек → Бухгалтерия"}
        </span>
        <input ref={input} type="file" multiple accept={ACCEPT[kind]} hidden onChange={(e) => e.target.files && send(e.target.files)} />
      </div>
      {items.length > 0 && (
        <ul className="uploads">
          {items.map((it, i) => (
            <li key={i} className={it.status}>
              <span className="nm">{it.name}</span>
              <span className="bar"><i style={{ width: `${it.progress}%` }} /></span>
              <span className="note">{it.status === "uploading" ? `${it.progress}%` : it.note}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
